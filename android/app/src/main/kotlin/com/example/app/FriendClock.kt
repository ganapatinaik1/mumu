package com.example.app

import kotlin.math.abs

/** Monotonic client times, epoch server times. Exclude server processing from RTT. */
internal class FriendClock {
    private var best=Long.MAX_VALUE
    private var sampled=0L
    var offset=0L
        private set
    var rtt=-1L
        private set
    fun sample(start:Long,end:Long,received:Long,sent:Long) {
        val trip=end-start-(sent-received)
        if(sent<received || trip<0 || sent<=0) return
        val estimate=sent+trip/2-end
        if(rtt<0 || end-sampled>60000) {
            offset=estimate
            best=trip
        } else {
            if(trip>best+150) return
            offset+=(estimate-offset)/if(trip<=best+25) 4 else 12
            best=minOf(best,trip)
        }
        rtt=trip
        sampled=end
    }
}

// Return null for a discontinuity requiring a seek, otherwise the temporary rate.
internal fun friendRate(errorSeconds:Double,running:Boolean):Float? = when {
    abs(errorSeconds)<0.05 -> 1f
    !running || abs(errorSeconds)>0.75 -> null
    else -> (1.0+(errorSeconds/20).coerceIn(-0.015,0.015)).toFloat()
}
