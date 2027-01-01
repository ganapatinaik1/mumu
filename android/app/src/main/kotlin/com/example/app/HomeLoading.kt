package com.example.app

import androidx.compose.animation.core.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp

internal val LocalHomeMotion=staticCompositionLocalOf { false }

internal fun LazyItemScope.homeMotion(home:Boolean):Modifier =
    if(!home) Modifier else Modifier.animateItem(
        fadeInSpec=tween(220,easing=LinearOutSlowInEasing),
        placementSpec=tween(260,easing=FastOutSlowInEasing),
        fadeOutSpec=tween(100)
    )

@Composable internal fun HomeLoading(gutter:androidx.compose.ui.unit.Dp) {
    val pulse=rememberInfiniteTransition(label="Home loading")
    val opacity=pulse.animateFloat(.52f,.95f,
        infiniteRepeatable(tween(850,easing=FastOutSlowInEasing),RepeatMode.Reverse),label="Loading pulse")
    Column(Modifier.fillMaxWidth().padding(horizontal=gutter)
        .semantics { contentDescription="Loading music"; progressBarRangeInfo=ProgressBarRangeInfo.Indeterminate }
        .graphicsLayer { alpha=opacity.value }) {
        repeat(3) { group ->
            Spacer(Modifier.padding(top=20.dp,bottom=16.dp).fillMaxWidth(if(group==0) .36f else .56f)
                .height(18.dp).background(Color(0xff35353a),MuMu.compact))
            repeat(2) {
                Row(Modifier.fillMaxWidth(.96f).height(56.dp).background(MuMu.sheet,MuMu.compact)
                    .padding(horizontal=8.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically) {
                    Spacer(Modifier.size(44.dp).background(Color(0xff313138),RoundedCornerShape(10.dp)))
                    Column(Modifier.padding(start=10.dp),verticalArrangement=Arrangement.spacedBy(7.dp)) {
                        Spacer(Modifier.fillMaxWidth(if(it==0) .66f else .5f).height(12.dp).background(Color(0xff38383d),MuMu.compact))
                        Spacer(Modifier.fillMaxWidth(.34f).height(9.dp).background(Color(0xff29292f),MuMu.compact))
                    }
                }
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}
