package com.example.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.preferences.core.*
import androidx.datastore.preferences.preferencesDataStore
import androidx.work.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import org.json.JSONArray
import org.json.JSONObject
import java.net.URL
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection

internal val Context.settings by preferencesDataStore("playback")
internal const val ORIGIN = "https://mumu.undo.it"

// Work requests carry only the profile ID. The session secret is bound to that ID.
internal object SessionKey {
    private const val alias = "mumu.history"
    val owner = stringPreferencesKey("owner")
    val secret = stringPreferencesKey("session")
    @Synchronized private fun key(): SecretKey {
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return keys.getKey(alias, null) as? SecretKey ?: KeyGenerator
            .getInstance("AES", "AndroidKeyStore").apply {
                init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build())
            }.generateKey()
    }
    fun seal(account: String, token: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(account.toByteArray())
        return Base64.encodeToString(cipher.iv + cipher.doFinal(token.toByteArray()), Base64.NO_WRAP)
    }
    suspend fun read(context: Context, account: String): String? {
        val prefs = context.settings.data.first()
        if (prefs[owner] != account) return null
        val data = Base64.decode(prefs[secret] ?: return null, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data, 0, 12))
        cipher.updateAAD(account.toByteArray())
        return String(cipher.doFinal(data, 12, data.size - 12))
    }
}

internal fun request(path: String, token: String, body: JSONObject? = null): Pair<Int, JSONObject> {
    val conn = URL(ORIGIN + path).openConnection() as HttpsURLConnection
    try {
        conn.instanceFollowRedirects = false
        conn.connectTimeout = 5000
        conn.readTimeout = 6000
        conn.setRequestProperty("Authorization", "Bearer $token")
        if (body != null) {
            conn.requestMethod = "POST"
            conn.setRequestProperty("Content-Type", "application/json")
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
        }
        val code = conn.responseCode
        return code to if (code in 200..299) conn.inputStream.bufferedReader().use { JSONObject(it.readText()) } else JSONObject()
    } finally { conn.disconnect() }
}

class HistoryUpload(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    companion object {
        fun schedule(context: Context, account: String) {
            val job = OneTimeWorkRequestBuilder<HistoryUpload>()
                .setInputData(workDataOf("account" to account))
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build()
            WorkManager.getInstance(context).enqueueUniqueWork("history:$account", ExistingWorkPolicy.APPEND_OR_REPLACE, job)
        }
    }
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val account = inputData.getString("account") ?: return@withContext Result.failure()
        val dao = LocalData.db(applicationContext).store()
        try {
            dao.prune(account, System.currentTimeMillis() - 30 * DAY)
            repeat(12) {
                ensureActive()
                val batch = dao.batch(account)
                if (batch.isEmpty()) return@withContext Result.success()
                val token = SessionKey.read(applicationContext, account) ?: return@withContext Result.success()
                val events = JSONArray()
                for (e in batch) events.put(JSONObject().put("id",e.id).put("videoId",e.video)
                    .put("artist",e.artist).put("at",e.at))
                val (code, response) = request("/api/catalog/listens/batch", token,
                    JSONObject().put("account",account).put("events",events))
                if (code in 400..499 && code !in listOf(408,429)) return@withContext Result.success()
                check(code in 200..299)
                val ack = response.getJSONArray("acknowledged")
                val ids = (0 until ack.length()).map { ack.getString(it) }.intersect(batch.map { it.id }.toSet())
                check(ids.isNotEmpty())
                dao.ack(account, ids.toList())
            }
            Result.success()
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { if (runAttemptCount < 5) Result.retry() else Result.success() }
    }
}
