package com.example.app

import android.os.SystemClock
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.*
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** One outstanding RPC; independent pushes are coalesced by snapshot revision. */
internal class FriendWire(private val session:String,private val token:String,private val wake:()->Unit) {
    companion object {
        private val client=OkHttpClient.Builder().connectTimeout(5,TimeUnit.SECONDS)
            .pingInterval(15,TimeUnit.SECONDS).followRedirects(false).build()
    }
    private var socket:WebSocket?=null
    private var nextAttempt=0L
    private var retry=1000L
    private var sequence=0L
    private var reply:Pair<Long,CompletableDeferred<JSONObject>>?=null
    private var stopped=false
    @Volatile var connection=0L
        private set
    @Volatile var online=false
        private set
    val push=AtomicReference<JSONObject?>()
    @Synchronized fun connect() {
        if(stopped || socket!=null || SystemClock.elapsedRealtime()<nextAttempt) return
        val req=Request.Builder().url("$ORIGIN/api/sync/sessions/$session/live")
            .header("Authorization","Bearer $token").build()
        socket=client.newWebSocket(req,object:WebSocketListener(){
            override fun onOpen(webSocket:WebSocket,response:Response) = synchronized(this@FriendWire) {
                if(socket===webSocket){ connection++; online=true; wake() }
            }
            override fun onMessage(webSocket:WebSocket,text:String) {
                val data=runCatching { JSONObject(text) }.getOrNull() ?: return
                synchronized(this@FriendWire) {
                    if(socket!==webSocket) return
                    if(data.has("id")){
                        reply?.takeIf { it.first==data.optLong("id") }?.second?.complete(data)
                    } else data.optJSONObject("sync_state")?.let { update ->
                        if(update.optLong("revision")>(push.get()?.optLong("revision")?:0)) {
                            push.set(update)
                            wake()
                        }
                    }
                }
            }
            override fun onFailure(webSocket:WebSocket,t:Throwable,response:Response?) = dropped(webSocket)
            override fun onClosing(webSocket:WebSocket,code:Int,reason:String) = dropped(webSocket)
        })
    }
    @Synchronized private fun dropped(ws:WebSocket){
        if(socket!==ws) return
        socket=null
        online=false
        push.set(null)
        ws.cancel()
        nextAttempt=SystemClock.elapsedRealtime()+retry
        retry=minOf(30000L,retry*2)
        reply?.second?.completeExceptionally(IOException("Live connection interrupted"))
        wake()
    }
    suspend fun call(frame:JSONObject):JSONObject {
        val wait=CompletableDeferred<JSONObject>()
        val ws=synchronized(this) {
            val current=socket?.takeIf { online } ?: throw IOException("Offline")
            val id=++sequence
            reply=id to wait
            if(!current.send(frame.put("id",id).toString())) dropped(current)
            current
        }
        val result=withTimeoutOrNull(3500){wait.await()}
        if(result==null){ dropped(ws); throw IOException("No live acknowledgement") }
        synchronized(this){ retry=1000L; reply=null }
        return result
    }
    @Synchronized fun close(){
        stopped=true
        socket?.let { dropped(it) }
    }
}
