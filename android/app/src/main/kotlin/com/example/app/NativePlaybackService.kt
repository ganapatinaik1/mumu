package com.example.app

import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Binder
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.launch
import org.json.JSONObject
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.getcapacitor.JSObject

// A single resolved recording per request. The existing queue still decides what to play next.
@UnstableApi
class NativePlaybackService : MediaSessionService() {
    companion object {
        const val LOCAL = "com.example.app.BIND_PLAYBACK"
        internal var current: NativePlaybackService? = null
            private set
    }
    private var handingOff=false
    private var profile: String? = null
    private var songId: String? = null
    inner class LocalBinder : Binder() { val service get() = this@NativePlaybackService }
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var player: ExoPlayer
    private var session: MediaSession? = null
    private var checkpointAt = 0L
    private var checkpointPosition = -1L
    private var meter: ListenMeter? = null
    @Volatile private var token: String? = null
    private var emit: ((JSObject) -> Unit)? = null

    private val tick = object : Runnable {
        override fun run() {
            if (!player.isPlaying || token == null) return
            snapshot()
            handler.postDelayed(this, 300)
        }
    }

    override fun onCreate() {
        super.onCreate()
        current = this
        player = ExoPlayer.Builder(this)
            .setAudioAttributes(AudioAttributes.DEFAULT, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        player.addListener(object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
                if (events.contains(Player.EVENT_POSITION_DISCONTINUITY)) meter?.discontinuity()
                snapshot()
                handler.removeCallbacks(tick)
                if (player.isPlaying) handler.postDelayed(tick, 300)
            }
        })
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val mediaSession = MediaSession.Builder(this, Controls(player)).setSessionActivity(open).build()
        session = mediaSession
        addSession(mediaSession)
    }

    override fun onBind(intent: Intent): IBinder? =
        if (intent.action == LOCAL) LocalBinder() else super.onBind(intent)

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? =
        if (controllerInfo.isTrusted || controllerInfo.packageName == packageName) session else null

    private fun snapshot(control: String? = null) {
        if (handingOff) return
        val key = token ?: return
        meter?.sample(player)
        checkpoint()
        playbackClock.value = key to ClockState(player.currentPosition.coerceAtLeast(0)/1000f,
            player.duration.coerceAtLeast(0)/1000f)
        val state = JSObject()
        state.put("token", key)
        state.put("position", player.currentPosition.coerceAtLeast(0) / 1000.0)
        state.put("duration", player.duration.coerceAtLeast(0) / 1000.0)
        state.put("ready", player.playbackState == Player.STATE_READY)
        state.put("ended", player.playbackState == Player.STATE_ENDED)
        state.put("playing", player.isPlaying)
        state.put("buffering", player.playbackState == Player.STATE_BUFFERING)
        state.put("requested", player.playWhenReady)
        state.put("failed", player.playerError != null)
        if (control != null) state.put("control", control)
        emit?.invoke(state)
    }

    // Keep updating position when the WebView is suspended. Never replace a newer queue.
    private fun checkpoint() {
        val a = profile ?: return
        val id = songId ?: return
        val now = SystemClock.elapsedRealtime()
        val ended = player.playbackState==Player.STATE_ENDED
        val position = if (ended) 0L else player.currentPosition
        if (position==checkpointPosition || (!ended && player.playbackState!=Player.STATE_READY)) return
        if (player.isPlaying && now-checkpointAt<10000) return
        checkpointAt = now
        checkpointPosition = position
        val c = applicationContext
        val generation = token
        LocalData.io.launch {
            runCatching {
                val key = stringPreferencesKey("resume:$a")
                c.settings.edit { prefs ->
                    if (a!=LocalData.account || generation!=token) return@edit
                    val saved = JSONObject(prefs[key] ?: return@edit)
                    val song = saved.getJSONArray("queue").optJSONObject(saved.getInt("index"))
                    if (song?.optString("id")==id) prefs[key]=saved.put("position",position/1000.0).toString()
                }
            }.onFailure { android.util.Log.w("MuMu","Unable to checkpoint playback") }
        }
    }

    // System controls act on the real player. Only external actions are echoed into friend sync.
    private inner class Controls(engine: Player) : ForwardingPlayer(engine) {
        override fun getAvailableCommands(): Player.Commands = super.getAvailableCommands().buildUpon()
            .addAll(Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM).build()
        override fun isCommandAvailable(command: Int) = availableCommands.contains(command)
        override fun seekToNext() = snapshot("next")
        override fun seekToNextMediaItem() = snapshot("next")
        override fun seekToPrevious() = snapshot("previous")
        override fun seekToPreviousMediaItem() = snapshot("previous")
        override fun play() = setPlayWhenReady(true)
        override fun pause() = setPlayWhenReady(false)
        override fun stop() = pause()
        override fun setPlayWhenReady(value: Boolean) {
            if (handingOff) return
            if (value && player.playbackState == Player.STATE_ENDED) player.seekTo(0)
            player.playWhenReady = value
            snapshot(if (value) "play" else "pause")
        }
        override fun seekTo(positionMs: Long) { player.seekTo(positionMs); snapshot("seek") }
        override fun seekTo(mediaItemIndex: Int, positionMs: Long) = seekTo(positionMs)
    }

    fun open(key: String, url: String, metadata: MediaMetadata, volume: Float, info: JSObject?, listener: (JSObject) -> Unit) {
        val uri = Uri.parse(url)
        val cached = info?.optBoolean("cache")==true
        require((uri.scheme == "https" && !uri.host.isNullOrEmpty() && uri.userInfo == null)
            || (cached && uri.scheme=="mumu-cache"))
        token = null
        handingOff=false
        resetSyncRate()
        player.pause()
        player.volume = volume.coerceIn(0f, 1f)
        val item = MediaItem.Builder().setMediaId(key).setUri(uri).setMediaMetadata(metadata).build()
        if (cached) player.setMediaSource(AudioCache.source(this,item,uri,requireNotNull(info)))
        else player.setMediaItem(item)
        checkpointAt = SystemClock.elapsedRealtime()
        checkpointPosition = -1L
        profile = info?.optString("account")
        songId = info?.optJSONObject("song")?.optString("id")
        meter = info?.takeIf { it.has("video") }?.let { ListenMeter(applicationContext,it) }
        emit = listener
        token = key
        player.prepare()
        snapshot()
    }

    internal fun bufferingFor(a:String,id:String)=!handingOff && token!=null && profile==a &&
        songId==id && player.playbackState==Player.STATE_BUFFERING
    private var adjusting=false
    internal fun resetSyncRate() {
        if(adjusting) player.setPlaybackSpeed(1f)
        adjusting=false
    }

    // Runs on the player looper. Remote adjustments never emit user controls.
    internal fun reconcile(a:String,id:String,follow:Boolean,target:Double,playing:Boolean):Pair<Double,Boolean>? {
        if(handingOff || token==null || a!=profile || songId!=id) return null
        if(follow && !playing && player.playWhenReady) player.pause()
        if(player.playbackState==Player.STATE_ENDED && follow && target+0.1<player.duration/1000.0){
            player.seekTo((target*1000).toLong().coerceAtLeast(0))
        }
        if(player.playbackState!=Player.STATE_READY) return null
        val position=player.currentPosition/1000.0
        if(follow && target>=0 && (player.duration<=0 || target*1000<player.duration)){
            val rate=friendRate(target-position,playing && player.isPlaying)
            if(rate==null || rate==1f) resetSyncRate()
            else if(kotlin.math.abs(rate-player.playbackParameters.speed)>0.0005f){
                player.setPlaybackSpeed(rate)
                adjusting=true
            }
            if(rate==null) player.seekTo((target*1000).toLong())
            if(player.playWhenReady!=playing) player.playWhenReady=playing
        } else resetSyncRate()
        return position to player.isPlaying
    }

    fun command(key: String, action: String, value: Double) {
        if (key != token) return
        if (action=="handoff") {
            // A non-empty timeline keeps the same Media3 notification and session.
            handingOff=true
            handler.removeCallbacks(tick)
            player.pause()
            meter=null
            return
        }
        if (handingOff) return
        when (action) {
            "play" -> {
                if (player.playbackState == Player.STATE_ENDED) player.seekTo(0)
                if (player.playbackState == Player.STATE_IDLE) player.prepare()
                player.play()
            }
            "pause" -> player.pause()
            "seek" -> player.seekTo((value.coerceAtLeast(0.0) * 1000).toLong())
            "volume" -> player.volume = value.toFloat().coerceIn(0f, 1f)
            else -> error("Unknown command")
        }
        snapshot()
    }

    fun close(key: String) {
        if (key != token) return
        token = null
        emit = null
        handler.removeCallbacks(tick)
        player.stop()
        player.clearMediaItems()
        stopSelf()
    }

    override fun onDestroy() {
        if (current===this) current=null
        token = null
        emit = null
        handler.removeCallbacks(tick)
        session?.release()
        session = null
        player.release()
        super.onDestroy()
    }
}
