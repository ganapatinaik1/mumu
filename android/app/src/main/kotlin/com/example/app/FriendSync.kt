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
    private var best = Long.MAX_VALUE
    private var sampled = 0L
    private var offset = 0L
    private var published = 0L
    private var lastSent = 0L
    private var initialized = false
    private val job = scope.launch(Dispatchers.IO) { loop() }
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
            val command = if (initialized) pending.getAndSet(null) else null
            val revision = state.value?.optLong("revision") ?: 0L
            val start = now()
            try {
                val (code, response) = if (command == null) request("$path?since=$revision",token)
                    else request(path,token,command.put("baseRevision",revision))
                currentCoroutineContext().ensureActive()
                if (account != LocalData.account) return
                when {
                    code == 409 -> {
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
                val elapsed = end-start
                val server = response.getLong("serverTime")
                if (elapsed <= best || end-sampled > 60000) {
                    best = elapsed
                    sampled = end
                    offset = server - start - elapsed/2
                }
                failures = 0
                initialized = true
                if (command != null) {
                    lastSent = end
                    val next = response.getLong("revision")
                    if (next != revision+1) {
                        state.value = null
                        initialized = false
                        published = 0L
                        continue
                    }
                    state.value = command.put("revision",next).put("senderId",account).put("timestamp",server)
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
                delay(300L shl failures)
                continue
            }
            if (pending.get()==null) withTimeoutOrNull(450) { wake.receive() }
        }
    }

    private suspend fun reconcile(snapshot: JSONObject) {
        val revision = snapshot.getLong("revision")
        val playing = snapshot.getBoolean("isPlaying")
        val target = snapshot.getDouble("currentTime") +
            if (playing) maxOf(0L,now()+offset-snapshot.getLong("timestamp"))/1000.0 else 0.0
        val id = snapshot.getJSONObject("song").getString("id")
        val leader = snapshot.optString("senderId")==account
        val update = event().put("target",target).put("revision",revision)
        if (revision != published) {
            update.put("snapshot",snapshot)
            published = revision
        }
        val position = withContext(Dispatchers.Main.immediate) {
            if (pending.get()!=null || LocalData.account!=account) null
            else NativePlaybackService.current?.reconcile(account,id,leader,target,playing)
        }
        if (pending.get()!=null) { published=0; return }
        if (leader && now()-lastSent>4000) {
            if (position!=null && position.second) {
                val heartbeat = JSONObject(snapshot.toString())
                heartbeat.remove("recentCommands")
                heartbeat.put("commandId",UUID.randomUUID().toString()).put("type","heartbeat")
                    .put("currentTime",position.first).put("isPlaying",true)
                pending.compareAndSet(null,heartbeat)
            } else if (position==null) update.put("action","heartbeat")
        }
        update.put("handled",position!=null)
        if (!leader || update.has("snapshot") || update.has("action")) emit(update)
    }
}
