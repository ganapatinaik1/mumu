package com.example.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.models.YouTubeClient
import io.ktor.client.statement.bodyAsText
import com.metrolist.innertubex.cipher.PlayerConfigRepository
import com.metrolist.innertubex.cipher.RemotePlayerConfigStore
import com.metrolist.innertubex.cipher.YouTubeCipherService
import com.metrolist.innertubex.pages.AlbumItem
import com.metrolist.innertubex.pages.ArtistItem
import com.metrolist.innertubex.pages.SongItem
import com.metrolist.innertubex.pages.YTItem
import com.metrolist.innertubex.pages.SearchFilter
import com.metrolist.innertubex.pages.artistPage
import com.metrolist.innertubex.pages.albumPage
import com.metrolist.innertubex.pages.playlistPage
import com.metrolist.innertubex.pages.*
import com.metrolist.innertubex.pages.searchPage
import io.ktor.client.HttpClient
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import io.ktor.client.engine.okhttp.OkHttp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch
import kotlinx.coroutines.cancel
import org.json.JSONArray
import org.json.JSONObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@CapacitorPlugin(name = "YtBrowse")
class YtBrowsePlugin : Plugin() {

    private val scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Main)
    // InnerTube configures its anonymous client internally. Signed-in POSTs
    // inherit the caller's serializer for BrowseBody, SearchBody and NextBody.
    private val client = HttpClient(OkHttp) {
        install(ContentNegotiation) {
            json(Json { ignoreUnknownKeys = true; explicitNulls = false })
        }
    }
    private data class Cursor(val tube: InnerTube, val token: PageContinuation, val kind: String, val id: String?)
    private val cursors = android.util.LruCache<String, Cursor>(128)
    override fun handleOnDestroy() {
        scope.cancel()
        client.close()
        cursors.evictAll()
        super.handleOnDestroy()
    }
    private fun InnerTube.remember(ret: JSObject, token: PageContinuation?, kind: String, id: String? = null) {
        if (token == null) return
        val key = java.util.UUID.randomUUID().toString()
        cursors.put(key, Cursor(this, token, kind, id))
        ret.put("cursor", key)
    }

    private fun InnerTube.withCookie(cookie: String?) = apply {
        val saved = context.getSharedPreferences("yt_stream_prefs", 0).getString("yt_cookie", null)
        this.cookie = cookie?.takeIf { it.isNotBlank() } ?: saved
        useLoginForBrowse = !this.cookie.isNullOrBlank()
    }

    private fun artistJson(ref: com.metrolist.innertubex.pages.ArtistRef) =
        buildJsonObject { put("name", ref.name); put("id", ref.id) }

    private fun albumJson(ref: com.metrolist.innertubex.pages.AlbumRef) =
        buildJsonObject { put("name", ref.name); put("id", ref.id) }

    private fun itemToJson(item: YTItem): kotlinx.serialization.json.JsonObject = when (item) {
        is SongItem -> buildJsonObject {
            put("type", "song")
            put("id", item.id)
            put("title", item.title)
            put("thumbnail", item.thumbnail)
            put("artists", buildJsonArray { item.artists.forEach { add(artistJson(it)) } })
            put("album", item.album?.let { albumJson(it) } ?: kotlinx.serialization.json.JsonNull)
            put("duration", item.durationSeconds?.toString())
            put("videoType", item.musicVideoType)
            put("explicit", item.explicit)
        }
        is AlbumItem -> buildJsonObject {
            put("type", "album")
            put("id", item.id)
            put("title", item.title)
            put("thumbnail", item.thumbnail)
            put("artists", buildJsonArray { item.artists.forEach { add(artistJson(it)) } })
            put("year", item.year?.toString())
            put("explicit", item.explicit)
            put("playlistId", item.playlistId)
        }
        is ArtistItem -> buildJsonObject {
            put("type", "artist")
            put("subtitle", item.subtitle)
            put("id", item.id)
            put("title", item.title)
            put("thumbnail", item.thumbnail)
        }
        is BrowseLink -> buildJsonObject {
            put("type", "link")
            put("id", item.id)
            put("title", item.title)
            put("params", item.params)
        }
        else -> buildJsonObject {
            put("type", if (item is PlaylistItem) "playlist" else "unsupported")
            if (item is PlaylistItem) {
                put("subtitle", item.subtitle)
                put("author", item.author?.name)
            }
            put("id", item.id)
            put("title", item.title)
            put("thumbnail", item.thumbnail)
        }
    }

    private fun json(item: YTItem) = JSONObject(itemToJson(item).toString())
    private fun items(list: List<YTItem>) = JSONArray().apply {
        list.distinctBy { it::class to it.id }.forEach {
            if (it is SongItem || it is AlbumItem || it is ArtistItem || it is PlaylistItem || it is BrowseLink) put(json(it))
        }
    }
    private fun shelves(list: List<Section>) = JSONArray().apply {
        for (section in list) {
            val rows = items(section.items)
            if (rows.length() > 0) put(JSONObject().put("title", section.title.orEmpty())
                .put("items", rows).put("more", section.more?.let { json(it) }))
        }
    }

    private fun request(call: PluginCall, block: suspend InnerTube.(JSObject) -> Unit) {
        scope.launch {
            try {
                val result = withContext(Dispatchers.IO) {
                    val tube = InnerTube(client).withCookie(call.getString("cookie"))
                    val response = JSObject()
                    kotlinx.coroutines.withTimeout(20000) { tube.block(response) }
                    response
                }
                call.resolve(result)
            } catch (e: Exception) {
                val message = when (e) {
                    is kotlinx.coroutines.TimeoutCancellationException -> "Music service timed out. Check your connection and retry."
                    is java.io.IOException -> "Could not reach the music service. Check your connection."
                    is kotlinx.serialization.SerializationException -> "Unexpected music metadata format."
                    is IllegalArgumentException -> "This music link expired or is invalid. Refresh the list."
                    else -> "The music service could not load this page. Retry in a moment."
                }
                android.util.Log.w("YtBrowse", call.methodName + " failed: " + e.javaClass.simpleName)
                call.reject(message)
            }
        }
    }

    // Only fetch recording credits. A queue response can omit or reorder unavailable IDs.
    @PluginMethod
    fun songCredits(call: PluginCall) = request(call) { ret ->
        val input = requireNotNull(call.getArray("ids"))
        require(input.length() in 1..50)
        val ids = (0 until input.length()).map { input.getString(it) }.distinct()
        val valid = Regex("[a-zA-Z0-9_-]{11}")
        require(ids.all { valid.matches(it) })
        val response = getQueue(YouTubeClient.WEB_REMIX, ids, null)
        check(response.status.value in 200..299)
        val rows = JSONObject(response.bodyAsText()).optJSONArray("queueDatas") ?: JSONArray()
        val credits = JSONObject()
        for (i in 0 until rows.length()) {
            val content = rows.optJSONObject(i)?.optJSONObject("content") ?: continue
            val panel = content.optJSONObject("playlistPanelVideoWrapperRenderer")
                ?.optJSONObject("primaryRenderer") ?: content
            val video = panel.optJSONObject("playlistPanelVideoRenderer") ?: continue
            val id = video.optString("videoId")
            if (id !in ids) continue
            val short = video.optJSONObject("shortBylineText")
            val byline = short?.takeIf { it.has("runs") || it.has("simpleText") }
                ?: video.optJSONObject("longBylineText") ?: continue
            val runs = byline.optJSONArray("runs")
            val text = if (runs == null) byline.optString("simpleText") else buildString {
                for (j in 0 until runs.length()) append(runs.optJSONObject(j)?.optString("text").orEmpty())
            }
            val name = text.substringBefore(" • ").substringBefore(" · ").trim()
            if (name.isNotEmpty()) credits.put(id, name)
        }
        ret.put("credits", credits)
    }

    @PluginMethod
    fun search(call: PluginCall) = request(call) { ret ->
        val query = requireNotNull(call.getString("query"))
        val filter = when (call.getString("filter")) {
            "albums" -> SearchFilter.ALBUMS
            "artists" -> SearchFilter.ARTISTS
            "community" -> SearchFilter.COMMUNITY_PLAYLISTS
            "playlists" -> SearchFilter.FEATURED_PLAYLISTS
            "songs" -> SearchFilter.SONGS
            "videos" -> SearchFilter.VIDEOS
            else -> null
        }
        val page = searchPage(query, filter)
        remember(ret, page.continuation, "search")
        val results = page.items
        ret.put("song", items(results.filterIsInstance<SongItem>()))
        ret.put("artist", items(results.filterIsInstance<ArtistItem>()))
        ret.put("album", items(results.filterIsInstance<AlbumItem>()))
        ret.put("playlist", items(results.filterIsInstance<PlaylistItem>()))
    }

    @PluginMethod
    fun artistPage(call: PluginCall) = request(call) { ret ->
        val page = artistPage(requireNotNull(call.getString("browseId"))) ?: return@request
        ret.put("found", true)
        ret.put("artist", json(page.artist))
        ret.put("description", page.description)
        ret.put("subtitle", page.subscriberCountText)
        ret.put("sections", shelves(page.sections))
        ret.put("songs", items(page.sections.flatMap { it.items }.filterIsInstance<SongItem>()))
    }

    @PluginMethod
    fun continuePage(call: PluginCall) = request(call) { ret ->
        val cursor = requireNotNull(cursors.get(requireNotNull(call.getString("cursor"))))
        require(cursor.tube.cookie == cookie)
        with(cursor.tube) {
            if (cursor.kind == "home") {
                val page = moreSections(cursor.token)
                ret.put("shelves", shelves(page.sections))
                remember(ret, page.continuation, "home")
            } else {
                val page = when (cursor.kind) {
                    "radio" -> moreQueue(cursor.token, cursor.id)
                    "search" -> moreSearchResults(cursor.token)
                    else -> moreItems(cursor.token)
                }
                ret.put("songs", items(page.items.filterIsInstance<SongItem>()))
                if (cursor.kind == "search") ret.put("results", items(page.items))
                remember(ret, page.continuation, cursor.kind, cursor.id)
            }
        }
    }

    @PluginMethod
    fun albumPage(call: PluginCall) = request(call) { ret ->
        val page = albumPage(requireNotNull(call.getString("browseId"))) ?: return@request
        ret.put("found", true)
        ret.put("album", json(page.album))
        ret.put("subtitle", page.type)
        ret.put("description", page.description)
        ret.put("sections", shelves(page.sections))
        ret.put("songs", items(page.songs))
        remember(ret, page.songsContinuation, "tracks")
    }

    @PluginMethod
    fun playlistPage(call: PluginCall) = request(call) { ret ->
        val id = requireNotNull(call.getString("browseId")).removePrefix("VL")
        val page = try {
            playlistPage(id, useLoginForBrowse)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException || !id.startsWith("RD")) throw e
            null
        }
        if (page != null) {
            ret.put("playlist", json(page.playlist))
            ret.put("description", page.description)
            ret.put("subtitle", page.countText)
            ret.put("songs", items(page.items.items.filterIsInstance<SongItem>()))
            remember(ret, page.items.continuation, "tracks")
        }
        if ((ret.optJSONArray("songs")?.length() ?: 0) == 0) {
            val queue = watchQueue(playlistId = id)
            ret.put("songs", items(queue.items.items))
            remember(ret, queue.items.continuation, "radio", id)
        }
        ret.put("found", (ret.optJSONArray("songs")?.length() ?: 0) > 0)
    }

    @PluginMethod
    fun recommendations(call: PluginCall) = request(call) { ret ->
        val id = requireNotNull(call.getString("videoId"))
        require(id.matches(Regex("[a-zA-Z0-9_-]{11}")))
        val radio = watchQueue(videoId = id, playlistId = "RDAMVM$id")
        ret.put("songs", items(radio.items.items.filter { it.id != id }.take(24)))
    }

    @PluginMethod
    fun homeFeed(call: PluginCall) = request(call) { ret ->
        val id = call.getString("browseId") ?: "FEmusic_home"
        val params = call.getString("params")
        val page = try { browsePage(id, params) } catch (e: Exception) {
            if (!useLoginForBrowse) throw e
            useLoginForBrowse = false
            browsePage(id, params)
        }
        ret.put("chips", items(page.chips))
        ret.put("shelves", shelves(page.sections))
        remember(ret, page.continuation, "home")
    }
}
