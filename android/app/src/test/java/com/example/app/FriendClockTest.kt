package com.example.app

import org.junit.Assert.*
import org.junit.Test

class FriendClockTest {
    @Test fun excludesProcessingAndRejectsSpikes() {
        val clock=FriendClock()
        clock.sample(100,200,10140,10160)
        assertEquals(80L,clock.rtt)
        assertEquals(10000L,clock.offset)
        clock.sample(300,1000,10800,10801)
        clock.sample(1100,1120,11100,11200)
        assertEquals(10000L,clock.offset)
        clock.sample(1200,1300,11248,11268)
        assertEquals(10002L,clock.offset)
    }
    @Test fun driftAndDiscontinuities(){
        assertEquals(1f,friendRate(.03,true))
        assertEquals(1.005f,friendRate(.1,true))
        assertEquals(.985f,friendRate(-.6,true))
        assertNull(friendRate(.8,true))
        assertNull(friendRate(.1,false))
    }
}
