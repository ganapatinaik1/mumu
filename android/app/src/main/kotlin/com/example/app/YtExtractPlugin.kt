package com.example.app

import com.getcapacitor.JSObject
import com.metrolist.innertubex.extraction.AudioQuality
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

@CapacitorPlugin(name = "YtExtract")
class YtExtractPlugin : Plugin() {

    private val scope = CoroutineScope(Dispatchers.Main)

    @PluginMethod
    fun extract(call: PluginCall) {
        val videoId = call.getString("videoId") ?: return call.reject("missing videoId")
        val cookie = call.getString("cookie")
        scope.launch {
                android.util.Log.i("YtExtractPlugin", "extract start videoId=$videoId hasCookie=${!cookie.isNullOrBlank()}")
                val result = try {
                    withTimeout(45_000) {
                        MumuYtExtractor.extract(videoId, cookie, when(call.getString("quality")) {
                            "LOW" -> AudioQuality.LOW
                            "AUTO" -> AudioQuality.AUTO
                            else -> AudioQuality.HIGH
                        })
                    }
                } catch (t: Throwable) {
                    android.util.Log.w("YtExtractPlugin", "extract error", t)
                    null
                }
                android.util.Log.i("YtExtractPlugin", "extract done videoId=$videoId result=${result != null}")
if (result == null) {
                call.reject("no_stream")
            } else {
                val ret = JSObject()
                ret.put("audioUrl", result.audioUrl)
                val headers = JSObject()
                result.headers.forEach { (k, v) -> headers.put(k, v) }
                ret.put("headers", headers)
                ret.put("mimeType", result.mimeType ?: "")
                call.resolve(ret)
            }
        }
    }

    @PluginMethod
    fun lyrics(call: PluginCall) {
        val videoId = call.getString("videoId") ?: return call.reject("missing videoId")
        val cookie = call.getString("cookie")
        val artist = call.getString("artist")
        val title = call.getString("title")
        scope.launch {
            val result = try {
                kotlinx.coroutines.withTimeout(30_000) {
                    MumuYtExtractor.syncedLyrics(videoId, cookie, artist, title)
                }
            } catch (t: Throwable) {
                android.util.Log.w("YtExtractPlugin", "lyrics error", t)
                null
            }
            if (result == null) {
                call.reject("no_lyrics")
            } else {
                val ret = JSObject()
                val arr = org.json.JSONArray()
                result.lines.forEach { line ->
                    arr.put(org.json.JSONObject().apply {
                        put("text", line.text)
                        put("start", line.startMillis)
                        put("end", line.endMillis)
                    })
                }
                ret.put("lines", arr)
                call.resolve(ret)
            }
        }
    }
}