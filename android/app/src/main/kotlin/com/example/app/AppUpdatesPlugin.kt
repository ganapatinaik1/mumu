package com.example.app

import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.*
import java.io.File

@CapacitorPlugin(name = "AppUpdates")
class AppUpdatesPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var resumed = false
    private var pending: AppRelease? = null
    private var checking = false
    private var manualCheck = false
    private var downloading = false
    private var dialog: AlertDialog? = null

    override fun load() {
        try { Updates.schedule(context) } catch (_: IllegalStateException) { /* Foreground checks remain available. */ }
    }

    override fun handleOnNewIntent(intent: Intent) {
        if (intent.action == Updates.OPEN) {
            manualCheck = true
            if (resumed) checkForUpdate()
        }
    }

    override fun handleOnResume() {
        resumed = true
        if (activity.intent.action == Updates.OPEN) {
            manualCheck = true
            activity.intent.action = null
        }
        val release = pending
        pending = null
        if (release != null) {
            if (canInstall()) download(release) else message("Allow MuMu to install updates, then try again in Settings.")
        } else checkForUpdate()
    }

    override fun handleOnPause() { resumed = false }
    override fun handleOnDestroy() {
        scope.cancel()
        dialog?.dismiss()
    }

    @PluginMethod
    fun checkNow(call: PluginCall) {
        scope.launch {
            manualCheck = true
            checkForUpdate()
            call.resolve()
        }
    }

    private fun message(text: String) = Toast.makeText(context, text, Toast.LENGTH_LONG).show()

    private fun checkForUpdate() {
        if (checking || downloading || dialog?.isShowing == true || !resumed) return
        checking = true
        val manual = manualCheck
        if (manual) message("Checking for updates…")
        scope.launch {
            try {
                val release = withContext(Dispatchers.IO) { Updates.check(context, manual) }
                if (!resumed) return@launch
                if (release == null) {
                    if (manualCheck) message("MuMu is up to date.")
                    return@launch
                }
                val prefs = Updates.prefs(context)
                if (!manualCheck && prefs.getString("shown", null) == release.version) return@launch
                val mb = "%.1f".format(release.size / 1_000_000.0)
                dialog = AlertDialog.Builder(activity, android.R.style.Theme_Material_Dialog_Alert)
                    .setTitle("Update MuMu to ${release.version}?")
                    .setMessage("Download $mb MB from GitHub. Android will ask you to confirm installation.")
                    .setNegativeButton("Later", null)
                    .setPositiveButton("Update") { _, _ -> requestInstall(release) }
                    .show()
                prefs.edit().putString("shown", release.version).apply()
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (manualCheck && resumed) message("Could not check GitHub. Try again later.")
            } finally {
                checking = false
                if (resumed) manualCheck = false
            }
        }
    }

    private fun canInstall() = Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()

    private fun requestInstall(release: AppRelease) {
        if (canInstall()) return download(release)
        try {
            pending = release
            activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:"+context.packageName)))
        } catch (_: Exception) {
            pending = null
            message("Android blocked the installation request.")
        }
    }

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo) =
        (if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures)?.toSet().orEmpty()

    @Suppress("DEPRECATION")
    private fun verifiedFile(release: AppRelease): File {
        val folder = context.cacheDir.resolve("updates").apply { mkdirs() }
        val temp = File.createTempFile("download", ".apk", folder)
        try {
            ReleaseFeed.download(release, temp)
            val pm = context.packageManager
            val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
            val current = pm.getPackageInfo(context.packageName, flags)
            val next = requireNotNull(pm.getPackageArchiveInfo(temp.path, flags))
            check(next.packageName == current.packageName && next.versionName == release.version)
            check(PackageInfoCompat.getLongVersionCode(next) > PackageInfoCompat.getLongVersionCode(current))
            if (signers(current).isEmpty() || signers(next) != signers(current)) throw SecurityException()
            val apk = folder.resolve("MuMu-${release.version}.apk")
            check(temp.renameTo(apk))
            return apk
        } finally {
            temp.delete()
        }
    }

    private fun download(release: AppRelease) {
        if (downloading) return
        downloading = true
        dialog = AlertDialog.Builder(activity, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle("Updating MuMu").setMessage("Downloading and verifying ${release.version}…")
            .setCancelable(false).setNegativeButton("Hide", null).show()
        scope.launch {
            try {
                val apk = withContext(Dispatchers.IO) { verifiedFile(release) }
                if (!resumed) {
                    message("Return to Settings and check for updates to finish installing.")
                    return@launch
                }
                val uri = FileProvider.getUriForFile(context, context.packageName+".fileprovider", apk)
                activity.startActivity(Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri,"application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            } catch (e: CancellationException) { throw e }
            catch (_: SecurityException) { message("Update blocked. Check the signing key and Android installation permissions.") }
            catch (_: Exception) { message("Could not download or verify the update. Retry in Settings.") }
            finally {
                dialog?.dismiss()
                downloading = false
            }
        }
    }
}
