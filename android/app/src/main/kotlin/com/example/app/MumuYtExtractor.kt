package com.example.app

import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.cipher.PlayerConfigRepository
import com.metrolist.innertubex.cipher.RemotePlayerConfigStore
import com.metrolist.innertubex.cipher.YouTubeCipherService
import com.metrolist.innertubex.extraction.AudioQuality
import com.metrolist.innertubex.extraction.ContentHints
import com.metrolist.innertubex.extraction.InnerTubeExtractor
import com.metrolist.innertubex.extraction.YtConfigParserImpl
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

object MumuYtExtractor {
    data class Result(
        val audioUrl: String,
        val headers: Map<String, String>,
        val mimeType: String?,
    )

    data class LyricLine(
        val text: String,
        val startMillis: Long,
        val endMillis: Long,
    )

    data class SyncedResult(
        val lines: List<LyricLine>,
    )

    private val noopLogger = com.metrolist.innertubex.InnerTubeLogger.NONE

    suspend fun extract(videoId: String, cookie: String?, quality: AudioQuality = AudioQuality.HIGH): Result? = withContext(Dispatchers.IO) {
        val httpClient = HttpClient(OkHttp)
        try {
            val innerTube = InnerTube(httpClient)
            if (!cookie.isNullOrBlank()) innerTube.cookie = cookie

            val configStore = RemotePlayerConfigStore(
                httpClient,
                PlayerConfigRepository.disabled(),
                noopLogger,
            )
            val cipher = YouTubeCipherService(httpClient, configStore, noopLogger)
            val configParser = YtConfigParserImpl(
                httpClient, innerTube, configStore, noopLogger, cipherService = cipher,
            )
            val extractor = InnerTubeExtractor(
                configParser = configParser,
                cipherService = cipher,
                innerTube = innerTube,
            )
            val stream = extractor.extract(
                videoId = videoId,
                hints = ContentHints(wantVideo = false),
                audioQuality = quality,
            )
            if (stream == null) return@withContext null
            Result(stream.audioUrl, stream.headers, stream.mimeType)
        } catch (t: Throwable) {
            android.util.Log.w("MumuYtExtractor", "extract failed: ${t.message}", t)
            null
        } finally {
            httpClient.close()
        }
    }

    suspend fun syncedLyrics(videoId: String, cookie: String?, artist: String?, title: String?): SyncedResult? = withContext(Dispatchers.IO) {
        fetchLrcLib(artist, title)
    }

    private suspend fun fetchLrcLib(artist: String?, title: String?): SyncedResult? = withContext(Dispatchers.IO) {
        if (artist.isNullOrBlank() || title.isNullOrBlank()) return@withContext null
        try {
            val url = "https://lrclib.net/api/get?artist_name=${java.net.URLEncoder.encode(artist, "UTF-8")}&track_name=${java.net.URLEncoder.encode(title, "UTF-8")}"
            val conn = java.net.URL(url).openConnection() as java.net.HttpURLConnection
            conn.requestMethod = "GET"
            conn.connectTimeout = 10000
            conn.readTimeout = 10000
            val code = conn.responseCode
            val bodyText = if (code == 200) conn.inputStream.bufferedReader().use { it.readText() } else ""
            conn.disconnect()
            if (code != 200) return@withContext null
            val root = kotlinx.serialization.json.Json.parseToJsonElement(bodyText).jsonObject
            val syncedEl = root["syncedLyrics"] ?: return@withContext null
            val synced = (syncedEl as? kotlinx.serialization.json.JsonPrimitive)?.content ?: return@withContext null
            if (synced.isBlank()) return@withContext null
            val parsed = parseLrc(synced)
            if (parsed.isEmpty()) null else SyncedResult(parsed)
        } catch (t: Throwable) {
            android.util.Log.w("MumuYtExtractor", "lrclib error", t)
            null
        }
    }

    private fun parseLrc(lrc: String): List<LyricLine> {
        val out = mutableListOf<LyricLine>()
        for (raw in lrc.lines()) {
            val line = raw.trim()
            val times = Regex("\\[(\\d{1,2}):(\\d{2})(?:\\.(\\d{1,3}))?]")
            var start = 0L
            val m = times.findAll(line)
            if (!m.any()) continue
            // use the first timestamp as start, keep rest of line as text
            val first = m.first()
            val mm = first.groupValues
            val minutes = mm[1].toLongOrNull() ?: 0
            val seconds = mm[2].toLongOrNull() ?: 0
            val millis = mm[3].let { if (it.isEmpty()) 0 else it.padEnd(3, '0').toLong() } ?: 0
            start = minutes * 60000 + seconds * 1000 + millis
            val text = line.substring(first.range.last + 1).trim()
            if (text.isNotEmpty()) out.add(MumuYtExtractor.LyricLine(text, start, start + 5000))
        }
        return out
    }
}