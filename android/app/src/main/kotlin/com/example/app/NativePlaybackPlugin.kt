package com.example.app

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.Uri
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@UnstableApi
@CapacitorPlugin(name = "NativePlayback")
class NativePlaybackPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())
    private var connection: ServiceConnection? = null
    private var service: NativePlaybackService? = null
    private var pending: PluginCall? = null
    private var token: String? = null
    private val timeout = Runnable { disconnect("Playback service timed out") }

    private fun disconnect(reason: String) {
        main.removeCallbacks(timeout)
        pending?.reject(reason)
        pending = null
        token?.let { service?.close(it) }
        token = null
        service = null
        connection?.let {
            try { context.applicationContext.unbindService(it) }
            catch (_: IllegalArgumentException) { /* Failed bind or already detached. */ }
        }
        connection = null
    }

    private fun attach() {
        val call = pending ?: return
        val engine = service ?: return
        main.removeCallbacks(timeout)
        pending = null
        try {
            val metadata = MediaMetadata.Builder().setTitle(call.getString("title"))
                .setArtist(call.getString("artist")).setAlbumTitle(call.getString("album"))
            call.getString("artwork")?.let { Uri.parse(it) }?.takeIf { it.scheme == "https" }?.let { metadata.setArtworkUri(it) }
            engine.open(requireNotNull(token), requireNotNull(call.getString("url")), metadata.build(),
                call.getDouble("volume", 1.0)!!.toFloat(), call.getObject("info")) { notifyListeners("state", it) }
            call.resolve()
        } catch (_: Exception) {
            disconnect("Cannot load track")
            call.reject("Cannot load track")
        }
    }

    @PluginMethod
    fun open(call: PluginCall) {
        main.post {
            val key = call.getString("token") ?: return@post call.reject("Missing track token")
            pending?.reject("Track changed")
            pending = call
            token = key
            if (service != null) return@post attach()
            main.removeCallbacks(timeout)
            main.postDelayed(timeout, 8000)
            if (connection != null) return@post
            val binding = object : ServiceConnection {
                override fun onServiceConnected(name: ComponentName, binder: IBinder) {
                    if (connection !== this) return
                    service = (binder as NativePlaybackService.LocalBinder).service
                    attach()
                }
                override fun onServiceDisconnected(name: ComponentName) {
                    if (connection !== this) return
                    val key = token
                    service = null
                    disconnect("Playback service disconnected")
                    if (key != null) notifyListeners("disconnected", com.getcapacitor.JSObject().put("token", key))
                }
            }
            connection = binding
            val intent = Intent(context, NativePlaybackService::class.java).setAction(NativePlaybackService.LOCAL)
            try {
                if (!context.applicationContext.bindService(intent, binding, Context.BIND_AUTO_CREATE))
                    disconnect("Playback service unavailable")
            } catch (_: Exception) { disconnect("Could not bind playback service") }
        }
    }

    @PluginMethod
    fun command(call: PluginCall) {
        main.post {
            val key = call.getString("token")
            if (key == null || key != token) return@post call.resolve()
            val action = call.getString("action").orEmpty()
            try {
                if (action == "close") disconnect("Track closed")
                else requireNotNull(service).command(key, action, call.getDouble("value", 0.0)!!)
                call.resolve()
            } catch (_: Exception) { call.reject("Playback command failed") }
        }
    }

    override fun handleOnDestroy() {
        main.post { disconnect("Player closed") }
    }
}
