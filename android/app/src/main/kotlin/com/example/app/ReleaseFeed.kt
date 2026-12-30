package com.example.app

import org.json.JSONObject
import java.io.File
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection

internal data class AppRelease(val version: String, val size: Long, val digest: String) {
    val url get() = "https://github.com/ganapatinaik1/mumu/releases/download/v$version/MuMu-$version.apk"
}

internal object ReleaseFeed {
    private const val LATEST = "https://api.github.com/repos/ganapatinaik1/mumu/releases/latest"
    private val stable = Regex("""[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}""")

    fun newer(candidate: String, installed: String): Boolean {
        if (!stable.matches(candidate) || installed.split('.').size !in 2..3) return false
        val old = installed.split('.').map { it.toIntOrNull() ?: return false }
        candidate.split('.').forEachIndexed { index, value ->
            val difference = value.toInt() - old.getOrElse(index) { 0 }
            if (difference != 0) return difference > 0
        }
        return false
    }

    fun parse(data: JSONObject, installed: String): AppRelease? {
        if (data.getBoolean("draft") || data.getBoolean("prerelease")) return null
        val tag = data.getString("tag_name")
        require(tag.startsWith("v") && stable.matches(tag.drop(1)))
        val version = tag.drop(1)
        if (!newer(version, installed)) return null
        val assets = data.getJSONArray("assets")
        for (i in 0 until assets.length()) {
            val asset = assets.getJSONObject(i)
            if (asset.optString("name") != "MuMu-$version.apk" || asset.optString("state") != "uploaded") continue
            val release = AppRelease(version, asset.getLong("size"), asset.getString("digest"))
            require(release.size in 1L..150_000_000L && release.digest.matches(Regex("sha256:[a-f0-9]{64}")))
            require(asset.getString("browser_download_url") == release.url)
            return release
        }
        error("Missing Android release")
    }

    private fun <T> request(url: String, read: (HttpsURLConnection) -> T): T {
        val connection = URL(url).openConnection() as HttpsURLConnection
        try {
            connection.connectTimeout = 10000
            connection.readTimeout = 20000
            connection.setRequestProperty("User-Agent", "MuMu-Android")
            connection.setRequestProperty("Accept-Encoding", "identity")
            check(connection.responseCode == 200)
            return read(connection)
        } finally {
            connection.disconnect()
        }
    }

    fun latest(): JSONObject = request(LATEST) { connection ->
        connection.inputStream.bufferedReader().use { JSONObject(it.readText()) }
    }

    fun download(release: AppRelease, file: File) {
        val hash = MessageDigest.getInstance("SHA-256")
        var count = 0L
        request(release.url) { connection ->
            connection.inputStream.use { input ->
                file.outputStream().use { output ->
                    val buffer = ByteArray(65536)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        count += n
                        check(count <= release.size)
                        hash.update(buffer, 0, n)
                        output.write(buffer, 0, n)
                    }
                }
            }
        }
        val actual = hash.digest().joinToString("") { "%02x".format(it) }
        check(count == release.size && release.digest == "sha256:$actual")
    }
}
