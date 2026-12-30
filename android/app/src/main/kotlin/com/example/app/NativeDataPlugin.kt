package com.example.app

import android.content.Context
import androidx.datastore.preferences.core.*
import androidx.room.Room
import androidx.work.WorkManager
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.*
import java.text.SimpleDateFormat
import java.util.*

internal const val DAY = 86400000L
private fun iso(time: Long) = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
}.format(Date(time))

internal object LocalData {
    private var database: ListeningDatabase? = null
    @Synchronized fun db(c: Context) = database ?: Room.databaseBuilder(c.applicationContext,
        ListeningDatabase::class.java, "listening.db").build().also { database = it }
    val io = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))
    val changes = MutableStateFlow<Pair<String,Long>?>(null)
    @Volatile var account: String? = null
    val videoPattern = Regex("[A-Za-z0-9_-]{11}")

    fun record(c: Context, a: String, video: String, song: JSONObject, seconds: Int, first: Boolean) {
        if (account != a || !videoPattern.matches(video) || seconds <= 0) return
        val now = System.currentTimeMillis()
        val date = iso(now)
        val artist = song.optJSONObject("artist")?.optString("name").orEmpty().replace("\u0000","").take(200)
        val db = db(c)
        val dao = db.store()
        db.runInTransaction {
            if (account != a) return@runInTransaction
            val entry = dao.signal(a,video)?.let { JSONObject(it) } ?: JSONObject()
            val days = entry.optJSONObject("days") ?: JSONObject()
            val day = date.take(10)
            val oldest = iso(now - DAY * 90).take(10)
            days.keys().asSequence().toList().filter { it < oldest }.forEach { days.remove(it) }
            days.put(day, days.optInt(day) + seconds)
            entry.put("days",days).put("video_id",video).put("artist",artist).put("song",song)
                .put("last_play",date).put("plays",entry.optInt("plays") + if (first) 1 else 0)
            dao.save(ListeningDatabase.Signal(a,video,entry.toString(),now))
            dao.trim(a)
            if (first) {
                dao.enqueue(ListeningDatabase.Pending(a,UUID.randomUUID().toString(),video,artist,now))
                dao.prune(a,now-30*DAY)
            }
        }
        changes.value = a to now
        if (first) HistoryUpload.schedule(c,a)
    }
}

@androidx.media3.common.util.UnstableApi
@CapacitorPlugin(name="NativeData")
class NativeDataPlugin : Plugin() {
    private var sync: FriendSync? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))
    private val lock = kotlinx.coroutines.sync.Mutex()
    override fun load() {
        scope.launch {
            LocalData.changes.filterNotNull().collect { (a,_) ->
                notifyListeners("historyChanged",JSObject().put("account",a))
            }
        }
    }
    override fun handleOnDestroy() { scope.cancel() }

    @PluginMethod fun run(call: PluginCall) {
        scope.launch {
            lock.lock()
            try { call.resolve(execute(call.data)) }
            catch (e: Exception) { call.reject("Native data operation failed",e) }
            finally { lock.unlock() }
        }
    }

    private suspend fun execute(data: JSObject): JSObject {
        val c = context.applicationContext
        val result = JSObject()
        val op = data.getString("op")
        if (op == "preferences") {
            val key = stringPreferencesKey("audio")
            val value = c.settings.edit {
                if (it[key] == null || data.optBoolean("write")) it[key] = data.getJSONObject("value").toString()
            }
            return result.put("value",JSONObject(value[key]!!))
        }
        if (op == "logout" || op == "connect") {
            sync?.stop()
            sync = null
            LocalData.account = null
            val old = c.settings.data.first()[SessionKey.owner]
            c.settings.edit { it.remove(SessionKey.owner); it.remove(SessionKey.secret) }
            if (old != null) WorkManager.getInstance(c).cancelUniqueWork("history:$old")
            if (op == "logout") return result
        }
        val a = data.getString("account")
        require(!a.isNullOrBlank())
        val db = LocalData.db(c)
        val dao = db.store()
        val resume = stringPreferencesKey("resume:$a")
        if (op == "connect") {
            val encrypted = SessionKey.seal(a,requireNotNull(data.getString("token")))
            val now = System.currentTimeMillis()
            val history = data.getJSONArray("history")
            val pending = data.getJSONArray("pending")
            db.runInTransaction {
                for (i in 0 until minOf(history.length(),150)) {
                    val row = history.optJSONObject(i) ?: continue
                    val video = row.optString("video_id")
                    if (LocalData.videoPattern.matches(video) && dao.signal(a,video)==null)
                        dao.save(ListeningDatabase.Signal(a,video,row.toString(),now-i))
                }
                for (i in maxOf(0,pending.length()-300) until pending.length()) {
                    val e = pending.optJSONObject(i) ?: continue
                    val id = e.optString("id")
                    val video = e.optString("videoId")
                    if (runCatching { UUID.fromString(id).toString()==id }.getOrDefault(false)
                        && LocalData.videoPattern.matches(video) && e.optLong("at") in (now-30*DAY)..(now+DAY))
                        dao.enqueue(ListeningDatabase.Pending(a,id,video,e.optString("artist").replace("\u0000","").take(200),e.getLong("at")))
                }
                dao.trim(a)
                dao.prune(a,now-30*DAY)
            }
            c.settings.edit { it[SessionKey.owner]=a; it[SessionKey.secret]=encrypted }
            LocalData.account = a
            if (dao.batch(a).isNotEmpty()) HistoryUpload.schedule(c,a)
            return result
        }
        require(a == LocalData.account)
        when (op) {
            "startSync" -> {
                val session = data.optString("session")
                require(Regex("[a-zA-Z0-9_-]{1,128}").matches(session))
                val token = requireNotNull(SessionKey.read(c,a))
                sync?.stop()
                sync = FriendSync(scope,a,token,session,data.optString("generation")) {
                    notifyListeners("friendState",it)
                }
            }
            "stopSync","sendSync" -> sync?.takeIf { it.generation==data.optString("generation") }?.let {
                if (op=="stopSync") { it.stop(); sync=null } else it.submit(data.optJSONObject("command"))
            }
            "cached","clear","stats" -> return AudioCache.inspect(c,a,data)
            "history" -> result.put("items",JSONArray(dao.history(a).map { JSONObject(it) }))
            "record" -> LocalData.record(c,a,requireNotNull(data.getString("video")),data.getJSONObject("song"),
                data.getInt("seconds"),data.getBoolean("first"))
            "restore" -> c.settings.data.first()[resume]?.let { result.put("value",JSONObject(it)) }
            "save" -> c.settings.edit {
                val queue = data.optJSONObject("value")
                if (queue==null) it.remove(resume) else it[resume]=queue.toString()
            }
            "page" -> {
                val key = requireNotNull(data.getString("key"))
                val now = System.currentTimeMillis()
                val page = data.optJSONObject("value")
                if (page != null) {
                    val json = page.toString()
                    if (json.toByteArray().size <= 512000) {
                        dao.cache(ListeningDatabase.Page(a,key,json,now))
                        dao.trimPages(a)
                    }
                } else dao.page(a,key)?.let {
                    if (now-it.updated in 0..7*DAY) result.put("value",JSONObject(it.json))
                }
            }
            "purge" -> {
                sync?.stop()
                sync=null
                runCatching { AudioCache.inspect(c,a,JSObject().put("op","clear")) }.onFailure {
                    android.util.Log.w("MuMu","Unable to clear profile audio cache")
                }
                LocalData.account = null
                WorkManager.getInstance(c).cancelUniqueWork("history:$a")
                c.settings.edit { it.remove(resume); it.remove(SessionKey.owner); it.remove(SessionKey.secret) }
                db.runInTransaction { dao.clearSignals(a); dao.clearPending(a); dao.clearPages(a) }
            }
            else -> error("Unknown data operation")
        }
        return result
    }
}
