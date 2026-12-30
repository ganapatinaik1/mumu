package com.example.app

import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.compose.runtime.*
import androidx.compose.ui.platform.ComposeView
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import kotlin.math.roundToInt

internal data class FooterBounds(val inset:Int=0,val navBottom:Int=0,val playerBottom:Int=0)
internal data class BrowsePlayback(val id:String="",val playing:Boolean=false)
internal class BrowseState(val page:JSONObject,val revision:String,val owner:String) {
    // Parse rows on the Capacitor plugin thread, once per incoming page.
    val sections=page.objects("sections").map { BrowseSection(it) }
}

internal class BrowseSection(val data:JSONObject) {
    val items=data.objects("items")
    val tracks=if(data.optString("type")=="rail") items.map { it.recording() } else emptyList()
}

@CapacitorPlugin(name="BrowseUi")
class BrowseUiPlugin : Plugin() {
    private var owner=""
    private var view:ComposeView?=null
    private var state by mutableStateOf<BrowseState?>(null)
    private val playback=mutableStateOf(BrowsePlayback())
    private var footer by mutableStateOf(FooterBounds())
    private var visible by mutableStateOf(false)
    private var blocked by mutableStateOf(false)
    // Only positions, never profile data. React Activity reuses the same owner on Home.
    private val positions=android.util.LruCache<String,Pair<Int,Int>>(24)

    private fun detach(destroy:Boolean=false) {
        view?.visibility=View.INVISIBLE
        if(destroy) view?.let {
            (it.parent as? ViewGroup)?.removeView(it)
            it.disposeComposition()
        }
        if(destroy) view=null
        owner=""
        state=null
        playback.value=BrowsePlayback()
        footer=FooterBounds()
        visible=false
        blocked=false
    }

    private fun attach(id:String) {
        playback.value=BrowsePlayback()
        owner=id
        if(view!=null) return
        val root=activity.findViewById<FrameLayout>(android.R.id.content)
        val host=ComposeView(activity)
        view=host
        host.visibility=View.INVISIBLE
        root.addView(host,FrameLayout.LayoutParams(1,1))
        host.setContent {
            state?.let { snapshot ->
                val id=snapshot.owner
                val backTarget=snapshot.page.optJSONObject("hero")?.takeIf { it.has("back") } ?: snapshot.page
                androidx.activity.compose.BackHandler(enabled=visible && !blocked && backTarget.has("back")) {
                    if(owner==id && visible && !blocked) notifyListeners("action",JSObject()
                        .put("owner",id).put("revision",snapshot.revision)
                        .put("index",backTarget.getInt("back")).put("value",""))
                }
                BrowseScreen(snapshot,playback,footer,id,positions) { index,value,input ->
                    if(owner==id && visible && !blocked) notifyListeners("action",JSObject()
                        .put("owner",id).put("revision",snapshot.revision)
                        .put("index",index).put("value",value).put("input",input))
                }
            }
        }
    }

    private fun layout(json:JSONObject) {
        val host=view ?: return
        val web=bridge.webView
        val scale=web.width/json.getDouble("viewport").coerceAtLeast(1.0)
        val origin=IntArray(2)
        val parent=IntArray(2)
        web.getLocationInWindow(origin)
        (host.parent as View).getLocationInWindow(parent)
        fun px(key:String)=(json.getDouble(key)*scale).roundToInt()
        host.layoutParams=FrameLayout.LayoutParams(px("width"),px("height")).apply {
            leftMargin=origin[0]-parent[0]+px("left")
            topMargin=origin[1]-parent[1]+px("top")
        }
        footer=FooterBounds(px("inset"),px("navBottom"),px("playerBottom"))
        visible=json.optBoolean("visible")
    }

    @PluginMethod fun update(call:PluginCall) {
        try {
            val id=call.getString("owner") ?: error("Missing owner")
            val op=call.getString("op")
            val next=if(op=="state" || op=="attach") BrowseState(JSONObject(call.getString("payload")!!),call.getString("revision")!!,id) else null
            activity.runOnUiThread {
                try {
                    if(op=="attach") {
                        attach(id)
                        layout(call.data)
                        blocked=call.getBoolean("blocked",false)==true
                        state=next
                    }
                    else if(owner==id) when(op) {
                        "detach" -> detach()
                        "layout" -> layout(call.data)
                        "playback" -> playback.value=BrowsePlayback(call.data.optString("current"),call.data.optBoolean("playing"))
                        "state" -> { state=next; blocked=call.getBoolean("blocked",false)==true }
                    }
                    view?.visibility=if(visible && !blocked && state!=null) View.VISIBLE else View.INVISIBLE
                    call.resolve()
                } catch(e:Exception) {
                    if(owner==id) detach(true)
                    call.reject("Cannot display browsing screen",e)
                }
            }
        } catch(e:Exception) { call.reject("Invalid browse state",e) }
    }

    override fun handleOnDestroy() {
        android.os.Handler(android.os.Looper.getMainLooper()).post { detach(true);positions.evictAll() }
        super.handleOnDestroy()
    }
}
