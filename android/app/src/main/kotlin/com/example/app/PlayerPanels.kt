package com.example.app

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.automirrored.filled.QueueMusic
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.compose.ui.zIndex
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlin.math.roundToInt

@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun QueueDrawer(p:PlayerModel,accent:Color,send:Dispatch,dismiss:()->Unit) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded=true)
    ModalBottomSheet(onDismissRequest=dismiss,sheetState=sheet,containerColor=Color(0xff17171c),
        contentColor=Color.White,shape=RoundedCornerShape(topStart=28.dp,topEnd=28.dp)) {
        Column(Modifier.fillMaxHeight(.82f).padding(horizontal=16.dp)) {
            Text("Play queue",fontWeight=FontWeight.Bold,fontSize=22.sp)
            QueuePanel(p,accent,send)
        }
    }
}

@Composable private fun QueueMode(modifier:Modifier,icon:Int,label:String,active:Boolean,accent:Color,action:()->Unit) {
    Box(modifier.height(40.dp).clip(CircleShape)
        .background(if (active) accent.copy(.9f) else Color.White.copy(.08f))
        .clickable(onClick=action),contentAlignment=Alignment.Center) {
        Icon(painterResource(icon),label,Modifier.size(16.dp),tint=if (active) Color.Black else Color.White.copy(.7f))
    }
}

@Composable private fun QueuePanel(p:PlayerModel,accent:Color,send:Dispatch) {
    val list = rememberLazyListState(p.index)
    val action by rememberUpdatedState(send)
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
        Text("${p.index+1} of ${p.queue.size}",Modifier.weight(1f),color=muted)
        TextButton(onClick={send("clear","")},enabled=p.queue.size>1) { Text("Clear others") }
    }
    Row(Modifier.fillMaxWidth().padding(bottom=16.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        QueueMode(Modifier.weight(1f), R.drawable.player_shuffle, "Shuffle", p.shuffle, accent) {
            send("shuffle","")
        }
        QueueMode(Modifier.weight(1f), if (p.repeat=="one") R.drawable.player_repeat_1 else R.drawable.player_repeat,
            "Repeat "+p.repeat, p.repeat!="off", accent) { send("repeat","") }
    }
    LazyColumn(state=list,verticalArrangement=Arrangement.spacedBy(6.dp),contentPadding=PaddingValues(bottom=24.dp)) {
        itemsIndexed(p.queue,key={index,item->"${item.id}:$index"}) { i,item ->
            var offset by remember(p.revision) { mutableFloatStateOf(0f) }
            val current = i==p.index
            Row(Modifier.fillMaxWidth().height(66.dp).zIndex(if(offset!=0f) 1f else 0f)
                .graphicsLayer { translationY=offset }.clip(RoundedCornerShape(18.dp))
                .background(when {
                    offset!=0f -> Color(0xff45454a)
                    current -> accent.copy(.24f)
                    else -> Color.White.copy(.065f)
                }).clickable { send(if(current) "toggle" else "jump",i.toString()) }
                .padding(start=10.dp),verticalAlignment=Alignment.CenterVertically) {
                Cover(item,Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)))
                Names(item,Modifier.weight(1f).padding(horizontal=10.dp))
                if (current) Icon(if(p.playing) Icons.Default.GraphicEq else Icons.Default.Pause,"Current",tint=accent)
                else Action(Icons.Default.Close,"Remove "+item.title,muted,20) { send("remove",i.toString()) }
                Box(Modifier.size(46.dp).pointerInput(p.revision,i) {
                    val step=72.dp.toPx()
                    detectDragGesturesAfterLongPress(onDragCancel={offset=0f},onDragEnd={
                        val to=(i+(offset/step).roundToInt()).coerceIn(p.queue.indices)
                        if (to!=i) action("move","$i,$to")
                        offset=0f
                    }) { change,drag -> change.consume(); offset+=drag.y }
                },contentAlignment=Alignment.Center) { Icon(Icons.Default.DragHandle,"Hold to reorder",tint=muted) }
            }
        }
    }
}

@Composable internal fun LyricsPanel(p:PlayerModel,lyrics:LyricsModel,clock:StateFlow<ClockState>,send:Dispatch) {
    Names(p.track,Modifier.fillMaxWidth().padding(vertical=12.dp))
    val uri = LocalUriHandler.current
    if (lyrics.id!=p.track.id) {
        CircularProgressIndicator()
        return
    }
    if (!lyrics.enabled) {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            Text("When you open Lyrics, MuMu sends the track title and artist to the service you choose. Lyrics may be copyrighted.",color=muted)
            TextButton(onClick={uri.openUri("https://lrclib.net/terms")}) { Text("LRCLIB terms") }
            Button(onClick={send("provider","lrclib")}) { Text("Enable LRCLIB") }
            if (lyrics.custom) TextButton(onClick={send("provider","custom")}) { Text("Use custom service") }
        }
        return
    }
    if (lyrics.lines.isEmpty()) {
        Text(lyrics.status.ifEmpty { "Looking for lyrics…" },color=muted)
        if (lyrics.status.isNotEmpty() && !lyrics.status.startsWith("Looking"))
            TextButton(onClick={send("retry","")}) { Text("Retry") }
        return
    }
    key(p.track.id) {
        val list = rememberLazyListState()
        val dragging by list.interactionSource.collectIsDraggedAsState()
        var following by remember { mutableStateOf(true) }
        val time by clock.collectAsState()
        val active by remember(lyrics) { derivedStateOf {
            lyrics.lines.indexOfLast { it.at!=null && it.at<=time.elapsed }
        } }
        LaunchedEffect(dragging) {
            if (dragging) following=false
            else if (!following) { delay(4000); following=true }
        }
        LaunchedEffect(active,following) {
            if (following && active>=0) list.animateScrollToItem(active)
        }
        Column(Modifier.fillMaxSize()) {
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                val timed=lyrics.lines.first().at!=null
                val padding=if(timed) maxHeight*.36f else 8.dp
                LazyColumn(state=list,contentPadding=PaddingValues(top=padding,bottom=maxHeight*.55f)) {
                    itemsIndexed(lyrics.lines) { i,line ->
                        val tint by animateColorAsState(if (i==active || !timed) Color.White else Color.White.copy(.48f),label="line")
                        Text(line.text,Modifier.fillMaxWidth().clickable(enabled=line.at!=null) {
                            following=true
                            send("seek",line.at.toString())
                        }.padding(vertical=12.dp),color=tint,fontWeight=FontWeight.Bold,
                            fontSize=if(timed) 25.sp else 19.sp,lineHeight=32.sp)
                    }
                }
            }
            Scrubber(p.track.id,clock,send)
        }
    }
}

@Composable internal fun OptionsPanel(p:PlayerModel,panel:Panel,send:Dispatch,open:(Panel)->Unit) {
    var name by remember(p.track.id) { mutableStateOf("") }
    LazyColumn(Modifier.fillMaxWidth(),contentPadding=PaddingValues(bottom=24.dp)) {
        item {
            Row(Modifier.padding(vertical=18.dp),verticalAlignment=Alignment.CenterVertically) {
                Cover(p.track,Modifier.size(64.dp).clip(RoundedCornerShape(16.dp)))
                Names(p.track,Modifier.weight(1f).padding(start=14.dp))
            }
            HorizontalDivider(color=Color.White.copy(.14f))
        }
        if (panel==Panel.Playlists) {
            item {
                OutlinedTextField(name,{name=it.take(100)},Modifier.fillMaxWidth().padding(top=16.dp),
                    label={Text("New playlist")},singleLine=true)
                Button(onClick={send("create",name.trim()); open(Panel.Player)},enabled=name.isNotBlank()) {
                    Text("Create and add")
                }
            }
            items(p.playlists,key={it.first}) { (id,title) ->
                Text(title,Modifier.fillMaxWidth().clickable { send("add",id); open(Panel.Player) }.padding(vertical=18.dp),
                    fontSize=17.sp,fontWeight=FontWeight.SemiBold)
            }
        } else item {
            MenuRow(Icons.Default.Star,if(p.favorite) "Remove from favorites" else "Add to favorites") { send("favorite","") }
            MenuRow(Icons.AutoMirrored.Filled.PlaylistAdd,"Add to playlist") { open(Panel.Playlists) }
            MenuRow(Icons.Default.Lyrics,"Lyrics") { open(Panel.Lyrics) }
            MenuRow(Icons.AutoMirrored.Filled.QueueMusic,"View queue") { open(Panel.Queue) }
            if (p.friend.isNotBlank()) MenuRow(Icons.Default.People,"Leave listening session") { send("leave",""); open(Panel.Player) }
        }
    }
}

@Composable private fun MenuRow(icon:androidx.compose.ui.graphics.vector.ImageVector,title:String,click:()->Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick=click).padding(vertical=18.dp),verticalAlignment=Alignment.CenterVertically) {
        Icon(icon,null)
        Text(title,Modifier.padding(start=18.dp),fontSize=17.sp)
    }
}
