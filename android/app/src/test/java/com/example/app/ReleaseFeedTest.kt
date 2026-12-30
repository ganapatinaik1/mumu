package com.example.app

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ReleaseFeedTest {
    private fun feed() = JSONObject("""{"tag_name":"v3.10.0","draft":false,"prerelease":false,"assets":[
        {"name":"MuMu-3.10.0.apk.sha256","state":"uploaded"},
        {"name":"MuMu-3.10.0.apk","state":"uploaded","size":1234,
         "browser_download_url":"https://github.com/ganapatinaik1/mumu/releases/download/v3.10.0/MuMu-3.10.0.apk",
         "digest":"sha256:${"a".repeat(64)}"}]}""")

    @Test fun onlyUpgradeToNewerStable() {
        assertEquals("3.10.0",ReleaseFeed.parse(feed(),"3.9.9")?.version)
        assertNull(ReleaseFeed.parse(feed(),"3.10.0"))
        assertNull(ReleaseFeed.parse(feed(),"4.0.0"))
        assertNull(ReleaseFeed.parse(feed().put("draft",true),"3.0.0"))
        assertNull(ReleaseFeed.parse(feed().put("prerelease",true),"3.0.0"))
    }

    @Test fun rejectsUnexpectedAssets() {
        for ((key,value) in mapOf("digest" to "broken","browser_download_url" to "https://example.org/bad.apk",
            "size" to -1, "name" to "other.apk", "state" to "new")) {
            val data = feed()
            data.getJSONArray("assets").getJSONObject(1).put(key,value)
            assertTrue(runCatching { ReleaseFeed.parse(data,"3.0.0") }.isFailure)
        }
    }
}
