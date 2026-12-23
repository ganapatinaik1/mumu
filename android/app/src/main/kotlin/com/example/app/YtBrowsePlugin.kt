package com.example.app

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.metrolist.innertubex.InnerTube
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
import com.metrolist.innertubex.pages.home
import com.metrolist.innertubex.pages.searchPage
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@CapacitorPlugin(name = "YtBrowse")
class YtBrowsePlugin : Plugin() {

    private val scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Main)
    private fun httpClient(): HttpClient = HttpClient(OkHttp)

    private fun InnerTube.withCookie(cookie: String?) = apply {
        if (!cookie.isNullOrBlank()) this.cookie = cookie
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
        }
        is AlbumItem -> buildJsonObject {
            put("type", "album")
            put("id", item.id)
            put("title", item.title)
            put("thumbnail", item.thumbnail)
            put("artists", buildJsonArray { item.artists.forEach { add(artistJson(it)) } })
            put("year", item.year?.toString())
        }
        is ArtistItem -> buildJsonObject {
            put("type", "artist")
            put("id", item.id)
            put("title", item.title)
            put("thumbnail", item.thumbnail)
        }
        else -> buildJsonObject {
            put("type", "playlist")
            put("id", item.id)
            put("title", item.title)
            put("thumbnail", item.thumbnail)
        }
    }

    private fun kotlinx.serialization.json.JsonObject.toJsObject(): JSObject {
        val ret = JSObject()
        for (k in keys) {
            val v = get(k)
            when (v) {
                is kotlinx.serialization.json.JsonArray -> {
                    val arr = org.json.JSONArray()
                    v.forEach { element ->
                        when (element) {
                            is kotlinx.serialization.json.JsonObject -> arr.put(element.toJsObject())
                            is kotlinx.serialization.json.JsonPrimitive -> arr.put(element.content)
                            else -> arr.put(element.toString())
                        }
                    }
                    ret.put(k, arr)
                }
                is kotlinx.serialization.json.JsonObject -> ret.put(k, v.toJsObject())
                is kotlinx.serialization.json.JsonNull -> ret.put(k, JSONObject.NULL)
                is kotlinx.serialization.json.JsonPrimitive -> {
                    if (v.isString) ret.put(k, v.content)
                    else {
                        val asBool = v.content.toBooleanStrictOrNull()
                        if (asBool != null) ret.put(k, asBool) else ret.put(k, v.content.toDoubleOrNull() ?: v.content)
                    }
                }
                else -> ret.put(k, v.toString())
            }
        }
        return ret
    }

    @PluginMethod
    fun search(call: PluginCall) {
        val query = call.getString("query") ?: return call.reject("missing query")
        val filterName = call.getString("filter") // all|songs|videos|albums|artists|playlists
        val cookie = call.getString("cookie")
        scope.launch {
            try {
                val result = kotlinx.coroutines.withTimeout(25_000) {
                    withContext(Dispatchers.IO) {
                        val httpClient = httpClient()
                        try {
                            val innerTube = InnerTube(httpClient).withCookie(cookie)
                            val filter = when (filterName) {
                                "albums" -> SearchFilter.ALBUMS
                                "artists" -> SearchFilter.ARTISTS
                                "playlists" -> SearchFilter.FEATURED_PLAYLISTS
                                "songs" -> SearchFilter.SONGS
                                "videos" -> SearchFilter.VIDEOS
                                else -> null
                            }
                            val page = innerTube.searchPage(query, filter)
                            val byType = mutableMapOf(
                                "song" to mutableListOf<kotlinx.serialization.json.JsonObject>(),
                                "album" to mutableListOf<kotlinx.serialization.json.JsonObject>(),
                                "artist" to mutableListOf<kotlinx.serialization.json.JsonObject>(),
                                "playlist" to mutableListOf<kotlinx.serialization.json.JsonObject>(),
                            )
                            for (section in page.sections) {
                                for (item in section.items) {
                                    val obj = itemToJson(item)
                                    val t = obj.get("type")?.let { (it as kotlinx.serialization.json.JsonPrimitive).content } ?: continue
                                    byType[t]?.add(obj)
                                }
                            }
                            val ret = JSObject()
                            for ((t, list) in byType) {
                                val arr = org.json.JSONArray()
                                list.forEach { arr.put(it.toJsObject()) }
                                ret.put(t, arr)
                            }
                            ret
                        } finally {
                            httpClient.close()
                        }
                    }
                }
                call.resolve(result)
            } catch (t: Throwable) {
                android.util.Log.w("YtBrowsePlugin", "search failed", t)
                call.reject("search_failed: ${t.message}")
            }
        }
    }

    @PluginMethod
    fun artistPage(call: PluginCall) {
        val browseId = call.getString("browseId") ?: return call.reject("missing browseId")
        val cookie = call.getString("cookie")
        scope.launch {
            try {
                val result = kotlinx.coroutines.withTimeout(25_000) {
                    withContext(Dispatchers.IO) {
                        val httpClient = httpClient()
                        try {
                            val innerTube = InnerTube(httpClient).withCookie(cookie)
                            val page = innerTube.artistPage(browseId)
                            val ret = JSObject()
                            if (page == null) {
                                ret.put("found", false)
                                call.resolve(ret)
                                return@withContext
                            }
                            ret.put("found", true)
                            val artist = page.artist
                            val artistObj = buildJsonObject {
                                put("id", artist.id)
                                put("title", artist.title)
                                put("thumbnail", artist.thumbnail)
                            }
                            ret.put("artist", artistObj.toJsObject())
                            val songs = org.json.JSONArray()
                            val albums = org.json.JSONArray()
                            val related = org.json.JSONArray()
                            for (section in page.sections) {
                                for (item in section.items) {
                                    val obj = itemToJson(item)
                                    val t = obj.get("type")?.let { (it as kotlinx.serialization.json.JsonPrimitive).content } ?: continue
                                    val js = obj.toJsObject()
                                    when (t) {
                                        "song" -> songs.put(js)
                                        "album" -> albums.put(js)
                                        "artist" -> related.put(js)
                                    }
                                }
                            }
                            ret.put("songs", songs)
                            ret.put("albums", albums)
                            ret.put("related", related)
                            call.resolve(ret)
                        } finally {
                            httpClient.close()
                        }
                    }
                }
            } catch (t: Throwable) {
                android.util.Log.w("YtBrowsePlugin", "artistPage failed", t)
                call.reject("artist_failed: ${t.message}")
            }
        }
    }

    @PluginMethod
    fun albumPage(call: PluginCall) {
        val browseId = call.getString("browseId") ?: return call.reject("missing browseId")
        val cookie = call.getString("cookie")
        scope.launch {
            try {
                val result = kotlinx.coroutines.withTimeout(25_000) {
                    withContext(Dispatchers.IO) {
                        val httpClient = httpClient()
                        try {
                            val innerTube = InnerTube(httpClient).withCookie(cookie)
                            val page = innerTube.albumPage(browseId)
                            val ret = JSObject()
                            if (page == null) {
                                ret.put("found", false)
                                call.resolve(ret)
                                return@withContext
                            }
                            ret.put("found", true)
                            val album = page.album
                            val albumObj = buildJsonObject {
                                put("id", album.id)
                                put("title", album.title)
                                put("thumbnail", album.thumbnail)
                                put("artists", buildJsonArray { album.artists.forEach { add(artistJson(it)) } })
                                put("year", album.year?.toString())
                            }
                            ret.put("album", albumObj.toJsObject())
                            val songs = org.json.JSONArray()
                            for (song in page.songs) {
                                songs.put(itemToJson(song).toJsObject())
                            }
                            ret.put("songs", songs)
                            call.resolve(ret)
                        } finally {
                            httpClient.close()
                        }
                    }
                }
            } catch (t: Throwable) {
                android.util.Log.w("YtBrowsePlugin", "albumPage failed", t)
                call.reject("album_failed: ${t.message}")
            }
        }
    }

    @PluginMethod
    fun playlistPage(call: PluginCall) {
        val browseId = call.getString("browseId") ?: return call.reject("missing browseId")
        val cookie = call.getString("cookie")
        scope.launch {
            try {
                val result = kotlinx.coroutines.withTimeout(25_000) {
                    withContext(Dispatchers.IO) {
                        val httpClient = httpClient()
                        try {
                            val innerTube = InnerTube(httpClient).withCookie(cookie)
                            val page = innerTube.playlistPage(browseId)
                            val ret = JSObject()
                            if (page == null) {
                                ret.put("found", false)
                                call.resolve(ret)
                                return@withContext
                            }
                            ret.put("found", true)
                            val pl = page.playlist
                            val playlistObj = buildJsonObject {
                                put("id", pl.id)
                                put("title", pl.title)
                                put("thumbnail", pl.thumbnail)
                                put("author", pl.author?.name)
                            }
                            ret.put("playlist", playlistObj.toJsObject())
                            val songs = org.json.JSONArray()
                            val collected = mutableListOf<YTItem>()
                            for (section in page.sections) collected.addAll(section.items)
                            for (item in collected) {
                                if (item is com.metrolist.innertubex.pages.SongItem) {
                                    songs.put(itemToJson(item).toJsObject())
                                }
                            }
                            ret.put("songs", songs)
                            call.resolve(ret)
                        } finally {
                            httpClient.close()
                        }
                    }
                }
            } catch (t: Throwable) {
                android.util.Log.w("YtBrowsePlugin", "playlistPage failed", t)
                call.reject("playlist_failed: ${t.message}")
            }
        }
    }

    @PluginMethod
    fun homeFeed(call: PluginCall) {
        val cookie = call.getString("cookie")
        scope.launch {
            try {
                val result = kotlinx.coroutines.withTimeout(25_000) {
                    withContext(Dispatchers.IO) {
                        val httpClient = httpClient()
                        try {
                            val innerTube = InnerTube(httpClient).withCookie(cookie)
                            val page = innerTube.home()
                            val ret = JSObject()
                            val shelves = org.json.JSONArray()
                            for (section in page.sections) {
                                val shelf = org.json.JSONArray()
                                for (item in section.items) {
                                    shelf.put(itemToJson(item).toJsObject())
                                }
                                val obj = org.json.JSONArray()
                                // build a small object: title + items
                                val o = JSONObject()
                                o.put("title", section.title ?: "")
                                val arr = org.json.JSONArray()
                                for (item in section.items) arr.put(itemToJson(item).toJsObject())
                                o.put("items", arr)
                                shelves.put(o)
                            }
                            ret.put("shelves", shelves)
                            call.resolve(ret)
                        } finally {
                            httpClient.close()
                        }
                    }
                }
            } catch (t: Throwable) {
                android.util.Log.w("YtBrowsePlugin", "homeFeed failed", t)
                call.reject("home_failed: ${t.message}")
            }
        }
    }
}
