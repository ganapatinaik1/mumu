package com.example.app

import android.graphics.drawable.BitmapDrawable
import androidx.compose.animation.*
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.animation.core.Animatable
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.selection.toggleable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.ui.res.painterResource
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.draw.scale
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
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

private val ink = MuMu.ink
internal val muted = MuMu.muted
internal enum class Panel { Player, Queue, Lyrics, Menu, Playlists }

@Composable internal fun Action(icon:ImageVector,label:String,tint:Color=Color.White,size:Int=25,click:()->Unit) {
    IconButton(onClick=click) { Icon(icon,label,Modifier.size(size.dp),tint=tint) }
}

@Composable internal fun Cover(track:Recording,modifier:Modifier,onBitmap:((android.graphics.Bitmap)->Unit)?=null) =
    Artwork(track.art,modifier,onBitmap,track.alternate)

@Composable internal fun Artwork(url:String,modifier:Modifier,onBitmap:((android.graphics.Bitmap)->Unit)?=null,alternate:String="") {
    var source by remember(url,alternate) {mutableStateOf(url.ifBlank {alternate})}
    var retry by remember(url,alternate) {mutableIntStateOf(0)}
    var failed by remember(url,alternate) {mutableStateOf(false)}
    if(failed) LaunchedEffect(source,retry) {
        if(source!=alternate && alternate.startsWith("https://")) source=alternate
        else if(retry==0 && source.startsWith("https://")) {
            kotlinx.coroutines.delay(1800)
            retry++
        }
        failed=false
    }
    val context = LocalContext.current
    val model = remember(source,onBitmap!=null,context,retry) {
        ImageRequest.Builder(context).data(source.takeIf { it.startsWith("https://") })
            .allowHardware(onBitmap==null).crossfade(false).build()
    }
    Box(modifier.background(Color(0xff292831)),contentAlignment=Alignment.Center) {
        Icon(Icons.Default.MusicNote,null,Modifier.fillMaxSize(.34f),tint=muted)
        key(source,retry) { AsyncImage(model,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop,onError={failed=true},onSuccess={
            (it.result.drawable as? BitmapDrawable)?.bitmap?.let { bitmap -> onBitmap?.invoke(bitmap) }
        }) }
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
    var showingLyrics by remember { mutableStateOf(false) }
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
    fun toggleLyrics() {
        showingLyrics = !showingLyrics
        send("lyrics",showingLyrics.toString())
    }
    fun open(next:Panel) {
        if (next==Panel.Lyrics) {
            toggleLyrics()
            panel=Panel.Player
        } else panel=next
    }
    fun back() {
        when (panel) {
            Panel.Player -> if (showingLyrics) toggleLyrics() else expanded=false
            Panel.Playlists -> open(Panel.Menu)
            else -> open(Panel.Player)
        }
    }
    MuMuTheme(accent) {
        MuMuPlayerBar(p,clock,tone,accent,send,expand={ expanded=true },onBitmap={ bitmap=it })
        val reveal = animateFloatAsState(if(expanded) 1f else 0f,tween(if(expanded) 290 else 200),label="player reveal")
        if (expanded || reveal.value>0f) Dialog(onDismissRequest={back()},properties=DialogProperties(
            usePlatformDefaultWidth=false,decorFitsSystemWindows=false,dismissOnClickOutside=false)) {
            val wash by animateColorAsState(if (p.accent.isNotBlank()) fallback else tone,tween(450),label="color wash")
            Box(Modifier.fillMaxSize().graphicsLayer {
                translationY=(1f-reveal.value)*size.height*.20f
                alpha=reveal.value
            }.background(Color(0xff0a0a0c))) {
                if (android.os.Build.VERSION.SDK_INT>=31 && p.track.art.startsWith("https://")) {
                    Crossfade(p.track.art,Modifier.matchParentSize(),animationSpec=tween(400),label="art backdrop") { url ->
                        AsyncImage(url,null,Modifier.fillMaxSize().scale(1.25f).blur(64.dp),
                            alpha=.7f,contentScale=ContentScale.Crop)
                    }
                }
                Box(Modifier.matchParentSize().background(Brush.verticalGradient(
                    0f to wash.copy(.55f),.28f to wash.copy(.22f),
                    .65f to Color(0xff08080a).copy(.88f),1f to Color(0xff060607).copy(.98f)
                )).background(Color.Black.copy(.1f)))
                Crossfade(if(panel==Panel.Queue) Panel.Player else panel,
                    animationSpec=tween(185),label="player options") { page ->
                    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()
                        .padding(horizontal=if(page==Panel.Player) 0.dp else 20.dp)) {
                        if (page==Panel.Player) {
                            PlayerHeader(p,::back)
                            PlayerBody(p,clock,wash,send,::open,::back,showingLyrics,lyrics)
                            if (panel==Panel.Queue) QueueDrawer(p,wash,send) { back() }
                        } else {
                            Row(Modifier.fillMaxWidth().height(60.dp).swipes { if (it=="down") back() },
                                verticalAlignment=Alignment.CenterVertically) {
                                Glyph(R.drawable.player_chevron_down,"Back",24) { back() }
                                Box(Modifier.weight(1f),contentAlignment=Alignment.Center) {
                                    Text(when(page) {
                                        Panel.Menu -> "Track options"
                                        else -> "Add to playlist"
                                    },fontWeight=FontWeight.SemiBold)
                                }
                                Spacer(Modifier.width(48.dp))
                            }
                            OptionsPanel(p,page,showingLyrics,send,::open)
                        }
                    }
                }
            }
        }
    }
}

@Composable internal fun MuMuPlayerBar(p:PlayerModel,clock:StateFlow<ClockState>,tone:Color,accent:Color,
    send:Dispatch,expand:()->Unit,onBitmap:(android.graphics.Bitmap)->Unit) {
    Column(Modifier.fillMaxSize(),verticalArrangement=Arrangement.Bottom) {
        if (p.friend.isNotBlank()) Row(Modifier.fillMaxWidth().height(40.dp).clip(CircleShape)
            .background(lerp(ink,tone,.36f)).padding(start=16.dp),verticalAlignment=Alignment.CenterVertically) {
            val caption=when(p.syncStatus){
                "Preparing both players" -> "Buffering together…"
                "Starting together" -> "Starting together…"
                "Reconnecting" -> "Reconnecting…"
                "Sync update rejected" -> "Could not sync this track"
                else -> "Listening with "+p.friend
            }
            Text(caption,Modifier.weight(1f),fontSize=13.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
            TextButton(onClick={send("leave","")}) { Text("Leave") }
        }
        if (p.friend.isNotBlank()) Spacer(Modifier.height(6.dp))
        // The page supplies the backdrop blur directly underneath this transparent pill.
        Box(Modifier.fillMaxWidth().height(66.dp).clip(CircleShape)
            .swipes { when(it) { "up" -> expand(); "down" -> Unit; else -> send(it,"") } }
            .clickable { expand() }) {
            Row(Modifier.fillMaxSize().padding(start=13.dp,end=5.dp),verticalAlignment=Alignment.CenterVertically) {
                val corners=RoundedCornerShape(10.dp)
                Cover(p.track,Modifier.size(40.dp).shadow(5.dp,corners,spotColor=tone.copy(.25f)).clip(corners),onBitmap)
                Column(Modifier.weight(1f).padding(start=12.dp,end=6.dp)) {
                    Text(p.track.title,fontSize=13.sp,lineHeight=16.sp,fontWeight=FontWeight.SemiBold,
                        maxLines=1,overflow=TextOverflow.Ellipsis)
                    Text(p.track.artist,fontSize=11.sp,lineHeight=14.sp,color=Color.White.copy(.5f),
                        maxLines=1,overflow=TextOverflow.Ellipsis)
                }
                Glyph(R.drawable.player_skip_back,"Previous",16,Color.White.copy(.7f)) { send("prev","") }
                if (p.loading) {
                    IconButton(onClick={send("toggle","")}) {
                        Box(Modifier.size(26.dp).semantics { contentDescription="Loading track, pause" },
                            contentAlignment=Alignment.Center) {
                            CircularProgressIndicator(Modifier.fillMaxSize(),color=accent,strokeWidth=2.dp)
                            Icon(Icons.Default.Pause,null,Modifier.size(15.dp))
                        }
                    }
                } else Glyph(if(p.playing) R.drawable.player_pause else R.drawable.player_play,
                    if(p.playing) "Pause" else "Play",20) { send("toggle","") }
                Glyph(R.drawable.player_skip_forward,"Next",16,Color.White.copy(.7f)) { send("next","") }
            }
            MiniProgress(clock,Modifier.align(Alignment.BottomCenter),send)
        }
    }
}

@Composable private fun MiniProgress(clock:StateFlow<ClockState>,modifier:Modifier,send:Dispatch) {
    val time by clock.collectAsState()
    val seek by rememberUpdatedState(send)
    Box(modifier.fillMaxWidth().height(9.dp).pointerInput(time.duration) {
        detectTapGestures { point ->
            if (time.duration>0) seek("seek",(time.duration*point.x/size.width).toString())
        }
    },contentAlignment=Alignment.BottomCenter) {
        val fraction=(time.elapsed/time.duration.coerceAtLeast(1f)).coerceIn(0f,1f)
        Box(Modifier.fillMaxWidth().height(2.dp).background(Color.White.copy(.05f))) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(fraction).background(Color.White.copy(.15f)))
        }
    }
}

internal fun stamp(value:Float):String {
    val seconds=value.toInt().coerceAtLeast(0)
    val hours=seconds/3600
    val minutes=(seconds/60%60).toString()
    val prefix=if(hours>0) "$hours:"+minutes.padStart(2,'0') else minutes
    return prefix+":"+(seconds%60).toString().padStart(2,'0')
}

@Composable private fun Glyph(icon:Int,label:String,size:Int,tint:Color=Color.White,box:Int=48,click:()->Unit) {
    val interaction=remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(if(pressed) .9f else 1f,tween(100),label="press")
    Box(Modifier.size(box.dp).clickable(interactionSource=interaction,indication=null,
        role=androidx.compose.ui.semantics.Role.Button,onClick=click),contentAlignment=Alignment.Center) {
        Crossfade(icon,Modifier.size(size.dp).scale(scale),animationSpec=tween(145),label="button") { resource ->
            Icon(painterResource(resource),label,Modifier.fillMaxSize(),tint=tint)
        }
    }
}

@Composable private fun PlayerHeader(p:PlayerModel,back:()->Unit) {
    Column(Modifier.fillMaxWidth().swipes { if(it=="down") back() },horizontalAlignment=Alignment.CenterHorizontally) {
        Spacer(Modifier.height(12.dp))
        Box(Modifier.size(40.dp,4.dp).background(Color.White.copy(.3f),CircleShape))
        Spacer(Modifier.height(4.dp))
        if(p.friend.isNotBlank()) Row(Modifier.background(Color.White.copy(.1f),CircleShape)
            .border(1.dp,Color.White.copy(.1f),CircleShape).padding(horizontal=12.dp,vertical=4.dp),
            horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically) {
            Icon(Icons.Default.People,"With "+p.friend,Modifier.size(16.dp))
            Text("SYNCED",fontSize=10.sp,lineHeight=14.sp,fontWeight=FontWeight.Bold)
            Icon(painterResource(R.drawable.player_crown),null,Modifier.size(12.dp),tint=Color(0xfffacc15))
        }
        Box(Modifier.fillMaxWidth().height(64.dp).padding(horizontal=8.dp),contentAlignment=Alignment.Center) {
            Box(Modifier.align(Alignment.CenterStart)) { Glyph(R.drawable.player_chevron_down,"Collapse",24,click=back) }
            Text("NOW PLAYING",fontWeight=FontWeight.SemiBold,fontSize=11.sp,letterSpacing=1.1.sp,color=Color.White.copy(.6f))
        }
    }
}

@Composable private fun PlayerBody(p:PlayerModel,clock:StateFlow<ClockState>,accent:Color,send:Dispatch,
    open:(Panel)->Unit,back:()->Unit,showingLyrics:Boolean,lyrics:LyricsModel) {
    val growth by animateFloatAsState(if(p.playing) 1f else 0f,spring(.81f,300f),label="cover")
    // Both layers occupy one measured slot. Reversing the transition keeps the controls in place.
    val art: @Composable (Modifier)->Unit = { modifier ->
        Box(modifier,contentAlignment=Alignment.Center) {
            androidx.compose.animation.AnimatedVisibility(
                visible=!showingLyrics,
                enter=fadeIn(tween(240,70))+scaleIn(tween(330),initialScale=.92f),
                exit=fadeOut(tween(170))+scaleOut(tween(250),targetScale=.92f)
            ) {
                Box(Modifier.fillMaxSize().swipes {
                    when(it) {
                        "down" -> back()
                        "up" -> open(Panel.Queue)
                        else -> send(it,"")
                    }
                },contentAlignment=Alignment.Center) {
                    val corners=RoundedCornerShape(16.dp)
                    Crossfade(p.track,Modifier.aspectRatio(1f).graphicsLayer {
                        scaleX=1f+.15f*growth
                        scaleY=scaleX
                        translationY=10.dp.toPx()*growth
                    },animationSpec=tween(260),label="recording") { track ->
                        Cover(track,Modifier.fillMaxSize().shadow(28.dp,corners,
                            ambientColor=accent.copy(.5f),spotColor=accent.copy(.5f)).clip(corners))
                    }
                }
            }
            androidx.compose.animation.AnimatedVisibility(
                visible=showingLyrics,
                enter=fadeIn(tween(235,85))+slideInVertically(tween(320)) { it/12 },
                exit=fadeOut(tween(150))+slideOutVertically(tween(220)) { it/14 }
            ) {
                Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {
                    InlineLyrics(p.track.id,lyrics,clock,send)
                }
            }
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize().padding(horizontal=24.dp),contentAlignment=Alignment.TopCenter) {
        if (maxWidth>maxHeight && maxWidth>540.dp) {
            Row(Modifier.fillMaxSize(),verticalAlignment=Alignment.CenterVertically) {
                art(Modifier.weight(1f).fillMaxHeight().padding(28.dp))
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()),horizontalAlignment=Alignment.CenterHorizontally) {
                    Controls(p,clock,accent,send,open)
                    Footer(p,open,showingLyrics)
                }
            }
        } else {
            val height=maxHeight
            val side=minOf(maxWidth*.85f,(height-378.dp).coerceAtLeast(156.dp))
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min=height),
                horizontalAlignment=Alignment.CenterHorizontally) {
                Spacer(Modifier.height(12.dp))
                art(Modifier.fillMaxWidth().height(side))
                Spacer(Modifier.height(72.dp))
                Controls(p,clock,accent,send,open)
                Spacer(Modifier.weight(1f))
                Footer(p,open,showingLyrics)
            }
        }
    }
}

// Animate only while waiting. The filled track still represents the real playback position.
@Composable private fun LoadingPulse(color:Color,modifier:Modifier) {
    val pulse=rememberInfiniteTransition(label="buffering")
    val strength by pulse.animateFloat(.18f,.84f,
        infiniteRepeatable(tween(740),RepeatMode.Reverse),label="pulse")
    val light=lerp(color,Color.White,.42f)
    Canvas(modifier.semantics { contentDescription="Loading track" }) {
        drawRoundRect(Brush.horizontalGradient(listOf(light.copy(.22f),light,light.copy(.22f))),
            cornerRadius=androidx.compose.ui.geometry.CornerRadius(size.height/2),alpha=strength)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun Scrubber(track:String,clock:StateFlow<ClockState>,send:Dispatch,
    accent:Color=MaterialTheme.colorScheme.primary,loading:Boolean=false) {
    val time by clock.collectAsState()
    var dragging by remember(track) { mutableStateOf<Float?>(null) }
    val end=time.duration.coerceAtLeast(0f)
    val position=(dragging ?: time.elapsed).coerceIn(0f,end)
    val animated = remember(track) { Animatable(position) }
    LaunchedEffect(position,dragging!=null,end) {
        val delta=position-animated.value
        if (dragging==null && delta in .01f..0.65f)
            animated.animateTo(position,tween(275,easing=LinearEasing))
        else animated.snapTo(position)
    }
    val grey=accent.red*.213f+accent.green*.715f+accent.blue*.072f
    val fill=lerp(accent,Color(grey,grey,grey),.2f)
    Slider(position,{dragging=it},Modifier.fillMaxWidth().height(28.dp),enabled=end>0,
        valueRange=0f..end.coerceAtLeast(1f),onValueChangeFinished={
            dragging?.let { send("seek",it.toString()) }; dragging=null
        },thumb={},track={
            BoxWithConstraints(Modifier.fillMaxWidth().height(8.dp).background(Color.White.copy(.1f),CircleShape)) {
                val fraction=((dragging ?: animated.value)/end.coerceAtLeast(1f)).coerceIn(0f,1f)
                Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().background(fill,CircleShape))
                if (loading && dragging==null) LoadingPulse(fill,Modifier.matchParentSize())
                if (dragging!=null) Box(Modifier.align(Alignment.CenterStart)
                    .offset { IntOffset((constraints.maxWidth*fraction).toInt()-7.dp.roundToPx(),0) }
                    .requiredSize(14.dp).background(Color.White,CircleShape))
            }
        })
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
        Text(stamp(position),fontSize=11.sp,lineHeight=16.sp,color=Color.White.copy(.5f))
        Text("-"+stamp(end-position),fontSize=11.sp,lineHeight=16.sp,color=Color.White.copy(.5f))
    }
}

@Composable private fun ModeButton(icon:Int,label:String,enabled:Boolean,accent:Color,click:()->Unit) {
    val tint by animateColorAsState(if(enabled) lerp(accent,Color.White,.6f) else Color.White.copy(.6f),
        tween(180),label="mode tint")
    Box(Modifier.size(48.dp).clip(CircleShape).toggleable(enabled,role=Role.Button) { click() },
        contentAlignment=Alignment.Center) {
        Box(Modifier.size(38.dp).background(if(enabled) tint.copy(.15f) else Color.Transparent,CircleShape),
            contentAlignment=Alignment.Center) {
            Icon(painterResource(icon),label,Modifier.size(20.dp),tint=tint)
        }
    }
}

@Composable private fun Controls(p:PlayerModel,clock:StateFlow<ClockState>,accent:Color,send:Dispatch,open:(Panel)->Unit) {
    Row(Modifier.fillMaxWidth(.95f),verticalAlignment=Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(p.track.title,fontSize=20.sp,lineHeight=28.sp,fontWeight=FontWeight.Bold,maxLines=1,overflow=TextOverflow.Ellipsis)
            Text(p.track.artist,fontSize=14.sp,lineHeight=20.sp,color=Color.White.copy(.55f),maxLines=1,overflow=TextOverflow.Ellipsis)
        }
        Glyph(if(p.favorite) R.drawable.player_star_filled else R.drawable.player_star,
            if(p.favorite) "Remove favorite" else "Favorite",16,if(p.favorite) accent else Color.White.copy(.8f),32) {
            send("favorite","")
        }
        Glyph(R.drawable.player_ellipsis,"Track options",20,Color.White.copy(.7f),36) { open(Panel.Menu) }
    }
    if(p.error.isNotBlank()) Text(p.error,Modifier.fillMaxWidth(.85f).padding(vertical=8.dp)
        .background(Color(0x507f1d1d),RoundedCornerShape(12.dp)).padding(10.dp),color=Color(0xfffca5a5),fontSize=12.sp)
    Spacer(Modifier.height(14.dp))
    Column(Modifier.fillMaxWidth(.93f)) { Scrubber(p.track.id,clock,send,accent,p.loading) }
    Spacer(Modifier.height(24.dp))
    Row(Modifier.widthIn(max=344.dp).fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween,
        verticalAlignment=Alignment.CenterVertically) {
        ModeButton(R.drawable.player_shuffle,"Shuffle",p.shuffle,accent) { send("shuffle","") }
        Glyph(R.drawable.player_skip_back,"Previous",32) { send("prev","") }
        Glyph(if(p.playing || p.loading) R.drawable.player_pause else R.drawable.player_play,
            if(p.playing || p.loading) "Pause" else "Play",44,box=60) { send("toggle","") }
        Glyph(R.drawable.player_skip_forward,"Next",32) { send("next","") }
        ModeButton(if(p.repeat=="one") R.drawable.player_repeat_1 else R.drawable.player_repeat,
            "Repeat "+p.repeat,p.repeat!="off",accent) { send("repeat","") }
    }
    Spacer(Modifier.height(32.dp))
}

@Composable private fun Footer(p:PlayerModel,open:(Panel)->Unit,showingLyrics:Boolean) {
    val highlight by animateColorAsState(if(showingLyrics) Color.White.copy(.18f) else Color.Transparent,
        tween(200),label="lyrics selection")
    Row(Modifier.widthIn(max=320.dp).fillMaxWidth().padding(bottom=28.dp),
        horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically) {
        Row(Modifier.height(44.dp).clip(CircleShape).background(highlight)
            .toggleable(value=showingLyrics,role=Role.Button) { open(Panel.Lyrics) }.padding(horizontal=8.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            Icon(painterResource(R.drawable.player_message_square),null,Modifier.size(20.dp),tint=Color.White.copy(.8f))
            Text("Lyrics",fontSize=14.sp,color=Color.White.copy(.8f))
        }
        Box {
            Glyph(R.drawable.player_list_music,"Queue, "+p.queue.size+" songs",20,Color.White.copy(.6f),40) { open(Panel.Queue) }
            Text(p.queue.size.toString(),Modifier.align(Alignment.TopEnd).background(Color.White.copy(.2f),CircleShape)
                .padding(horizontal=5.dp),fontSize=8.sp,lineHeight=14.sp,fontWeight=FontWeight.Bold)
        }
    }
}
