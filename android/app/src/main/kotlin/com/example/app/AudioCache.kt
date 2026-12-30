package com.example.app

import android.content.Context
import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.cache.*
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import com.getcapacitor.JSObject
import java.io.File

@UnstableApi
internal object AudioCache {
    @Volatile private var instance: SimpleCache? = null
    // Initialize on the data dispatcher before the service requests a source.
    @Synchronized fun prepare(c: Context, limit: Long): SimpleCache {
        val cache = instance ?: SimpleCache(File(c.cacheDir,"recordings"),Limit,
            StandaloneDatabaseProvider(c.applicationContext)).also { instance=it }
        synchronized(cache) {
            Limit.bytes = limit.coerceAtLeast(1L)
            Limit.trim(cache)
        }
        return cache
    }
    // Media3 invokes all listener callbacks under the cache lock.
    private object Limit : CacheEvictor {
        var bytes = Long.MAX_VALUE
        private val spans = sortedSetOf(compareBy<CacheSpan>({it.lastTouchTimestamp},{it.key},{it.position}))
        fun trim(cache: Cache) {
            while (cache.cacheSpace > bytes && spans.isNotEmpty()) cache.removeSpan(spans.first())
        }
        override fun requiresCacheSpanTouches() = true
        override fun onCacheInitialized() {}
        override fun onStartFile(cache: Cache,key: String,position: Long,length: Long) {}
        override fun onSpanAdded(cache: Cache,span: CacheSpan) { spans.add(span); trim(cache) }
        override fun onSpanRemoved(cache: Cache,span: CacheSpan) { spans.remove(span) }
        override fun onSpanTouched(cache: Cache,old: CacheSpan,new: CacheSpan) {
            spans.remove(old)
            spans.add(new)
        }
    }
    private fun prefix(a: String,id: String,quality: String) = "$a/${Uri.encode(id)}/$quality/"
    private fun complete(cache: Cache,key: String): Boolean {
        val length = ContentMetadata.getContentLength(cache.getContentMetadata(key))
        return length > 0 && cache.isCached(key,0,length)
    }
    fun inspect(c: Context, a: String, data: JSObject): JSObject {
        val cache = prepare(c,data.optLong("limit",Limit.bytes))
        val keys = cache.keys.filter { it.startsWith("$a/") }
        val result = JSObject()
        when (data.optString("op")) {
            "cached" -> {
                val prefix = prefix(a,data.optString("id"),data.optString("quality"))
                result.put("hit",keys.any { it.startsWith(prefix) && complete(cache,it) })
            }
            "clear" -> keys.forEach { cache.removeResource(it) }
            "stats" -> {
                result.put("bytes",keys.sumOf { cache.getCachedSpans(it).sumOf { span -> span.length } })
                result.put("count",keys.filter { complete(cache,it) }.map { it.substringBeforeLast("/") }.distinct().size)
            }
        }
        return result
    }

    fun source(c: Context,item: MediaItem,uri: Uri,info: JSObject): ProgressiveMediaSource {
        val cache = requireNotNull(instance)
        val account = info.optString("account")
        require(LocalData.account == account)
        val prefix = prefix(account,info.getJSONObject("song").getString("id"),info.optString("quality"))
        val factory = CacheDataSource.Factory().setCache(cache)
        val key = if (uri.scheme=="mumu-cache") {
            // No upstream fallback for a cache-only request.
            cache.keys.first { it.startsWith(prefix) && complete(cache,it) }
        } else {
            factory.setUpstreamDataSourceFactory(DefaultDataSource.Factory(c))
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
            prefix + listOf("itag","clen","lmt").joinToString("-") { Uri.encode(uri.getQueryParameter(it).orEmpty()) }
        }
        return ProgressiveMediaSource.Factory(factory)
            .createMediaSource(item.buildUpon().setCustomCacheKey(key).build())
    }
}
