package com.example.app

import android.content.Context
import android.os.SystemClock
import androidx.media3.common.Player
import org.json.JSONObject
import kotlinx.coroutines.launch

/** Count elapsed playback, excluding seeks, buffering and paused time. */
internal class ListenMeter(private val context: Context, private val info: JSONObject) {
    private var last = -1L
    private var clock = 0L
    private var heard = 0L
    private var saved = 0L
    fun discontinuity() { last = -1L }
    fun sample(player: Player) {
        val now = SystemClock.elapsedRealtime()
        val position = player.currentPosition
        val delta = position-last
        if (last >= 0 && delta > 0) heard += minOf(delta, now-clock)
        last = if (player.isPlaying) position else -1L
        clock = now
        val threshold = if (player.duration > 0) minOf(20000L,player.duration/2) else 20000L
        if (heard < threshold || (saved > 0 && heard-saved < 30000L)) return
        val first = saved == 0L
        val seconds = ((heard-saved+500)/1000).toInt()
        saved = heard
        LocalData.io.launch {
            runCatching {
                LocalData.record(context,info.getString("account"),info.getString("video"),
                    info.getJSONObject("song"),seconds,first)
            }.onFailure { android.util.Log.w("MuMu","Unable to persist listening progress") }
        }
    }
}
