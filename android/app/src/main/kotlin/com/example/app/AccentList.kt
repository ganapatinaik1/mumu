package com.example.app

import android.graphics.Bitmap
import android.util.LruCache
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.abs

// Keep the fallback order and 16x16 sampling used by src/utils/cardColor.ts.
private val fallbacks = listOf(0xff6b1839,0xff5d3587,0xffe6dfd8,0xff161618,
    0xffeb5e82,0xffc93b14,0xff2f3133,0xff385156).map { Color(it) }
// Visible rows with the same cover observe the same result, including late image loads.
private class ArtworkPalette(seed:String) {
    val fallback=fallbacks[abs(seed.hashCode()%fallbacks.size)]
    var sampled by mutableStateOf<Color?>(null)
}
private val paletteCache = object : LruCache<String,ArtworkPalette>(256) {
    override fun create(key:String) = ArtworkPalette(key)
}

private fun average(bitmap:Bitmap):Color? {
    if (bitmap.isRecycled) return null
    val sample=Bitmap.createScaledBitmap(bitmap,16,16,true)
    val pixels=IntArray(256)
    sample.getPixels(pixels,0,16,0,0,16,16)
    var r=0; var g=0; var b=0; var n=0
    for (pixel in pixels) {
        if ((pixel ushr 24)<128) continue
        r+=(pixel ushr 16) and 255
        g+=(pixel ushr 8) and 255
        b+=pixel and 255
        n++
    }
    if (n==0) return null
    return Color((r+n/2)/n,(g+n/2)/n,(b+n/2)/n)
}

/** Sample the bitmap already displayed by Coil. Only colors survive list recycling. */
@Composable internal fun AccentCard(id:String,art:String,modifier:Modifier=Modifier,
    compact:Boolean=false,current:Boolean=false,
    content:@Composable (onArtwork:(Bitmap)->Unit)->Unit) {
    val key=art.ifBlank { id }
    val palette=remember(key) { requireNotNull(paletteCache.get(key)) }
    var image by remember(key) { mutableStateOf<Bitmap?>(null) }
    if(image!=null) LaunchedEffect(image,palette) {
        val bitmap=image ?: return@LaunchedEffect
        if (palette.sampled==null) {
            val sampled=withContext(Dispatchers.Default) { average(bitmap) }
            if (palette.sampled==null) palette.sampled=sampled
        }
        image=null
    }
    val target=palette.sampled ?: palette.fallback
    val background=if(LocalHomeMotion.current) key(key) {
        androidx.compose.animation.animateColorAsState(target,androidx.compose.animation.core.tween(220),
            label="Home artwork color").value
    } else target
    val foreground=if(background.luminance()>.18f) Color(0xff09090b) else Color.White
    val shape=if(compact) MuMu.compact else MuMu.card
    Box(modifier.clip(shape).background(background)
        .then(if(current) Modifier.border(2.dp,Color.White.copy(.8f),shape) else Modifier)) {
        CompositionLocalProvider(LocalContentColor provides foreground) {
            content { bitmap ->
                if (art.isNotBlank() && palette.sampled==null) image=bitmap
            }
        }
    }
}

@Composable internal fun AccentRow(song:Recording,onPlay:()->Unit,modifier:Modifier=Modifier,
    compact:Boolean=false,current:Boolean=false,playing:Boolean=false,
    actions:@Composable RowScope.()->Unit={}) {
    AccentCard(song.id,song.art,modifier.fillMaxWidth(),compact,current) { loaded ->
        Row(Modifier.fillMaxWidth().semantics { selected=current }.clickable(onClick=onPlay)
            .padding(horizontal=if(compact) 8.dp else 10.dp,vertical=if(compact) 6.dp else 8.dp),
            verticalAlignment=Alignment.CenterVertically) {
            Box(Modifier.size(if(compact) 44.dp else 56.dp)
                .clip(RoundedCornerShape(if(compact) 10.dp else 12.dp)),contentAlignment=Alignment.Center) {
                Cover(song,Modifier.fillMaxSize(),loaded)
                if(current) Box(Modifier.fillMaxSize().background(Color.Black.copy(.45f)),contentAlignment=Alignment.Center) {
                    Icon(painterResource(if(playing) R.drawable.player_pause else R.drawable.player_play),
                        if(playing) "Pause" else "Play",Modifier.size(20.dp),tint=Color.White)
                }
            }
            Spacer(Modifier.width(if(compact) 10.dp else 14.dp))
            Column(Modifier.weight(1f)) {
                Text(song.title,style=if(compact) MaterialTheme.typography.titleSmall else MaterialTheme.typography.titleMedium,
                    maxLines=1,overflow=TextOverflow.Ellipsis)
                Text(song.artist.ifBlank { "Unknown Artist" },style=MaterialTheme.typography.labelMedium,
                    color=LocalContentColor.current.copy(.8f),maxLines=1,overflow=TextOverflow.Ellipsis)
            }
            actions()
        }
    }
}

@Composable internal fun AccentList(songs:List<Recording>,onPlay:(Int)->Unit,modifier:Modifier=Modifier,
    currentIndex:Int=-1,playing:Boolean=false,compact:Boolean=false,state:LazyListState=rememberLazyListState(),
    rowModifier:@Composable (Int)->Modifier={Modifier},actions:@Composable RowScope.(Int)->Unit={}) {
    LazyColumn(modifier,state=state,verticalArrangement=Arrangement.spacedBy(MuMu.gap),
        contentPadding=PaddingValues(bottom=24.dp)) {
        itemsIndexed(songs,key={i,song->"${song.id}:$i"}) { i,song ->
            AccentRow(song,{onPlay(i)},rowModifier(i),compact,currentIndex==i,playing) { actions(i) }
        }
    }
}

/** Quick Picks fills each column top to bottom so playback follows the visible order. */
@Composable internal fun AccentRail(songs:List<Recording>,onPlay:(Int)->Unit,modifier:Modifier=Modifier,
    currentIndex:Int=-1,playing:Boolean=false,rows:Int=2,compact:Boolean=true,gutter:Dp=MuMu.gutter,state:LazyListState=rememberLazyListState(),
    actions:@Composable RowScope.(Int)->Unit={}) {
    require(rows>0)
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val width=minOf(360.dp,maxWidth*.88f)
        LazyRow(state=state,horizontalArrangement=Arrangement.spacedBy(MuMu.gap),
            contentPadding=PaddingValues(horizontal=gutter,vertical=MuMu.gap),
            flingBehavior=rememberSnapFlingBehavior(state,androidx.compose.foundation.gestures.snapping.SnapPosition.Start)) {
            items((songs.size+rows-1)/rows) { column ->
                Column(Modifier.width(width),verticalArrangement=Arrangement.spacedBy(MuMu.gap)) {
                    for(i in column*rows until minOf(songs.size,(column+1)*rows)) {
                        key(songs[i].id,i) {
                            AccentRow(songs[i],{onPlay(i)},compact=compact,current=currentIndex==i,playing=playing) { actions(i) }
                        }
                    }
                }
            }
        }
    }
}

@Composable internal fun CollectionCard(title:String,subtitle:String,art:String,onOpen:()->Unit,
    modifier:Modifier=Modifier,size:Dp=152.dp) = ArtworkCard(title,subtitle,art,onOpen,modifier,size,false)

@Composable internal fun ArtistCard(name:String,subtitle:String,art:String,onOpen:()->Unit,
    modifier:Modifier=Modifier,size:Dp=132.dp) = ArtworkCard(name,subtitle,art,onOpen,modifier,size,true)

@Composable private fun ArtworkCard(title:String,subtitle:String,art:String,onOpen:()->Unit,
    modifier:Modifier,size:Dp,circular:Boolean) {
    val alignment=if(circular) TextAlign.Center else TextAlign.Start
    Column(modifier.width(size).clickable(onClick=onOpen),
        horizontalAlignment=if(circular) Alignment.CenterHorizontally else Alignment.Start) {
        Artwork(art,Modifier.fillMaxWidth().aspectRatio(1f)
            .clip(if(circular) CircleShape else MuMu.compact))
        Spacer(Modifier.height(6.dp))
        Text(title,textAlign=alignment,maxLines=1,overflow=TextOverflow.Ellipsis,
            style=MaterialTheme.typography.titleSmall,fontSize=13.sp)
        if(subtitle.isNotBlank()) Text(subtitle,textAlign=alignment,color=MuMu.muted,maxLines=1,
            overflow=TextOverflow.Ellipsis,style=MaterialTheme.typography.labelMedium,fontSize=11.sp)
    }
}
