package com.example.app

import androidx.compose.animation.*
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.*
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlin.math.abs

private enum class Content { Loading, Consent, Unavailable, Lines }

@Composable internal fun InlineLyrics(track:String,lyrics:LyricsModel,clock:StateFlow<ClockState>,send:Dispatch) {
    val uri = LocalUriHandler.current
    val content = when {
        track!=lyrics.id -> Content.Loading
        !lyrics.enabled -> Content.Consent
        lyrics.lines.isNotEmpty() -> Content.Lines
        lyrics.status.isBlank() || lyrics.status.startsWith("Looking") -> Content.Loading
        else -> Content.Unavailable
    }
    key(track) {
        AnimatedContent(content,Modifier.fillMaxSize(),contentAlignment=Alignment.Center,
            transitionSpec={ fadeIn(tween(200,70)) togetherWith fadeOut(tween(90)) },label="lyric content") { page ->
            when (page) {
                Content.Loading -> Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {
                    // Avoid flashing a spinner on immediate cache hits.
                    var waiting by remember { mutableStateOf(false) }
                    LaunchedEffect(Unit) { delay(250); waiting=true }
                    if(waiting) CircularProgressIndicator(Modifier.size(26.dp),strokeWidth=2.dp,color=Color.White)
                }
                Content.Consent -> Column(Modifier.verticalScroll(rememberScrollState()).padding(8.dp)) {
                    Text("Opening lyrics sends the track title and artist to your chosen service. Lyrics may be copyrighted.",
                        color=Color.White.copy(.85f))
                    TextButton(onClick={uri.openUri("https://lrclib.net/terms")}) { Text("LRCLIB terms") }
                    Button(onClick={send("provider","lrclib")}) { Text("Enable LRCLIB") }
                    if (lyrics.custom) TextButton(onClick={send("provider","custom")}) { Text("Use custom service") }
                }
                Content.Unavailable -> Column(horizontalAlignment=Alignment.CenterHorizontally) {
                    Text(lyrics.status,color=Color.White.copy(.85f))
                    TextButton(onClick={send("retry","")}) { Text("Retry") }
                }
                Content.Lines -> if (lyrics.lines.isNotEmpty()) VerseList(lyrics.lines,clock,send)
            }
        }
    }
}

private fun List<Verse>.activeIndex(seconds:Float):Int {
    var lo=0
    var hi=size
    while (lo<hi) {
        val mid=(lo+hi)/2
        if ((this[mid].at ?: Float.MAX_VALUE)<=seconds) lo=mid+1 else hi=mid
    }
    return lo-1
}

@Composable private fun VerseList(lines:List<Verse>,clock:StateFlow<ClockState>,send:Dispatch) {
    val timed=lines.first().at!=null
    val time by clock.collectAsState()
    val active by remember(lines) { derivedStateOf { if(timed) lines.activeIndex(time.elapsed) else -1 } }
    val list=rememberLazyListState(initialFirstVisibleItemIndex=active.coerceAtLeast(0))
    val dragging by list.interactionSource.collectIsDraggedAsState()
    var following by remember { mutableStateOf(true) }
    LaunchedEffect(dragging) {
        if (dragging) following=false
        else if (!following) {
            snapshotFlow { list.isScrollInProgress }.first { !it }
            delay(4000)
            following=true
        }
    }
    LaunchedEffect(active,following,dragging) {
        if (!timed || !following || dragging) return@LaunchedEffect
        val index=active.coerceAtLeast(0)
        // Avoid scrolling through the entire recording after a long seek.
        if (abs(list.firstVisibleItemIndex-index)>5) list.scrollToItem(index)
        else list.animateScrollToItem(index)
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val edge=if(timed) maxHeight*.38f else 12.dp
        val mask=remember { Brush.verticalGradient(0f to Color.Transparent,.1f to Color.White,
            .87f to Color.White,1f to Color.Transparent) }
        LazyColumn(Modifier.fillMaxSize().graphicsLayer { compositingStrategy=CompositingStrategy.Offscreen }
            .drawWithContent { drawContent(); drawRect(mask,blendMode=BlendMode.DstIn) },
            state=list,contentPadding=PaddingValues(top=edge,bottom=if(timed) maxHeight*.62f else 32.dp)) {
            itemsIndexed(lines) { i,line ->
                val emphasized=!timed || active==i
                val scale by animateFloatAsState(if(emphasized) 1f else .945f,tween(300),label="line scale")
                val tint by animateColorAsState(if(emphasized) Color.White else Color.White.copy(.5f),
                    tween(260),label="line highlight")
                Text(line.text,Modifier.fillMaxWidth().graphicsLayer {
                    scaleX=scale; scaleY=scale; transformOrigin=TransformOrigin(0f,.5f)
                }.clickable(enabled=timed) {
                    following=true
                    send("seek",line.at.toString())
                }.padding(horizontal=6.dp,vertical=10.dp),color=tint,fontWeight=FontWeight.Bold,
                    fontSize=if(timed) 25.sp else 19.sp,lineHeight=if(timed) 31.sp else 26.sp)
            }
        }
    }
}
