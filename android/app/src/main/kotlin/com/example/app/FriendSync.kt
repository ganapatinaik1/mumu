package com.example.app

import android.os.SystemClock
import androidx.media3.common.util.UnstableApi
import com.getcapacitor.JSObject
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference

/** One ordered request stream for an accepted friendship. A revision belongs to the server. */
@UnstableApi
internal class FriendSync(
    scope: CoroutineScope, private val account: String, private val token: String,
    session: String, val generation: String, private val emit: (JSObject)->Unit
) {
    private val path = "/api/sync/sessions/$session/state"
    private val wake = Channel<Unit>(Channel.CONFLATED)
    private val pending = AtomicReference<JSONObject?>()
    private val state = MutableStateFlow<JSONObject?>(null)
    private val clock=FriendClock()
    private val wire=FriendWire(session,token){ wake.trySend(Unit) }
    private var acknowledged=0L
    private var applied=0L
    private var selectedId:String?=null
    private var bufferingSince=0L
    private var stallAllowedAt=0L
    private var lastStatus=""
    private var nextRead=0L
    private var connection=0L
    private var nextTick=450L
    private var published = 0L
    private var lastSent = 0L
    private var initialized = false
    private val job = scope.launch(Dispatchers.IO) {
        try { loop() } finally {
            wire.close()
            withContext(NonCancellable+Dispatchers.Main.immediate) {
                NativePlaybackService.current?.resetSyncRate()
            }
        }
    }
    fun stop() { job.cancel() }
    fun submit(command: JSONObject?) {
        if (command != null) pending.set(command)
        wake.trySend(Unit)
    }

    private fun event() = JSObject().put("generation",generation)
    private fun now() = SystemClock.elapsedRealtime()

    private suspend fun loop() {
        var failures = 0
        while (currentCoroutineContext().isActive && account == LocalData.account) {
            wire.connect()
            val live=wire.online
            if(live && connection!=wire.connection){
                connection=wire.connection
                acknowledged=0L
                nextRead=0L
                initialized=false
            }
            val pushed=wire.push.getAndSet(null)
            if(pushed!=null && pushed.optLong("revision")>(state.value?.optLong("revision")?:0L))
                state.value=pushed
            val command = if (initialized) pending.getAndSet(null) else null
            val revision = state.value?.optLong("revision") ?: 0L
            if(command!=null && command.optString("type")!="track" && state.value!=null &&
                command.optJSONObject("song")?.optString("id")!=state.value?.optJSONObject("song")?.optString("id")){
                published=0L
                nextRead=0L
                continue
            }
            val start = now()
            nextTick=if(live) 250L else 450L
            try {
                // A socket push wakes reconciliation immediately. The local ticker
                // does not make a network request on every pass.
                if(live && initialized && command==null && start<nextRead){
                    state.value?.let { reconcile(it) }
                    if(pending.get()==null) withTimeoutOrNull(nextTick){wake.receive()}
                    continue
                }
                command?.put("baseRevision",revision)
                val (code,response)=if(live){
                    val frame=if(command==null) JSONObject().put("op","read").put("since",revision)
                        else JSONObject().put("op","command").put("command",command)
                    val result=wire.call(frame)
                    result.getInt("code") to result
                } else if(command==null) request("$path?since=$revision",token)
                    else request(path,token,command)
                currentCoroutineContext().ensureActive()
                if (account != LocalData.account) return
                when {
                    code == 409 -> {
                        // A background heartbeat can win a race with a deliberate skip.
                        if(command!=null && command.optString("type") in listOf("track","control","seek") && !command.has("retried")){
                            pending.compareAndSet(null,command.put("retried",true))
                        }
                        // Refetch before accepting another edit, even if we missed a POST response.
                        state.value = null
                        initialized = false
                        published = 0L
                        delay(150)
                        continue
                    }
                    code in listOf(401,403,404) || (code==200 && command==null && response.optString("status")!="active") -> {
                        emit(event().put("ended",true))
                        return
                    }
                    code in 400..499 && code !in listOf(408,429) -> {
                        emit(event().put("error",code))
                        delay(1500)
                        continue
                    }
                    else -> check(code in 200..299)
                }
                val end = now()
                val server=response.getLong("serverTime")
                clock.sample(start,end,response.optLong("received",server),server)
                nextRead=if(live) end+4000 else 0
                if(state.value==null) report(if(live) "Live" else "HTTP")
                failures = 0
                initialized = true
                if (command != null) {
                    lastSent = end
                    if(command.optString("type") in listOf("track","control")) selectedId=command.getJSONObject("song").getString("id")
                    val next = response.getLong("revision")
                    if (next != revision+1) {
                        state.value = null
                        initialized = false
                        published = 0L
                        continue
                    }
                    state.value = response.optJSONObject("sync_state") ?: command.put("revision",next).put("senderId",account).put("timestamp",server)
                } else {
                    response.optJSONObject("sync_state")?.let { state.value = it }
                    if (state.value==null && response.optString("host_id")==account && pending.get()==null)
                        emit(event().put("action","init"))
                }
                if (pending.get()==null) state.value?.let { reconcile(it) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                failures = minOf(5,failures+1)
                if (command != null) pending.compareAndSet(null,command)
                report("Reconnecting")
                withContext(Dispatchers.Main.immediate){ NativePlaybackService.current?.resetSyncRate() }
                delay(200L shl failures)
                continue
            }
            if (pending.get()==null) withTimeoutOrNull(nextTick) { wake.receive() }
        }
    }

    private fun report(status:String){
        if(status==lastStatus) return
        lastStatus=status
        emit(event().put("status",status).put("rtt",clock.rtt))
    }

    private suspend fun reconcile(snapshot: JSONObject) {
        val revision = snapshot.getLong("revision")
        val preparing=snapshot.has("prepareUntil")
        val remaining=snapshot.getLong("timestamp")-now()-clock.offset
        val scheduled=snapshot.optBoolean("scheduled") && remaining>0
        val playing=snapshot.getBoolean("isPlaying") && !scheduled && !preparing
        if(scheduled) nextTick=minOf(nextTick,remaining)
        if(preparing) nextTick=100
        report(when {
            preparing -> "Preparing both players"
            scheduled -> "Starting together"
            wire.online -> "Live"
            else -> "HTTP"
        })
        val target=snapshot.getDouble("currentTime")+if(playing) maxOf(0L,-remaining)/1000.0 else 0.0
        val id = snapshot.getJSONObject("song").getString("id")
        val leader = snapshot.optString("senderId")==account
        val startTogether=snapshot.optBoolean("scheduled") && applied!=revision
        val update = event().put("playing",playing).put("target",target).put("revision",revision)
        if (revision != published) {
            update.put("snapshot",snapshot)
            published = revision
        }
        var buffering=false
        val position = withContext(Dispatchers.Main.immediate) {
            buffering=NativePlaybackService.current?.bufferingFor(account,id)==true
            if (pending.get()!=null || LocalData.account!=account) null
            else NativePlaybackService.current?.reconcile(account,id,
                !leader || preparing || startTogether || selectedId==id,target,playing)
        }
        if (pending.get()!=null) { published=0; return }
        if(buffering && playing && wire.online){
            if(bufferingSince==0L) bufferingSince=now()
            if(now()-bufferingSince>1200 && now()>stallAllowedAt){
                // Pause the pair briefly, then let the slower device catch up.
                stallAllowedAt=now()+30000
                wire.call(JSONObject().put("op","stall").put("revision",revision).put("track",id))
            }
        } else bufferingSince=0L
        if(position!=null && !scheduled) {
            applied=revision
            selectedId=null
        }
        if(preparing && wire.online && acknowledged!=revision && position!=null){
            val answer=wire.call(JSONObject().put("op","ready").put("revision",revision).put("track",id))
            if(answer.optInt("code")==200) acknowledged=revision
        }
        if (leader && playing && now()-lastSent>2000) {
            if (position!=null && position.second) {
                val heartbeat = JSONObject(snapshot.toString())
                heartbeat.remove("recentCommands")
                heartbeat.remove("scheduled")
                heartbeat.put("commandId",UUID.randomUUID().toString()).put("type","heartbeat")
                    .put("currentTime",position.first).put("isPlaying",true)
                pending.compareAndSet(null,heartbeat)
            } else if (position==null) update.put("action","heartbeat")
        }
        update.put("handled",position!=null)
        if ((!leader && position==null) || update.has("snapshot") || update.has("action")) emit(update)
    }
}
