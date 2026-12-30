package com.example.app

import android.graphics.drawable.BitmapDrawable
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.QueueMusic
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.palette.graphics.Palette
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import kotlin.math.abs

private val ink = Color(0xff0b0b10)
internal val muted = Color.White.copy(alpha=.66f)
internal enum class Panel { Player, Queue, Lyrics, Menu, Playlists }

@Composable internal fun Action(icon:ImageVector,label:String,tint:Color=Color.White,size:Int=25,click:()->Unit) {
    IconButton(onClick=click) { Icon(icon,label,Modifier.size(size.dp),tint=tint) }
}

@Composable internal fun Cover(track:Recording,modifier:Modifier,onBitmap:((android.graphics.Bitmap)->Unit)?=null) {
    val context = LocalContext.current
    val model = remember(track.art,onBitmap!=null,context) {
        ImageRequest.Builder(context).data(track.art.takeIf { it.startsWith("https://") })
            .allowHardware(onBitmap==null).crossfade(true).build()
    }
    Box(modifier.background(Color(0xff292831)),contentAlignment=Alignment.Center) {
        Icon(Icons.Default.MusicNote,null,Modifier.fillMaxSize(.34f),tint=muted)
        AsyncImage(model,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop,onSuccess={
            (it.result.drawable as? BitmapDrawable)?.bitmap?.let { bitmap -> onBitmap?.invoke(bitmap) }
        })
    }
}

@Composable internal fun Names(track:Recording,modifier:Modifier,large:Boolean=false) {
    Column(modifier) {
        Text(track.title,fontSize=if (large) 24.sp else 15.sp,fontWeight=FontWeight.Bold,
            maxLines=if (large) 2 else 1,overflow=TextOverflow.Ellipsis)
        Text(track.artist,fontSize=if (large) 16.sp else 12.sp,color=muted,maxLines=1,overflow=TextOverflow.Ellipsis)
    }
}

@Composable private fun Modifier.swipes(onSwipe:(String)->Unit):Modifier {
    val latest by rememberUpdatedState(onSwipe)
    return pointerInput(Unit) {
        var distance = Offset.Zero
        detectDragGestures(onDragStart={distance=Offset.Zero},onDragEnd={
            val (x,y) = distance
            if (maxOf(abs(x),abs(y))>52.dp.toPx()) latest(
                if (abs(x)>abs(y)) { if (x<0) "next" else "prev" }
                else if (y>0) "down" else "up"
            )
        }) { change,delta -> change.consume(); distance+=delta }
    }
}

@Composable internal fun PlayerSurface(p:PlayerModel,clock:StateFlow<ClockState>,lyrics:LyricsModel,send:Dispatch) {
    var expanded by remember { mutableStateOf(false) }
    var panel by remember { mutableStateOf(Panel.Player) }
    var bitmap by remember(p.track.art) { mutableStateOf<android.graphics.Bitmap?>(null) }
    var palette by remember(p.track.art) { mutableStateOf<Color?>(null) }
    LaunchedEffect(bitmap) {
        val image = bitmap ?: return@LaunchedEffect
        palette = withContext(Dispatchers.Default) {
            runCatching {
                val colors = Palette.from(image).resizeBitmapArea(12544).generate()
                (colors.vibrantSwatch ?: colors.dominantSwatch)?.let { Color(it.rgb) }
            }.getOrNull()
        }
    }
    val fallback = remember(p.accent) {
        runCatching { Color(android.graphics.Color.parseColor(p.accent)) }.getOrDefault(Color.Gray)
    }
    val tone by animateColorAsState(palette ?: fallback,tween(500),label="artwork")
    val accent = lerp(tone,Color.White,.54f)
    fun open(next:Panel) {
        if (panel==Panel.Lyrics || next==Panel.Lyrics) send("lyrics",(next==Panel.Lyrics).toString())
        panel=next
    }
    fun back() {
        when (panel) {
            Panel.Player -> expanded=false
            Panel.Playlists -> open(Panel.Menu)
            else -> open(Panel.Player)
        }
    }
    MaterialTheme(colorScheme=darkColorScheme(primary=accent,onPrimary=ink,onSurface=Color.White)) {
        CompositionLocalProvider(LocalContentColor provides Color.White) {
            Column(Modifier.fillMaxSize(),verticalArrangement=Arrangement.Bottom) {
                if (p.friend.isNotBlank()) Row(Modifier.fillMaxWidth().height(40.dp).clip(CircleShape)
                    .background(lerp(ink,tone,.36f)).padding(start=16.dp),verticalAlignment=Alignment.CenterVertically) {
                    Text("Listening with "+p.friend,Modifier.weight(1f),fontSize=13.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                    TextButton(onClick={send("leave","")}) { Text("Leave") }
                }
                Box(Modifier.fillMaxWidth().height(64.dp).clip(CircleShape)
                    .background(Brush.horizontalGradient(listOf(lerp(ink,tone,.43f),Color(0xff19191e))))
                    .swipes { when(it) { "up" -> expanded=true; "down" -> Unit; else -> send(it,"") } }
                    .clickable { expanded=true }) {
                    Row(Modifier.fillMaxSize().padding(horizontal=8.dp),verticalAlignment=Alignment.CenterVertically) {
                        Cover(p.track,Modifier.size(48.dp).clip(CircleShape)) { bitmap=it }
                        Names(p.track,Modifier.weight(1f).padding(horizontal=10.dp))
                        Action(Icons.Default.SkipPrevious,"Previous") { send("prev","") }
                        Action(if (p.playing) Icons.Default.Pause else Icons.Default.PlayArrow,
                            if (p.playing) "Pause" else "Play",size=32) { send("toggle","") }
                        Action(Icons.Default.SkipNext,"Next") { send("next","") }
                    }
                    MiniProgress(clock,accent,Modifier.align(Alignment.BottomCenter),send)
                }
            }
            if (expanded) Dialog(onDismissRequest={back()},properties=DialogProperties(
                usePlatformDefaultWidth=false,decorFitsSystemWindows=false,dismissOnClickOutside=false)) {
                Column(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(
                    lerp(ink,tone,.55f),lerp(ink,tone,.17f),ink))).safeDrawingPadding().imePadding()
                    .padding(horizontal=20.dp)) {
                    Row(Modifier.fillMaxWidth().height(60.dp).swipes { if (it=="down") back() },
                        verticalAlignment=Alignment.CenterVertically) {
                        Action(Icons.Default.KeyboardArrowDown,"Back",size=32) { back() }
                        Box(Modifier.weight(1f),contentAlignment=Alignment.Center) {
                            Text(when(panel) {
                                Panel.Player -> if (p.friend.isBlank()) "Now playing" else "With "+p.friend
                                Panel.Queue -> "Now playing"
                                Panel.Lyrics -> "Lyrics"
                                Panel.Menu -> "Track options"
                                Panel.Playlists -> "Add to playlist"
                            },maxLines=1,overflow=TextOverflow.Ellipsis,fontWeight=FontWeight.SemiBold)
                        }
                        Action(Icons.Default.MoreHoriz,"Track options") { open(Panel.Menu) }
                    }
                    if (panel==Panel.Queue) QueueDrawer(p,accent,send) { back() }
                    when(panel) {
                        Panel.Player, Panel.Queue -> {
                            val art: @Composable (Modifier)->Unit = { modifier ->
                                Box(modifier.swipes {
                                    when(it) {
                                        "down" -> back()
                                        "up" -> open(Panel.Queue)
                                        else -> send(it,"")
                                    }
                                },contentAlignment=Alignment.Center) {
                                    Cover(p.track,Modifier.aspectRatio(1f).clip(RoundedCornerShape(24.dp)))
                                }
                            }
                            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                                if (maxWidth>maxHeight && maxWidth>560.dp) Row(Modifier.fillMaxSize()) {
                                    art(Modifier.weight(.85f).fillMaxHeight().padding(end=16.dp))
                                    Controls(p,clock,accent,Modifier.weight(1f),send,::open)
                                } else Column(Modifier.fillMaxSize().widthIn(max=560.dp)) {
                                    art(Modifier.weight(1f).fillMaxWidth().padding(vertical=14.dp))
                                    Controls(p,clock,accent,Modifier.fillMaxWidth(),send,::open)
                                }
                            }
                        }
                        Panel.Lyrics -> LyricsPanel(p,lyrics,clock,send)
                        else -> OptionsPanel(p,panel,send,::open)
                    }
                }
            }
        }
    }
}

@Composable private fun MiniProgress(clock:StateFlow<ClockState>,accent:Color,modifier:Modifier,send:Dispatch) {
    val time by clock.collectAsState()
    val seek by rememberUpdatedState(send)
    Box(modifier.fillMaxWidth().height(9.dp).pointerInput(time.duration) {
        detectTapGestures { point ->
            if (time.duration>0) seek("seek",(time.duration*point.x/size.width).toString())
        }
    },contentAlignment=Alignment.BottomCenter) {
        LinearProgressIndicator(progress={ (time.elapsed/time.duration.coerceAtLeast(1f)).coerceIn(0f,1f) },
            modifier=Modifier.fillMaxWidth().height(2.dp),color=accent,trackColor=Color.White.copy(.12f))
    }
}

internal fun stamp(value:Float):String {
    val seconds=value.toInt().coerceAtLeast(0)
    return (seconds/60).toString()+":"+(seconds%60).toString().padStart(2,'0')
}

@Composable internal fun Scrubber(track:String,clock:StateFlow<ClockState>,send:Dispatch) {
    val time by clock.collectAsState()
    var dragging by remember(track) { mutableStateOf<Float?>(null) }
    val end = time.duration.coerceAtLeast(0f)
    val position = (dragging ?: time.elapsed).coerceIn(0f,end)
    Slider(position,{dragging=it},enabled=end>0,valueRange=0f..end.coerceAtLeast(1f),
        onValueChangeFinished={dragging?.let { send("seek",it.toString()) }; dragging=null})
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
        Text(stamp(position),fontSize=12.sp,color=muted)
        Text(stamp(end),fontSize=12.sp,color=muted)
    }
}

@Composable private fun Controls(p:PlayerModel,clock:StateFlow<ClockState>,accent:Color,modifier:Modifier,send:Dispatch,open:(Panel)->Unit) {
    Column(modifier.verticalScroll(rememberScrollState()).padding(bottom=10.dp)) {
        Row(verticalAlignment=Alignment.CenterVertically) {
            Names(p.track,Modifier.weight(1f),large=true)
            Action(if(p.favorite) Icons.Default.Star else Icons.Default.StarBorder,
                if (p.favorite) "Remove favorite" else "Favorite",if(p.favorite) accent else Color.White,30) { send("favorite","") }
        }
        if (p.error.isNotBlank()) Text(p.error,color=Color(0xffffb4aa),fontSize=13.sp)
        Scrubber(p.track.id,clock,send)
        Row(Modifier.fillMaxWidth().padding(vertical=10.dp),horizontalArrangement=Arrangement.SpaceEvenly,
            verticalAlignment=Alignment.CenterVertically) {
            Action(Icons.Default.Shuffle,"Shuffle",if(p.shuffle) accent else muted) { send("shuffle","") }
            Action(Icons.Default.SkipPrevious,"Previous",size=36) { send("prev","") }
            FilledIconButton(onClick={send("toggle","")},modifier=Modifier.size(68.dp)) {
                Icon(if(p.playing) Icons.Default.Pause else Icons.Default.PlayArrow,
                    if(p.playing) "Pause" else "Play",Modifier.size(40.dp))
            }
            Action(Icons.Default.SkipNext,"Next",size=36) { send("next","") }
            Action(if(p.repeat=="one") Icons.Default.RepeatOne else Icons.Default.Repeat,
                "Repeat "+p.repeat,if(p.repeat!="off") accent else muted) { send("repeat","") }
        }
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
            TextButton(onClick={open(Panel.Lyrics)}) { Icon(Icons.Default.Lyrics,null); Text("  Lyrics") }
            TextButton(onClick={open(Panel.Queue)}) { Icon(Icons.AutoMirrored.Filled.QueueMusic,null); Text("  Queue · "+p.queue.size) }
        }
    }
}
