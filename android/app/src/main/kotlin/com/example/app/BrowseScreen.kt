package com.example.app

import android.util.LruCache
import androidx.compose.ui.semantics.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.pullToRefresh
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.CompositingStrategy as LayerStrategy
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import coil.compose.AsyncImage
import org.json.JSONObject

private typealias Send = (Int,String,Boolean)->Unit
internal fun JSONObject.objects(name:String):List<JSONObject> {
    val array=optJSONArray(name) ?: return emptyList()
    return List(array.length()){ array.getJSONObject(it) }
}
private fun JSONObject.text(key:String)=optString(key,"")
private val videoPattern=Regex("[A-Za-z0-9_-]{11}")
internal fun JSONObject.recording():Recording {
    val video=text("videoId")
    val alternative=if(videoPattern.matches(video)) "https://i.ytimg.com/vi/$video/hqdefault.jpg" else ""
    return Recording(text("id"),text("title"),text("subtitle"),text("art"),alternative)
}
private fun JSONObject.invokeAction(send:Send,field:String="run",value:String="") {
    if(has(field)) send(getInt(field),value,false)
}

@Composable private fun Pill(command:JSONObject,send:Send) {
    val selected=command.optBoolean("selected")
    val icon=when(command.text("icon")) {
        "settings" -> Icons.Default.Settings
        "sync" -> Icons.Default.Group
        "alerts" -> Icons.Default.NotificationsNone
        "refresh" -> Icons.Default.Refresh
        "new" -> Icons.Default.Add
        "edit" -> Icons.Default.Edit
        "fill" -> Icons.Default.NorthWest
        "remove" -> Icons.Default.Close
        else -> null
    }
    if(icon!=null) {
        IconButton({command.invokeAction(send)},Modifier.size(40.dp)) {
            Box(Modifier.size(34.dp).background(MuMu.sheet,CircleShape),contentAlignment=Alignment.Center) {
                Icon(icon,command.text("label"),Modifier.size(18.dp))
                if(command.optBoolean("badge")) Box(Modifier.align(Alignment.TopEnd).padding(3.dp)
                    .size(7.dp).background(MaterialTheme.colorScheme.primary,CircleShape))
            }
        }
        return
    }
    Box(Modifier.clip(CircleShape).background(if(selected) Color(0xff36363b) else MuMu.sheet)
        .clickable(enabled=command.has("run")){command.invokeAction(send)}
        .padding(horizontal=13.dp,vertical=7.dp)) {
        Text(command.text("label"),color=if(selected) Color.White else Color(0xffc6c6ca),
            fontSize=12.sp,lineHeight=16.sp,fontWeight=FontWeight.SemiBold,maxLines=1)
    }
}

@Composable private fun Buttons(items:List<JSONObject>,send:Send,gutter:Dp) {
    if(items.isEmpty()) return
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal=gutter,vertical=4.dp),
        horizontalArrangement=Arrangement.spacedBy(6.dp)) {
        items.forEach { Pill(it,send) }
    }
}

@Composable private fun QueryBox(query:JSONObject,send:Send) {
    val focus=LocalFocusManager.current
    val incoming=query.text("value")
    var value by remember { mutableStateOf(incoming) }
    var editing by remember { mutableStateOf(false) }
    LaunchedEffect(incoming) { if(!editing) value=incoming }
    fun change(next:String) {
        value=next
        send(-1,next,true)
    }
    TextField(value=value,onValueChange=::change,singleLine=true,shape=MuMu.compact,
        modifier=Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=6.dp).onFocusChanged {editing=it.isFocused},
        placeholder={Text(query.text("hint"),maxLines=1,overflow=TextOverflow.Ellipsis)},
        leadingIcon={Icon(Icons.Default.Search,null,Modifier.size(18.dp))},
        trailingIcon={if(value.isNotEmpty()) IconButton(onClick={change("")}){ Icon(Icons.Default.Close,"Clear",Modifier.size(18.dp)) }},
        colors=TextFieldDefaults.colors(focusedContainerColor=MuMu.sheet,unfocusedContainerColor=MuMu.sheet,
            focusedIndicatorColor=Color.Transparent,unfocusedIndicatorColor=Color.Transparent),
        keyboardOptions=KeyboardOptions(imeAction=ImeAction.Search),
        keyboardActions=KeyboardActions(onSearch={query.invokeAction(send,"submit",value);focus.clearFocus()}))
}

@Composable private fun Hero(hero:JSONObject,send:Send,gutter:Dp) {
    val artist=hero.optBoolean("artist")
    val art=hero.text("art")
    val title=hero.text("title")
    val alternate=hero.text("alternate")
    val about=hero.text("description")
    var expanded by remember(title){mutableStateOf(false)}
    if(artist) {
        Box(Modifier.fillMaxWidth().heightIn(min=315.dp).background(MuMu.sheet)) {
            var portrait by remember(art,alternate) { mutableStateOf(art) }
            AsyncImage(portrait,null,Modifier.matchParentSize(),contentScale=ContentScale.Crop,
                onError={if(alternate.startsWith("https://")) portrait=alternate},
                alignment=BiasAlignment(0f,-.4f),colorFilter=ColorFilter.colorMatrix(ColorMatrix().apply {setToSaturation(0f)}))
            Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(Color.Black.copy(.16f),
                Color.Black.copy(.1f),Color.Black.copy(.6f),Color.Black))))
            IconButton({hero.invokeAction(send,"back")},Modifier.padding(14.dp).background(Color.Black.copy(.42f),CircleShape)){
                Icon(Icons.AutoMirrored.Filled.ArrowBack,"Back")
            }
            Column(Modifier.align(Alignment.BottomStart).padding(top=78.dp)) {
                Text(title,Modifier.padding(horizontal=gutter),fontSize=32.sp,lineHeight=36.sp,fontWeight=FontWeight.Bold)
                Text(hero.text("subtitle"),Modifier.padding(horizontal=gutter,vertical=9.dp),color=MuMu.muted,fontSize=14.sp)
                Buttons(hero.objects("buttons"),send,gutter)
            }
        }
    } else Column(Modifier.fillMaxWidth().padding(horizontal=gutter),horizontalAlignment=Alignment.CenterHorizontally) {
        Artwork(art,Modifier.size(168.dp).clip(MuMu.card),alternate=alternate)
        Text(title,Modifier.padding(top=14.dp),style=MuMu.typography.titleLarge)
        Text(hero.text("subtitle"),Modifier.padding(vertical=6.dp),color=MuMu.muted,fontSize=13.sp)
        Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            hero.objects("buttons").forEach { Pill(it,send) }
        }
    }
    if(about.isNotBlank()) {
        Text(if(expanded) "Hide details" else "About "+title,Modifier.fillMaxWidth().clickable {expanded=!expanded}
            .padding(horizontal=gutter,vertical=10.dp),fontSize=14.sp,color=MuMu.muted,maxLines=1,overflow=TextOverflow.Ellipsis)
        if(expanded) Text(about,Modifier.padding(horizontal=gutter),fontSize=14.sp,color=MuMu.muted)
    }
}

@Composable private fun Options(item:JSONObject,page:JSONObject,send:Send,close:()->Unit) {
    val track=item.optJSONObject("track")
    var choose by remember {mutableStateOf(false)}
    MuMuBottomSheet(if(choose) "Add to playlist" else item.text("title"),{if(choose) choose=false else close()}) {
        LazyColumn(Modifier.fillMaxWidth().heightIn(max=440.dp)) {
            fun option(label:String,action:()->Unit) {
                item { Text(label,Modifier.fillMaxWidth().clickable(onClick=action).padding(vertical=15.dp),fontSize=16.sp) }
            }
            if(choose && track!=null) {
                option("Back"){choose=false}
                for(list in page.objects("playlists")) option(list.text("title")){
                    track.invokeAction(send,"add",list.text("id")); close()
                }
            } else {
                for(command in item.objects("commands")) option(command.text("label")){
                    command.invokeAction(send);close()
                }
                if(track!=null) {
                    option(if(track.optBoolean("starred")) "Remove from favorites" else "Add to favorites"){
                        track.invokeAction(send,"favorite");close()
                    }
                    option("Play next"){track.invokeAction(send,"next");close()}
                    option("Add to queue"){track.invokeAction(send,"queue");close()}
                    if(page.objects("playlists").isNotEmpty()) option("Add to playlist"){choose=true}
                }
            }
        }
    }
}

@Composable private fun RowScope.Trailing(entry:JSONObject,open:(JSONObject)->Unit) {
    if(entry.optBoolean("busy")) CircularProgressIndicator(Modifier.size(20.dp))
    else if(entry.has("duration")) Text(entry.text("duration"),fontSize=11.sp)
    if(entry.has("track") || entry.objects("commands").isNotEmpty()) {
        IconButton({open(entry)},Modifier.size(40.dp)) { Icon(Icons.Default.MoreVert,"Options for "+entry.text("title"),Modifier.size(18.dp)) }
    } else Icon(Icons.Default.ChevronRight,null)
}

@Composable private fun savedPosition(token:String,positions:LruCache<String,Pair<Int,Int>>):LazyListState {
    val restore=remember(token){positions.get(token)}
    val state=rememberLazyListState(restore?.first?:0,restore?.second?:0)
    DisposableEffect(state,token) {
        onDispose {positions.put(token,state.firstVisibleItemIndex to state.firstVisibleItemScrollOffset)}
    }
    return state
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun BrowseScreen(snapshot:BrowseState,playback:State<BrowsePlayback>,footer:FooterBounds,owner:String,positions:LruCache<String,Pair<Int,Int>>,send:Send) {
    val page=snapshot.page
    val accent=runCatching {Color(android.graphics.Color.parseColor(page.text("accent")))}.getOrDefault(Color.White)
    val hero=page.optJSONObject("hero")
    val gutter=if(hero?.optBoolean("artist")==true) 20.dp else MuMu.gutter
    val focus=LocalFocusManager.current
    val dispatch:Send={i,value,input->
        if(!input) focus.clearFocus()
        send(i,value,input)
    }
    var menu by remember(snapshot.revision) { mutableStateOf<JSONObject?>(null) }
    val density=LocalDensity.current
    val inset=with(density){footer.inset.toDp()}
    val layer=key(owner) { rememberGraphicsLayer() }
    // Reuse one rasterized feed for both glass panels, rather than replaying
    // the display lists, artwork clips and text for every panel.
    SideEffect { layer.compositingStrategy=LayerStrategy.Offscreen }
    MuMuTheme(accent) {
        Box(Modifier.fillMaxSize()) {
        key(owner) {
        Column(Modifier.fillMaxSize().drawWithContent {
            layer.record { this@drawWithContent.drawContent() }
            drawLayer(layer)
        }.background(Color.Black)) {
            if(page.has("title")) Row(Modifier.fillMaxWidth().padding(horizontal=gutter,vertical=8.dp),
                verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                if(page.has("back")) IconButton({page.invokeAction(dispatch,"back")}) { Icon(Icons.AutoMirrored.Filled.ArrowBack,"Back") }
                Column(Modifier.weight(1f)) {
                    if(page.has("overline")) Text(page.text("overline"),color=MuMu.muted,fontSize=10.sp)
                    Text(page.text("title"),Modifier.semantics { heading() },style=MuMu.typography.titleLarge,maxLines=1,overflow=TextOverflow.Ellipsis)
                }
                page.objects("buttons").forEach {Pill(it,dispatch)}
            }
            page.optJSONObject("query")?.let { QueryBox(it,send) }
            Buttons(page.objects("tabs"),dispatch,gutter)
            val home=page.text("route")=="/"
            val coldHome=home && page.optBoolean("loading") && snapshot.sections.none { it.items.isNotEmpty() }
            if(!home && page.optBoolean("loading")) LinearProgressIndicator(Modifier.fillMaxWidth())
            key(page.text("key")) {
                val token=owner+page.text("key")
                val state=savedPosition(token,positions)
                val pull=rememberPullToRefreshState()
                val refreshing=page.optBoolean("refreshing")
                val refreshModifier=if(page.has("refresh")) Modifier.pullToRefresh(
                    isRefreshing=refreshing,state=pull,onRefresh={page.invokeAction(dispatch,"refresh")}
                ) else Modifier
                Box(Modifier.fillMaxWidth().weight(1f).then(refreshModifier)) {
                CompositionLocalProvider(LocalHomeMotion provides home) {
                LazyColumn(Modifier.fillMaxSize(),state=state,
                    contentPadding=PaddingValues(bottom=inset+20.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    if(coldHome) item(key="home:loading") { HomeLoading(gutter) }
                    page.optJSONObject("identity")?.let { person ->
                        item {
                            Column(Modifier.fillMaxWidth().padding(horizontal=gutter,vertical=8.dp)) {
                                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(14.dp)) {
                                    Avatar(person.text("photo"),Modifier.size(76.dp).semantics { contentDescription="Edit profile photo" }.clickable {person.invokeAction(dispatch,"edit")})
                                    Column(Modifier.weight(1f)) {
                                        Text(person.text("name"),fontSize=18.sp,fontWeight=FontWeight.Bold,maxLines=2,overflow=TextOverflow.Ellipsis)
                                        Text(person.text("handle"),style=MuMu.typography.labelMedium,color=MuMu.muted,maxLines=1,overflow=TextOverflow.Ellipsis)
                                        if(person.text("bio").isNotBlank()) Text(person.text("bio"),fontSize=13.sp,color=MuMu.muted)
                                    }
                                    IconButton({person.invokeAction(dispatch,"edit")},Modifier.size(38.dp).background(MuMu.sheet,CircleShape)) {
                                        Icon(Icons.Default.Edit,"Edit profile",Modifier.size(18.dp))
                                    }
                                }

                            }
                        }
                    }
                    if(hero!=null) item { Hero(hero,dispatch,gutter) }
                    val occurrences=mutableMapOf<String,Int>()
                    for((number,group) in snapshot.sections.withIndex()) {
                        val section=group.data
                        val entries=group.items
                        val title=section.text("title")
                        val type=section.text("type")
                        val base="$token:$type:$title"
                        val index=if(home) (occurrences[base]?:0).also { occurrences[base]=it+1 } else number
                        val rowToken="$base:$index"
                        if(title.isNotEmpty() || section.has("action")) item(key=if(home) "heading:$rowToken" else null) {
                            Row(homeMotion(home).fillMaxWidth().padding(start=gutter,end=gutter,top=if(page.has("identity")) 6.dp else 12.dp),
                                verticalAlignment=Alignment.CenterVertically) {
                                Text(title,Modifier.weight(1f).semantics { heading() },fontSize=if(page.has("identity")) 16.sp else 18.sp,lineHeight=22.sp,fontWeight=FontWeight.Bold)
                                section.optJSONObject("action")?.let {Pill(it,dispatch)}
                            }
                        }
                        if(section.has("note")) item {Text(section.text("note"),Modifier.padding(horizontal=gutter,vertical=6.dp),
                            color=MuMu.muted,fontSize=14.sp)}
                        if(section.has("buttons")) item {Buttons(section.objects("buttons"),dispatch,gutter)}
                        items(section.objects("preferences"),key={"pref:"+it.text("icon")}) { preference ->
                            PreferenceRow(preference,dispatch,gutter,page.has("identity"))
                        }
                        if(entries.isEmpty()) continue
                        when(type) {
                            "people" -> item(key=rowToken) {
                                LazyRow(contentPadding=PaddingValues(horizontal=gutter),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                    items(entries,key={it.text("id")}) { friend ->
                                        Row(Modifier.clip(MuMu.compact).background(MuMu.sheet)
                                            .clickable {friend.invokeAction(dispatch)}.padding(horizontal=10.dp,vertical=8.dp),
                                            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                            Avatar(friend.text("art"),Modifier.size(32.dp))
                                            Text(friend.text("title"),Modifier.widthIn(max=124.dp),fontSize=14.sp,
                                                fontWeight=FontWeight.Medium,maxLines=1,overflow=TextOverflow.Ellipsis)
                                            friend.objects("commands").forEach { Pill(it,dispatch) }
                                        }
                                    }
                                }
                            }
                            "cards" -> item(key=rowToken) {
                                LazyRow(modifier=homeMotion(home),state=savedPosition(rowToken,positions),contentPadding=PaddingValues(horizontal=gutter),horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                                    items(entries) { entry ->
                                        val rec=entry.recording()
                                        val open={entry.invokeAction(dispatch)}
                                        if(entry.optBoolean("artist")) ArtistCard(rec.title,rec.artist,rec.art,open)
                                        else CollectionCard(rec.title,rec.artist,rec.art,open)
                                    }
                                }
                            }
                            "rail" -> item(key=rowToken) {
                                AccentRail(group.tracks,{entries[it].invokeAction(dispatch)},modifier=homeMotion(home),
                                    currentIndex=entries.indexOfFirst {it.text("id")==playback.value.id},
                                    state=savedPosition(rowToken,positions),playing=playback.value.playing,rows=section.optInt("rows",2),gutter=gutter) {i->
                                    Trailing(entries[i]){menu=it}
                                }
                            }
                            "release" -> item {
                                val release=entries.first()
                                Row(Modifier.padding(horizontal=gutter).fillMaxWidth().clip(MuMu.compact)
                                    .background(MuMu.sheet).clickable {release.invokeAction(dispatch)}.padding(12.dp),
                                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                                    Artwork(release.text("art"),Modifier.size(56.dp).clip(MuMu.compact))
                                    Names(release.recording(),Modifier.weight(1f))
                                    Icon(Icons.Default.ChevronRight,null)
                                }
                            }
                            "history" -> items(entries) {entry->
                                Row(Modifier.padding(horizontal=gutter).fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                                    Icon(Icons.Default.History,null,Modifier.size(17.dp),tint=MuMu.muted)
                                    Text(entry.text("title"),Modifier.weight(1f).clickable {entry.invokeAction(dispatch)}.padding(horizontal=10.dp,vertical=12.dp),
                                        fontSize=14.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                                    entry.objects("commands").forEach { command -> Pill(command,dispatch) }
                                }
                            }
                            else -> itemsIndexed(entries,key=if(home) { i,entry -> "entry:$rowToken:$i:"+entry.text("id") } else null) { _,entry ->
                                AccentRow(entry.recording(),{entry.invokeAction(dispatch)},homeMotion(home).padding(horizontal=gutter),
                                    compact=entry.has("track") || type=="list",current=playback.value.id==entry.text("id"),
                                    playing=playback.value.playing) {Trailing(entry){menu=it}}
                            }
                        }
                    }
                }
                }
                if(page.has("refresh")) PullToRefreshDefaults.Indicator(
                    state=pull,isRefreshing=refreshing,modifier=Modifier.align(Alignment.TopCenter),
                    containerColor=MuMu.sheet,color=Color.White)
                }
            }
        }
        }
        if(footer.inset>0) {
            val bottom=with(density){footer.navBottom.toDp().coerceAtLeast(0.dp)}
            // Fade only the bottom edge of the feed. Leave both glass layers untouched.
            Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(bottom+32.dp)
                .background(Brush.verticalGradient(listOf(Color.Transparent,Color.Black.copy(.28f)))))
            GlassPill(layer,bottom,MuMu.navigationHeight)
            if(footer.playerBottom>0) GlassPill(layer,with(density){footer.playerBottom.toDp()},66.dp)
            MuMuNavigationBar(page.text("route"),{dispatch(-1,it,false)},
                Modifier.align(Alignment.BottomCenter).padding(bottom=bottom))
        }
        }
        page.optJSONObject("identity")?.takeIf { it.optBoolean("editing") }?.let { person ->
            ProfileEditor(person) { action,value -> person.invokeAction(dispatch,action,value) }
        }
        menu?.let { Options(it,page,dispatch){menu=null} }
    }
}

// Reuse the recorded feed instead of capturing bitmaps while scrolling.
// Only the two clipped pill-sized layers are blurred.
@Composable private fun BoxScope.GlassPill(layer:GraphicsLayer,bottom:Dp,height:Dp) {
    Box(Modifier.align(Alignment.BottomCenter).padding(bottom=bottom).fillMaxWidth(.92f)
        .height(height).clip(CircleShape).background(Color.Black)) {
        // Cover the sharp list underneath even when the blur sample is empty
        // or translucent at its edges. Only the blurred layer can show through.
        if(android.os.Build.VERSION.SDK_INT>=31) {
            Box(Modifier.matchParentSize().blur(18.dp).drawBehind {
                translate((size.width-layer.size.width)/2f,size.height+bottom.toPx()-layer.size.height) {
                    drawLayer(layer)
                }
            })
        }
        Box(Modifier.matchParentSize().floatingGlass())
    }
}

@Composable private fun PreferenceRow(row:JSONObject,send:Send,gutter:Dp,compact:Boolean) {
    val kind=row.text("icon")
    val title=row.text("title")
    val (icon,tint)=when(kind) {
        "favorites" -> Icons.Default.Star to Color(0xfff0d3a5)
        "playlists" -> Icons.Default.LibraryMusic to Color(0xffa4d7ff)
        "listen" -> Icons.Default.GraphicEq to Color(0xffcdb5ff)
        "logout" -> Icons.Default.Logout to Color(0xffff9b9b)
        "quality" -> Icons.Default.GraphicEq to Color(0xffcdb5ff)
        "cache" -> Icons.Default.CloudDownload to Color(0xffa4d7ff)
        "clear" -> Icons.Default.Storage to Color(0xffa4d7ff)
        "music" -> Icons.Default.MusicNote to Color(0xffffabb4)
        "advanced" -> Icons.Default.Key to Color(0xfff0d3a5)
        "delete" -> Icons.Default.DeleteOutline to Color(0xffff9b9b)
        else -> Icons.Default.SystemUpdate to Color(0xffa3e6c6)
    }
    val choices=row.objects("choices")
    var choosing by remember {mutableStateOf(false)}
    val enabled=choices.isNotEmpty() || row.has("run")
    Row(Modifier.fillMaxWidth().padding(horizontal=gutter).clip(MuMu.compact)
        .background(MuMu.sheet).clickable(enabled=enabled) {
            if(choices.isNotEmpty()) choosing=true else row.invokeAction(send)
        }.padding(horizontal=12.dp,vertical=if(compact) 8.dp else 10.dp),verticalAlignment=Alignment.CenterVertically,
        horizontalArrangement=Arrangement.spacedBy(12.dp)) {
        Box(Modifier.size(if(compact) 32.dp else 38.dp).background(tint.copy(.13f),MuMu.compact),contentAlignment=Alignment.Center) {
            Icon(icon,null,Modifier.size(20.dp),tint=tint)
        }
        Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(2.dp)) {
            Text(title,style=MuMu.typography.titleMedium,color=if(kind=="delete" || kind=="logout") tint else Color.White)
            if(row.has("subtitle")) Text(row.text("subtitle"),style=MuMu.typography.labelMedium,color=MuMu.muted)
            if(row.has("fraction")) {
                Box(Modifier.fillMaxWidth().padding(top=4.dp).height(4.dp).clip(CircleShape).background(Color.White.copy(.12f))) {
                    Box(Modifier.fillMaxHeight().fillMaxWidth(row.optDouble("fraction").toFloat().coerceIn(0f,1f)).background(tint))
                }
            }
        }
        when {
            row.has("checked") -> Switch(checked=row.optBoolean("checked"),onCheckedChange=null,
                colors=SwitchDefaults.colors(checkedTrackColor=tint,checkedThumbColor=MuMu.ink))
            row.has("value") -> Row(Modifier.background(Color.White.copy(.09f),CircleShape)
                .padding(horizontal=12.dp,vertical=7.dp),verticalAlignment=Alignment.CenterVertically) {
                Text(row.text("value"),style=MuMu.typography.labelMedium,color=if(enabled) Color.White else MuMu.muted)
                if(choices.isNotEmpty()) Icon(Icons.Default.ExpandMore,null,Modifier.size(16.dp))
            }
            enabled -> Icon(Icons.Default.ChevronRight,null,Modifier.size(19.dp),tint=MuMu.muted)
        }
    }
    if(choosing) MuMuBottomSheet(title,{choosing=false}) {
        choices.forEach { option ->
            Row(Modifier.fillMaxWidth().clickable {choosing=false;option.invokeAction(send)}.padding(vertical=14.dp),
                verticalAlignment=Alignment.CenterVertically) {
                val name=option.text("label")
                Column(Modifier.weight(1f)) {
                    Text(name,style=MuMu.typography.titleMedium)
                    Text(when(name) {
                        "Low" -> "Use less data"
                        "High" -> "Prefer the highest available quality"
                        else -> "Let the player choose a format"
                    },style=MuMu.typography.labelMedium,color=MuMu.muted)
                }
                if(option.optBoolean("selected")) Icon(Icons.Default.Check,"Selected",tint=tint)
            }
        }
    }
}

@Composable private fun Avatar(url:String,modifier:Modifier) {
    Box(modifier.clip(CircleShape).background(MuMu.sheet),contentAlignment=Alignment.Center) {
        Icon(Icons.Default.Person,null,Modifier.fillMaxSize(.45f),tint=MuMu.muted)
        if(url.startsWith("https://")) AsyncImage(url,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
    }
}
