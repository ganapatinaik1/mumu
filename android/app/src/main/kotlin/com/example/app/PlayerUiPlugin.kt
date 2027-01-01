package com.example.app

import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.compose.runtime.*
import androidx.compose.ui.platform.ComposeView
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

internal data class ClockState(val elapsed: Float=0f, val duration: Float=0f)
// Playback and UI share the native clock. The load token fences late ticks from prior tracks.
internal val playbackClock = MutableStateFlow("" to ClockState())
internal data class Recording(val id:String, val title:String, val artist:String, val art:String, val alternate:String="")
internal data class Verse(val at:Float?, val text:String)
internal typealias Dispatch = (String,String)->Unit

private fun <T> JSONArray?.rows(read:(JSONObject)->T):List<T> =
    if (this==null) emptyList() else List(length()) { read(getJSONObject(it)) }

internal class PlayerModel(json:JSONObject) {
    val queue = json.optJSONArray("queue").rows {
        Recording(it.getString("id"),it.optString("title"),it.optString("artist"),it.optString("art"))
    }
    val index = json.getInt("index")
    val track = queue[index]
    val playing = json.optBoolean("playing")
    val loading = json.optBoolean("loading")
    val favorite = json.optBoolean("favorite")
    val shuffle = json.optBoolean("shuffle")
    val repeat = json.optString("repeat")
    val friend = json.optString("friend")
    val syncStatus = json.optString("syncStatus")
    val error = json.optString("error")
    val playlists = json.optJSONArray("playlists").rows { it.getString("id") to it.getString("name") }
    val revision = json.getString("revision")
    val accent = json.optString("accent")
}

internal class LyricsModel(json:JSONObject=JSONObject()) {
    val id = json.optString("id")
    val status = json.optString("status")
    val lines = json.optJSONArray("lines").rows {
        Verse(if (it.isNull("at")) null else it.getDouble("at").toFloat(),it.getString("text"))
    }
}

@CapacitorPlugin(name="PlayerUi")
class PlayerUiPlugin : Plugin() {
    private var owner = ""
    private var view: ComposeView? = null
    private val model = MutableStateFlow<PlayerModel?>(null)
    private val clock = MutableStateFlow(ClockState())
    private var activeLoad by mutableStateOf("")
    private val lyrics = MutableStateFlow(LyricsModel())

    private fun detach() {
        view?.let {
            (it.parent as? ViewGroup)?.removeView(it)
            it.disposeComposition()
        }
        view = null
        owner = ""
        activeLoad = ""
        model.value = null
        clock.value = ClockState()
        lyrics.value = LyricsModel()
    }

    private fun attach(id:String) {
        detach()
        owner = id
        val root = activity.findViewById<FrameLayout>(android.R.id.content)
        // The interactive player must stay above later-mounted browsing screens.
        val host = ComposeView(activity).apply { translationZ=1f }
        view = host
        host.visibility = View.INVISIBLE
        root.addView(host,FrameLayout.LayoutParams(1,1))
        host.setContent {
            val load = activeLoad
            LaunchedEffect(load) {
                if (load.isNotEmpty()) playbackClock.collect { (key,time) ->
                    if (key==load && activeLoad==key) clock.value=time
                }
            }
            val state by model.collectAsState()
            val text by lyrics.collectAsState()
            state?.let { player ->
                PlayerSurface(player,clock,text) { action,value ->
                    if (owner==id) notifyListeners("action",JSObject().put("owner",id)
                        .put("track",player.track.id).put("revision",player.revision)
                        .put("action",action).put("value",value))
                }
            }
        }
    }

    // Match the actual WebView slot, including the app's navigation and safe area.
    private fun layout(bounds: JSONObject) {
        val host = view ?: return
        val web = bridge.webView
        val scale = web.width / bounds.getDouble("viewport").coerceAtLeast(1.0)
        val origin = IntArray(2)
        val parent = IntArray(2)
        web.getLocationInWindow(origin)
        (host.parent as View).getLocationInWindow(parent)
        fun px(name:String) = (bounds.getDouble(name)*scale).roundToInt()
        host.layoutParams = FrameLayout.LayoutParams(px("width"),px("height")).apply {
            leftMargin = origin[0]-parent[0]+px("left")
            topMargin = origin[1]-parent[1]+px("top")
        }
        host.visibility = if (bounds.optBoolean("visible")) View.VISIBLE else View.INVISIBLE
    }

    @PluginMethod fun update(call: PluginCall) {
        try {
            val json = call.data
            val id = json.getString("owner") ?: error("Missing owner")
            val operation = json.getString("op")
            val next = if (operation=="state") PlayerModel(json) else null
            val lines = if (operation=="lyrics") LyricsModel(json) else null
            activity.runOnUiThread {
                try {
                    if (operation=="attach") attach(id)
                    else if (owner==id) when(operation) {
                        "detach" -> detach()
                        "message" -> android.widget.Toast.makeText(activity,json.optString("text"),android.widget.Toast.LENGTH_SHORT).show()
                        "layout" -> layout(json)
                        "state" -> {
                            if (model.value?.track?.id != next?.track?.id) {
                                activeLoad=""
                                clock.value=ClockState()
                                lyrics.value=LyricsModel()
                            }
                            model.value = next
                        }
                        "clock" -> if (json.optString("id")==model.value?.track?.id) {
                            activeLoad=json.optString("load")
                            if (activeLoad.isEmpty()) clock.value = ClockState(
                                json.optDouble("time",0.0).toFloat(),json.optDouble("duration",0.0).toFloat())
                        }
                        "lyrics" -> if (lines!=null && lines.id==model.value?.track?.id) lyrics.value = lines
                    }
                    call.resolve()
                } catch (e:Exception) {
                    if (owner==id) detach()
                    call.reject("Cannot display player",e)
                }
            }
        } catch (e:Exception) { call.reject("Invalid player state",e) }
    }

    override fun handleOnDestroy() { activity.runOnUiThread { detach() } }
}
