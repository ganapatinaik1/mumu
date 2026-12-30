package com.example.app

import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.compose.ui.zIndex
import kotlin.math.roundToInt

@Composable internal fun QueueDrawer(p:PlayerModel,accent:Color,send:Dispatch,dismiss:()->Unit) {
    MuMuBottomSheet("Play queue",dismiss,Modifier.fillMaxHeight(.82f)) {
        QueuePanel(p,accent,send)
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
    var dragging by remember(p.revision) { mutableIntStateOf(-1) }
    var offset by remember(p.revision) { mutableFloatStateOf(0f) }
    AccentList(p.queue,onPlay={ i->send(if(i==p.index) "toggle" else "jump",i.toString()) },
        currentIndex=p.index,playing=p.playing,compact=true,state=list,
        rowModifier={ i->if (dragging==i) Modifier.zIndex(1f).graphicsLayer { translationY=offset } else Modifier }
    ) { i ->
        val tint=LocalContentColor.current.copy(.8f)
        if(i!=p.index) Action(Icons.Default.Close,"Remove "+p.queue[i].title,tint,20) { send("remove",i.toString()) }
        Box(Modifier.size(44.dp).pointerInput(p.revision,i) {
            detectDragGesturesAfterLongPress(
                onDragStart={ dragging=i; offset=0f },
                onDragCancel={ dragging=-1; offset=0f },
                onDragEnd={
                    val row=list.layoutInfo.visibleItemsInfo.firstOrNull { it.index==i }
                    if(row!=null) {
                        val step=row.size+list.layoutInfo.mainAxisItemSpacing
                        val to=(i+(offset/step).roundToInt()).coerceIn(p.queue.indices)
                        if(to!=i) action("move","$i,$to")
                    }
                    dragging=-1
                    offset=0f
                }
            ) { change,drag -> change.consume(); offset+=drag.y }
        },contentAlignment=Alignment.Center) { Icon(Icons.Default.DragHandle,"Hold to reorder",tint=tint) }
    }
}

@Composable internal fun OptionsPanel(p:PlayerModel,panel:Panel,showingLyrics:Boolean,send:Dispatch,open:(Panel)->Unit) {
    var name by remember(p.track.id) { mutableStateOf("") }
    LazyColumn(Modifier.fillMaxWidth(),contentPadding=PaddingValues(bottom=24.dp)) {
        item {
            Row(Modifier.padding(vertical=18.dp),verticalAlignment=Alignment.CenterVertically) {
                Cover(p.track,Modifier.size(64.dp).clip(MuMu.compact))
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
            MenuRow(Icons.Default.Lyrics,if(showingLyrics) "Show artwork" else "Lyrics") { open(Panel.Lyrics) }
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
