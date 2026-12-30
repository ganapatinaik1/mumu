package com.example.app

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*

internal object MuMu {
    val ink = Color(0xff0b0b10)
    val sheet = Color(0xff17171c)
    val muted = Color.White.copy(.66f)
    val gutter = 16.dp
    val gap = 8.dp
    val card = RoundedCornerShape(18.dp)
    val compact = RoundedCornerShape(16.dp)
    val typography = Typography(
        titleLarge=TextStyle(fontWeight=FontWeight.Bold,fontSize=22.sp,lineHeight=28.sp),
        titleMedium=TextStyle(fontWeight=FontWeight.Bold,fontSize=15.sp,lineHeight=21.sp),
        titleSmall=TextStyle(fontWeight=FontWeight.Bold,fontSize=14.sp,lineHeight=19.sp),
        labelMedium=TextStyle(fontWeight=FontWeight.Medium,fontSize=12.sp,lineHeight=16.sp),
        labelSmall=TextStyle(fontWeight=FontWeight.SemiBold,fontSize=8.sp,lineHeight=12.sp,letterSpacing=.4.sp)
    )
}

@Composable internal fun MuMuTheme(accent:Color,content:@Composable ()->Unit) {
    MaterialTheme(colorScheme=darkColorScheme(primary=accent,onPrimary=MuMu.ink,
        background=MuMu.ink,surface=MuMu.sheet,onSurface=Color.White,onSurfaceVariant=MuMu.muted),
        typography=MuMu.typography) {
        CompositionLocalProvider(LocalContentColor provides Color.White,content=content)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun MuMuBottomSheet(title:String,dismiss:()->Unit,modifier:Modifier=Modifier,
    content:@Composable ColumnScope.()->Unit) {
    ModalBottomSheet(onDismissRequest=dismiss,sheetState=rememberModalBottomSheetState(skipPartiallyExpanded=true),
        containerColor=MaterialTheme.colorScheme.surface,contentColor=MaterialTheme.colorScheme.onSurface,
        shape=RoundedCornerShape(topStart=28.dp,topEnd=28.dp)) {
        Column(modifier.fillMaxWidth().padding(horizontal=MuMu.gutter)) {
            Text(title,style=MaterialTheme.typography.titleLarge)
            content()
        }
    }
}

internal enum class Destination(val route:String,val label:String,val icon:Int) {
    Home("/","Home",R.drawable.nav_house), Search("/search","Search",R.drawable.nav_search),
    Library("/library","Library",R.drawable.nav_library), Profile("/profile","You",R.drawable.nav_user)
}

/** The navigation owner supplies the selected route. Detail pages may have no selected tab. */
@Composable internal fun MuMuNavigationBar(route:String,onNavigate:(String)->Unit,modifier:Modifier=Modifier,
    accent:Color=MaterialTheme.colorScheme.primary) {
    val tabs=Destination.entries
    val selected=tabs.indexOfFirst { it.route==route }
    BoxWithConstraints(modifier.fillMaxWidth(.92f).clip(CircleShape)
        // The live backdrop can be entirely black below a short list.
        .background(Color(0x99121216))
        .background(Brush.horizontalGradient(listOf(accent.copy(.13f),Color.Transparent,accent.copy(.07f))))
        .background(Brush.verticalGradient(listOf(Color.White.copy(.095f),Color.White.copy(.025f))))
        .border(1.dp,Brush.verticalGradient(listOf(Color.White.copy(.20f),Color.White.copy(.08f))),CircleShape)
        .padding(horizontal=12.dp,vertical=4.dp)) {
        val width=maxWidth/tabs.size
        if(selected>=0) {
            val left by animateDpAsState(width*selected,tween(220),label="selected tab")
            Box(Modifier.offset(x=left).width(width).height(48.dp).padding(horizontal=8.dp,vertical=2.dp)
                .background(accent.copy(.18f),CircleShape))
        }
        Row(Modifier.fillMaxWidth().selectableGroup()) {
            tabs.forEachIndexed { index,tab ->
                val active=selected==index
                val tint by animateColorAsState(if(active) lerp(accent,Color.White,.62f) else Color(0xffb6b6c0),tween(200),label="tab tint")
                val scale by animateFloatAsState(if(active) 1.08f else 1f,label="selected icon")
                Column(Modifier.weight(1f).heightIn(min=48.dp).clip(CircleShape)
                    .selectable(active,role=Role.Tab) { if (!active) onNavigate(tab.route) }.scale(scale),
                    horizontalAlignment=Alignment.CenterHorizontally,
                    verticalArrangement=Arrangement.spacedBy(2.dp,Alignment.CenterVertically)) {
                    Icon(painterResource(tab.icon),null,Modifier.size(18.dp),tint=tint)
                    Text(tab.label,color=tint,style=MaterialTheme.typography.labelSmall,maxLines=1)
                }
            }
        }
    }
}
