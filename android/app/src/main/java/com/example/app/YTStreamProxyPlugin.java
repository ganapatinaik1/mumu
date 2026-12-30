package com.example.app;

import android.app.Activity;
import android.content.Intent;
import android.app.Activity;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.HttpsURLConnection;

@CapacitorPlugin(name = "YTStreamProxy")
public class YTStreamProxyPlugin extends Plugin {
    private static final String TAG = "YTStreamProxy";
    private static final String ANDROID_VR_UA =
            "com.google.android.apps.youtube.vr.oculus/1.57.29 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
    private static final String IOS_UA =
            "com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)";

    private ServerSocket serverSocket;
    private int port = -1;
    private final ExecutorService executor = Executors.newCachedThreadPool();

    private static class CachedStream {
        final String url;
        final String userAgent;
        final String mimeType;
        final long expiresAt;

        CachedStream(String url, String userAgent, String mimeType) {
            this.url = url;
            this.userAgent = userAgent;
            this.mimeType = mimeType;
            this.expiresAt = System.currentTimeMillis() + (40 * 60 * 1000L);
        }
    }

    private final Map<String, CachedStream> cache = new ConcurrentHashMap<>();
    private volatile String ytCookie = "";
    private volatile boolean ytSignedIn = false;
    private static YTStreamProxyPlugin instance;
    private static final String PREFS = "yt_stream_prefs";
    private static final String KEY_COOKIE = "yt_cookie";

    private static final int YT_SIGN_IN_REQUEST = 44107;
    private PluginCall pendingSignInCall;

    private static final String YT_SIGN_IN_URL =
            "https://m.youtube.com/feed/you?signin=1&persist_app=1&hl=en";

    @Override
    public void load() {
        instance = this;
        restoreCookie();
        startProxyServer();
    }

    private void restoreCookie() {
        try {
            android.content.SharedPreferences prefs = getContext()
                    .getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_COOKIE, null);
            if (saved != null && !saved.isEmpty()) {
                ytCookie = saved;
                ytSignedIn = true;
                Log.i(TAG, "Restored cached YouTube session (len=" + saved.length()
                        + ", sapisid=" + (saved.contains("SAPISID=") || saved.contains("__Secure-3PAPISID=")) + ")");
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not restore YouTube session: " + e.getMessage());
        }
    }

    private void persistCookie() {
        try {
            android.content.SharedPreferences prefs = getContext()
                    .getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE);
            if (ytCookie != null && !ytCookie.isEmpty()) {
                prefs.edit().putString(KEY_COOKIE, ytCookie).apply();
            } else {
                prefs.edit().remove(KEY_COOKIE).apply();
            }
        } catch (Exception ignored) {
        }
    }

    private synchronized void startProxyServer() {
        if (serverSocket != null && !serverSocket.isClosed()) return;
        try {
            serverSocket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
            port = serverSocket.getLocalPort();
            Log.i(TAG, "Started local YT stream proxy on 127.0.0.1:" + port);
            executor.submit(() -> {
                while (!serverSocket.isClosed()) {
                    try {
                        Socket client = serverSocket.accept();
                        executor.submit(() -> handleClient(client));
                    } catch (Exception e) {
                        if (!serverSocket.isClosed()) {
                            Log.e(TAG, "Accept error", e);
                        }
                    }
                }
            });
        } catch (Exception e) {
            Log.e(TAG, "Failed to start proxy server", e);
        }
    }

    @PluginMethod
    public void getBaseUrl(PluginCall call) {
        if (port <= 0) startProxyServer();
        JSObject ret = new JSObject();
        ret.put("url", "http://127.0.0.1:" + port);
        call.resolve(ret);
    }

    @PluginMethod
    public void setCookie(PluginCall call) {
        String cookie = call.getString("cookie", "");
        this.ytCookie = cookie != null ? cookie.trim() : "";
        this.ytSignedIn = !this.ytCookie.isEmpty();
        persistCookie();
        cache.clear();
        call.resolve();
    }

    @PluginMethod
    public void getSignedIn(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("signedIn", ytSignedIn && !ytCookie.isEmpty());
        call.resolve(ret);
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        this.ytCookie = "";
        this.ytSignedIn = false;
        this.cache.clear();
        persistCookie();
        clearYtCookies();
        call.resolve();
    }

    /**
     * Opens a full-screen WebView for Google sign-in to YouTube, then captures
     * the resulting .youtube.com session cookies into the proxy.
     */
    @PluginMethod
    public void signIn(PluginCall call) {
        this.pendingSignInCall = call;
        Activity activity = bridge.getActivity();
        if (activity == null) {
            this.pendingSignInCall = null;
            call.reject("No activity available");
            return;
        }

        Intent intent = new Intent(activity, YTSignInActivity.class);
        intent.putExtra("signInUrl", YT_SIGN_IN_URL);
        try {
            activity.startActivityForResult(intent, YT_SIGN_IN_REQUEST);
        } catch (Exception e) {
            this.pendingSignInCall = null;
            call.reject("Failed to open sign-in: " + e.getMessage());
        }
    }

    static void handleActivityResultFrom(Activity activity, int requestCode, int resultCode, Intent data) {
        if (instance != null) instance.handleActivityResult(requestCode, resultCode, data);
    }

    private void handleActivityResult(int requestCode, int resultCode, Intent data) {
        PluginCall call = this.pendingSignInCall;
        this.pendingSignInCall = null;
        if (call == null) return;
        if (requestCode != YT_SIGN_IN_REQUEST) return;

        if (resultCode == Activity.RESULT_OK && data != null) {
            String cookies = data.getStringExtra("cookie");
            if (cookies == null || cookies.isEmpty()) {
                call.reject("No session cookies captured");
                return;
            }
            this.ytCookie = cookies;
            this.ytSignedIn = true;
            persistCookie();
            this.cache.clear();
            JSObject ret = new JSObject();
            ret.put("signedIn", true);
            call.resolve(ret);
        } else {
            call.reject("Sign-in cancelled or failed");
        }
    }

    private void handleClient(Socket client) {
        try (Socket s = client) {
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(s.getInputStream(), StandardCharsets.US_ASCII)
            );
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) return;

            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0];
            String path = parts[1];

            String rangeHeader = null;
            String line;
            while ((line = reader.readLine()) != null && !line.isEmpty()) {
                if (line.toLowerCase().startsWith("range:")) {
                    rangeHeader = line.substring(6).trim();
                }
            }

            if (!path.startsWith("/stream/")) {
                sendError(s.getOutputStream(), 404, "Not Found");
                return;
            }

            String videoId = path.substring("/stream/".length()).split("\\?")[0].trim();
            if (!videoId.matches("[a-zA-Z0-9_-]{6,20}")) {
                sendError(s.getOutputStream(), 400, "Invalid videoId");
                return;
            }

            CachedStream stream = resolveStream(videoId);
            if (stream == null) {
                sendError(s.getOutputStream(), 502, "Could not resolve YouTube stream");
                return;
            }

            HttpsURLConnection conn = (HttpsURLConnection) new URL(stream.url).openConnection();
            conn.setRequestMethod(method.equals("HEAD") ? "HEAD" : "GET");
            conn.setRequestProperty("User-Agent", stream.userAgent);
            if (rangeHeader != null) {
                conn.setRequestProperty("Range", rangeHeader);
            }
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);

            int status = conn.getResponseCode();
            Log.i(TAG, "Upstream googlevideo status=" + status + " for " + videoId);
            String contentType = conn.getContentType();
            if (contentType == null || contentType.isEmpty()) {
                contentType = stream.mimeType;
            }
            String contentLength = conn.getHeaderField("Content-Length");
            String contentRange = conn.getHeaderField("Content-Range");

            OutputStream out = s.getOutputStream();
            StringBuilder respHeaders = new StringBuilder();
            respHeaders.append("HTTP/1.1 ").append(status).append(status == 206 ? " Partial Content" : " OK").append("\r\n");
            respHeaders.append("Content-Type: ").append(contentType).append("\r\n");
            respHeaders.append("Accept-Ranges: bytes\r\n");
            respHeaders.append("Access-Control-Allow-Origin: *\r\n");
            if (contentLength != null) {
                respHeaders.append("Content-Length: ").append(contentLength).append("\r\n");
            }
            if (contentRange != null) {
                respHeaders.append("Content-Range: ").append(contentRange).append("\r\n");
            }
            respHeaders.append("Connection: close\r\n\r\n");
            out.write(respHeaders.toString().getBytes(StandardCharsets.US_ASCII));

            if (!method.equals("HEAD")) {
                InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                if (in != null) {
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                    }
                    in.close();
                }
            }
            out.flush();
            conn.disconnect();
        } catch (Exception e) {
            Log.w(TAG, "Proxy client error: " + e.getMessage());
        }
    }

    private CachedStream resolveStream(String videoId) {
        CachedStream cached = cache.get(videoId);
        if (cached != null && cached.expiresAt > System.currentTimeMillis()) {
            return cached;
        }

        CachedStream res = fetchFromInnertube(videoId, "ANDROID_VR", "1.57.29", "28", ANDROID_VR_UA);
        if (res == null) {
            res = fetchFromInnertube(videoId, "IOS", "19.29.1", "5", IOS_UA);
        }
        if (res == null) {
            res = fetchFromInnertube(videoId, "TVHTML5_SIMPLY_EMBEDDED_PLAYER", "2.0", "85",
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
        }
        if (res != null) {
            cache.put(videoId, res);
        }
        return res;
    }

    private CachedStream fetchFromInnertube(String videoId, String clientName, String clientVersion, String clientId, String userAgent) {
        try {
            URL url = new URL("https://www.youtube.com/youtubei/v1/player?prettyPrint=false&alt=json");
            HttpsURLConnection conn = (HttpsURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Accept-Language", "*");
            conn.setRequestProperty("User-Agent", userAgent);
            conn.setRequestProperty("X-Youtube-Client-Version", clientVersion);
            conn.setRequestProperty("X-Youtube-Client-Name", String.valueOf(clientId));
            conn.setRequestProperty("Origin", "https://www.youtube.com");
            // Mirrors youtubei.js: ANDROID clients send this extra header
            if ("ANDROID_VR".equals(clientName) || "ANDROID".equals(clientName)) {
                conn.setRequestProperty("X-GOOG-API-FORMAT-VERSION", "2");
            }
            // Visitor data (used by youtubei.js to fingerprint the session)
            String visitorData = getVisitorData();
            if (visitorData != null && !visitorData.isEmpty()) {
                conn.setRequestProperty("X-Goog-Visitor-Id", visitorData);
            }
            if (ytCookie != null && !ytCookie.isEmpty()) {
                conn.setRequestProperty("Cookie", ytCookie);
                String sapisid = extractCookieValue(ytCookie, "SAPISID");
                if (sapisid == null) sapisid = extractCookieValue(ytCookie, "__Secure-3PAPISID");
                if (sapisid != null) {
                    String auth = buildSapisidHash(sapisid, "https://www.youtube.com");
                    if (auth != null) {
                        conn.setRequestProperty("Authorization", auth);
                        conn.setRequestProperty("X-Goog-AuthUser", "0");
                    }
                }
            }
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(20000);

            JSONObject client = new JSONObject();
            client.put("clientName", clientName);
            client.put("clientVersion", clientVersion);
            client.put("hl", "en");
            client.put("gl", "US");
            if (visitorData != null && !visitorData.isEmpty()) {
                client.put("visitorData", visitorData);
            }
            if ("ANDROID_VR".equals(clientName)) {
                client.put("deviceMake", "Oculus");
                client.put("deviceModel", "Quest 3");
                client.put("osName", "Android");
                client.put("osVersion", "12L");
                client.put("androidSdkVersion", 32);
            } else if ("IOS".equals(clientName)) {
                client.put("deviceMake", "Apple");
                client.put("deviceModel", "iPhone16,2");
                client.put("osName", "iPhone");
                client.put("osVersion", "17.5.1.21F90");
            }

            JSONObject context = new JSONObject();
            context.put("client", client);
            if ("TVHTML5_SIMPLY_EMBEDDED_PLAYER".equals(clientName)) {
                JSONObject thirdParty = new JSONObject();
                thirdParty.put("embedUrl", "https://www.youtube.com");
                context.put("thirdParty", thirdParty);
            }

            JSONObject contentPlaybackContext = new JSONObject();
            contentPlaybackContext.put("vis", 0);
            contentPlaybackContext.put("splay", false);
            contentPlaybackContext.put("lactMilliseconds", "-1");
            // signatureTimestamp helps YouTube validate the request
            contentPlaybackContext.put("signatureTimestamp", currentSignatureTimestamp());

            JSONObject playbackContext = new JSONObject();
            playbackContext.put("contentPlaybackContext", contentPlaybackContext);

            JSONObject body = new JSONObject();
            body.put("context", context);
            body.put("videoId", videoId);
            body.put("playbackContext", playbackContext);
            body.put("contentCheckOk", true);
            body.put("racyCheckOk", true);
            body.put("audioTrackDsp", false);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }

            int status = conn.getResponseCode();
            if (status != 200) {
                Log.w(TAG, clientName + " player returned " + status);
                return null;
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(new BufferedInputStream(conn.getInputStream()), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }

            JSONObject json = new JSONObject(sb.toString());
            JSONObject streamingData = json.optJSONObject("streamingData");
            if (streamingData == null) {
                JSONObject ps = json.optJSONObject("playabilityStatus");
                Log.w(TAG, clientName + " no streamingData: " + (ps != null ? ps.optString("status") + " " + ps.optString("reason") : "unknown"));
                return null;
            }

            JSONArray adaptive = streamingData.optJSONArray("adaptiveFormats");
            if (adaptive == null) adaptive = streamingData.optJSONArray("formats");
            if (adaptive == null) return null;

            String bestUrl = null;
            String bestMime = "audio/mp4";
            int bestBitrate = -1;

            for (int i = 0; i < adaptive.length(); i++) {
                JSONObject fmt = adaptive.optJSONObject(i);
                if (fmt == null) continue;
                String mime = fmt.optString("mimeType", "");
                String streamUrl = fmt.optString("url", "");
                if (!mime.startsWith("audio/") || streamUrl.isEmpty()) continue;

                int bitrate = fmt.optInt("bitrate", 0);
                // Prefer audio/mp4 (AAC) for universal WebView <audio> compatibility
                int score = bitrate + (mime.contains("audio/mp4") ? 1_000_000 : 0);
                if (score > bestBitrate) {
                    bestBitrate = score;
                    bestUrl = streamUrl;
                    bestMime = mime.split(";")[0];
                }
            }

            if (bestUrl == null) return null;
            // If the URL carries a `n` parameter, it needs nsig deciphering; we can't do
            // that in plain Java yet, so prefer formats without it when possible.
            if (bestUrl.contains("n=")) {
                Log.w(TAG, clientName + " selected URL has n= param (needs nsig decipher)");
            }
            return new CachedStream(bestUrl, userAgent, bestMime);
        } catch (Exception e) {
            Log.w(TAG, clientName + " Innertube error: " + e.getMessage());
            return null;
        }
    }

    private String visitorDataCache;
    private long visitorDataStamp;

    private String getVisitorData() {
        long now = System.currentTimeMillis();
        if (visitorDataCache != null && now - visitorDataStamp < 6 * 60 * 60 * 1000L) return visitorDataCache;
        try {
            URL url = new URL("https://www.youtube.com/");
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", ANDROID_VR_UA);
            conn.setRequestProperty("Accept", "*/*");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            int code = conn.getResponseCode();
            if (code == 200) {
                String html = readAll(conn.getInputStream());
                Matcher m = Pattern.compile("VISITOR_DATA\":\"([^\"]+)\"").matcher(html);
                if (m.find()) {
                    visitorDataCache = m.group(1);
                    visitorDataStamp = now;
                    Log.i(TAG, "Fetched visitorData len=" + visitorDataCache.length());
                    return visitorDataCache;
                }
            }
            conn.disconnect();
        } catch (Exception e) {
            Log.w(TAG, "visitorData fetch failed: " + e.getMessage());
        }
        return null;
    }

    private String currentSignatureTimestamp() {
        return "0";
    }

    private static String readAll(InputStream in) throws IOException {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) sb.append(line).append('\n');
        }
        return sb.toString();
    }

    private String extractCookieValue(String cookieHeader, String key) {
        for (String part : cookieHeader.split(";")) {
            String trimmed = part.trim();
            int eq = trimmed.indexOf('=');
            if (eq > 0 && trimmed.substring(0, eq).trim().equals(key)) {
                return trimmed.substring(eq + 1).trim();
            }
        }
        return null;
    }

    private String buildSapisidHash(String sapisid, String origin) {
        try {
            long ts = System.currentTimeMillis() / 1000L;
            String input = ts + " " + sapisid + " " + origin;
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : digest) {
                hex.append(String.format("%02x", b));
            }
            return "SAPISIDHASH " + ts + "_" + hex;
        } catch (Exception e) {
            return null;
        }
    }

    private void sendError(OutputStream out, int code, String msg) {
        try {
            String resp = "HTTP/1.1 " + code + " " + msg + "\r\nContent-Length: " + msg.length() + "\r\nConnection: close\r\n\r\n" + msg;
            out.write(resp.getBytes(StandardCharsets.US_ASCII));
            out.flush();
        } catch (Exception ignored) {
        }
    }

    private static void clearYtCookies() {
        CookieManager cm = CookieManager.getInstance();
        if (cm == null) return;
        cm.setAcceptCookie(true);
        cm.flush();
    }

    static String readYtCookiesForSignIn() {
        CookieManager cm = CookieManager.getInstance();
        if (cm == null) return "";
        StringBuilder out = new StringBuilder();
        String[] hosts = {"https://m.youtube.com", "https://www.youtube.com", "https://music.youtube.com"};
        for (String host : hosts) {
            String cookie = cm.getCookie(host);
            if (cookie == null) continue;
            if (out.length() > 0) out.append("; ");
            out.append(cookie);
        }
        return out.toString();
    }
}
