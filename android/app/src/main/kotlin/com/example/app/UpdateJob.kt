package com.example.app

import android.app.*
import android.app.job.*
import android.content.*
import android.os.Build
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.*
import org.json.JSONObject
import java.util.concurrent.TimeUnit

internal object Updates {
    const val OPEN = "com.example.app.SHOW_UPDATE"
    private const val ID = 3073
    private const val CHANNEL = "app_updates"
    fun prefs(context: Context) = context.getSharedPreferences("app_updates", Context.MODE_PRIVATE)
    fun installed(context: Context) = context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()

    fun schedule(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java)
        if (scheduler.getPendingJob(ID) == null) {
            val result = scheduler.schedule(JobInfo.Builder(ID, ComponentName(context, UpdateJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true).setPeriodic(TimeUnit.HOURS.toMillis(6)).build())
            check(result == JobScheduler.RESULT_SUCCESS)
        }
    }

    @Synchronized
    fun check(context: Context, manual: Boolean = false): AppRelease? {
        val prefs = prefs(context)
        val installed = installed(context)
        val age = System.currentTimeMillis() - prefs.getLong("checked", 0)
        val cached = prefs.getString("feed", null)
        val useCache = cached != null && age in 0 until (if (manual) 15000L else 3600000L)
        val data = if (useCache) JSONObject(cached) else try {
            ReleaseFeed.latest()
        } catch (failure: java.io.IOException) {
            // A notification may be opened while offline. Keep its verified release metadata.
            if (cached == null || age !in 0..TimeUnit.DAYS.toMillis(1) ||
                ReleaseFeed.parse(JSONObject(cached), installed) == null) throw failure
            return ReleaseFeed.parse(JSONObject(cached), installed)
        }
        val release = ReleaseFeed.parse(data, installed)
        if (!useCache) prefs.edit().putString("feed",data.toString()).putLong("checked", System.currentTimeMillis()).apply()
        if (release == null) {
            context.getSystemService(NotificationManager::class.java).cancel(ID)
            context.cacheDir.resolve("updates/verified/MuMu-$installed.apk").delete()
            context.cacheDir.resolve("updates/MuMu-$installed.apk").delete()
        } else if (!manual && prefs.getString("notified", null) != release.version) {
            try { notifyUpdate(context, release) } catch (_: SecurityException) { /* Notifications disabled */ }
        }
        return release
    }

    private fun notifyUpdate(context: Context, release: AppRelease) {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT))
            if (manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE) return
        }
        val open = Intent(context, MainActivity::class.java).setAction(OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pending = PendingIntent.getActivity(context, ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle("MuMu ${release.version} is available")
            .setContentText("Tap to update MuMu.").setAutoCancel(true).setContentIntent(pending).build()
        manager.notify(ID, notification)
        prefs(context).edit().putString("notified",release.version).apply()
    }
}

class UpdateJob : JobService() {
    private var task: Job? = null
    override fun onStartJob(params: JobParameters): Boolean {
        task = CoroutineScope(Dispatchers.Main).launch {
            val retry = try {
                withContext(Dispatchers.IO) { Updates.check(applicationContext) }
                false
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { true }
            jobFinished(params, retry)
        }
        return true
    }
    override fun onStopJob(params: JobParameters): Boolean {
        task?.cancel()
        return true
    }
}
