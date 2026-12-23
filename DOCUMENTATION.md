# MuMu — Streaming Fix & Native Extraction (Dec 23, 2026)

Notes from the session that made YouTube Music playback work on the device via
native extraction (was returning 400/403 before).

## Root cause of "not playing"
The app's old Java proxy (`YTStreamProxyPlugin`) built a minimal
`/player` request. YouTube now requires the player-JS cipher + PO token that
only the real engine produces, so every request was rejected (400 for
ANDROID_VR/IOS, 403 for TV) even with a valid logged-in cookie.

## Fix: reuse Metrolist's extraction engine (`innertubex`)
- Metrolist (GPL-3.0) uses `com.github.MetrolistGroup.innertubex:innertubex`
  (also GPL-3.0) plus `quackjs` (GPL-3.0). innertubex does the full job:
  client selection, player cipher, PO token, signature/nsig transforms,
  direct/HLS/SABR transport, format selection.
- JitPack only publishes JVM jars; the Android AARs were built from source
  with Gradle 9.7.1 + JDK 21 + Android SDK 36 (innertubex needs AGP 9.5.3,
  quackjs AGP 9.5.3 to match; both bumped to compileSdk 36 to match the app).

### Build layout (current)
- App Gradle: **Gradle 9.7.1 + AGP 9.5.3 + Kotlin 2.5.0**, compileSdk/targetSdk 37,
  JDK 21 (`/tmp/kilo/jdk-21.0.13.1+2`).
- `android/settings.gradle` has `includeBuild('/tmp/kilo/innertubex')` and
  `includeBuild('/tmp/kilo/quackjs')` with dependency substitution.
- `android/app/build.gradle` depends on
  `com.github.MetrolistGroup.innertubex:innertubex`,
  `com.github.MetrolistGroup.quackjs:quackjs`, ktor client (okhttp),
  kotlinx-coroutines/serialization, kotlin-stdlib.
- Kotlin sources:
  - `android/app/src/main/kotlin/com/example/app/MumuYtExtractor.kt`
    (builds `InnerTube` + `YouTubeCipherService` + `InnerTubeExtractor`, calls
    `extract(videoId, hints, audioQuality)`, returns `audioUrl`/`headers`/`mimeType`)
  - `android/app/src/main/kotlin/com/example/app/YtExtractPlugin.kt`
    (Capacitor plugin `YtExtract` -> `extract({videoId, cookie})`)
- Registered in `MainActivity.java` via `registerPlugin(YtExtractPlugin.class)`.

### Web wiring
- `src/services/ytmusicClient.ts`:
  - `extractStreamUrl(videoId)` calls native `YtExtract` (with cookie only when
    not signed-in), falls back to the old Java proxy.
  - `extractYTVideoId` now also matches `youtube.com/watch?v=` / `youtu.be/`.
- `src/contexts/PlayerContext.tsx` uses `extractStreamUrl`.
- `src/components/YouTubeSignInGate.tsx` + `App.tsx`: startup sign-in prompt.
- `src/pages/Settings.tsx`: "Sign in to YouTube" (+ manual cookie fallback).
- `YTStreamProxyPlugin.java`: fixed non-public activity crash (made
  `YTSignInActivity` public + own file), persisted session in
  SharedPreferences, added visitorData/full headers/signatureTimestamp (kept as
  fallback).

## Known gaps / follow-ups
- `android/` is gitignored entirely (native project untracked). Gradle changes,
  Kotlin sources, and includeBuild paths live on disk only.
- includeBuild paths point to `/tmp/kilo/...` (ephemeral) — need vendoring for
  durable builds.
- Playback is via WebView `<audio>` of the extracted URL. Works; consider native
  ExoPlayer later for background/robustness.
- `extract` has a 45s plugin timeout; extraction ~2-3s.

## Synced lyrics (added)
- Native: `MumuYtExtractor.syncedLyrics(videoId, cookie, artist, title)` fetches
  synced lyrics from **LRCLIB** (open-source, https://lrclib.net) via HttpURLConnection
  + kotlinx serialization; parses LRC into lines. (innertubex synced lyrics are
  iOS-only per its source comment, so LRCLIB is the Android source.)
  Exposed via `YtExtractPlugin.lyrics({videoId, artist, title})`.
- Web: `src/components/player/LyricsSheet.tsx` fetches synced lines and highlights
  the active line from playback `currentTime`; FullScreenPlayer passes
  `currentTime` and `currentSong.audio_url`.
- LRCLIB returns `syncedLyrics` (LRC) or `plainLyrics`.


## Browse feature (Phase 1) + Home Made For You (Phase 2)
- Native `YtBrowse` plugin (`android/app/src/main/kotlin/.../YtBrowsePlugin.kt`):
  search(query, filter) -> typed song/album/artist/playlist lists via innertubex
  `searchPage` + `SearchFilter`; artistPage/albumPage -> artist/album + tracks.
  Registered in MainActivity. Web layer: `src/services/ytBrowse.ts`.
- Search tabs now include Playlists; Artists/Albums/Playlists use native browse
  results (navigate /artist/:id, /album/:id via YtDetailsPage).
- Home "Made For You" quick-pick row (recommended + my playlists).


## YouTube playlist pages + detail polish
- `YtBrowsePlugin.playlistPage` (native) returns playlist meta + songs.
- Web: `/ytplaylist/:id` route (YtDetailsPage kind="playlist"); native playlist
  rows in search navigate there. Detail pages got a blurred cover backdrop +
  sticky blur header.


## Detail pages: shuffle + Your Playlists row
- YtDetailsPage: Play + Shuffle buttons (shuffle queues shuffled tracks via
  streamYTMusicTrack). Home: "Your Playlists" horizontal row.

## Build notes
- Gradle 9.7.1, AGP 9.5.3, Kotlin 2.5.0, compileSdk 37, JDK 21.
- innertubex/quackjs vendored in android/third_party (includeBuild relative paths).
- Tested build: android/app/build/outputs/apk/debug/app-debug.apk


## Latest fixes (Home redesign + bugs)
- Home fully redesigned (single For You feed, removed All/Recently tabs): square
  "Made For You" mix grid, "Your Library" square blocks, horizontal "Recommended"
  square cards, "Recently played" square row. Square block cards per request.
- Song-switch bug fixed: old audio now pauses/reset IMMEDIATELY when the target
  song changes (before the async URL resolve), so it no longer keeps playing.
- Artist resolution: new `resolveYTArtist()` in ytmusicClient falls back through
  artists array / artist / author / subtitle ("A • B" → A) / " - Artist" to avoid
  "Unknown Artist".
- Covers: enhanceCoverUrl upgrades YT thumbnails to maxres/sd/hq; detail pages and
  Home use it.

## Build note
- Needs JDK 21 (innertubex toolchain). Temurin 21 at /tmp/jdk-21.0.13.1+2
  (recreate if /tmp is cleaned). Gradle 9.7.1 / AGP 9.5.3 / Kotlin 2.5 / SDK 37.


## Server status caveat (observed)
- As of test, `https://mumu.undo.it/api/*` was UNREACHABLE from the phone and
  from the dev box (TLS reset / :4000 closed / :80 403). Consequence: sync
  polling logs "Failed to fetch" and server-backed features (sync, server
  playlists/library) fail. YouTube Music (direct Google) and native extraction
  still work. Needs Oracle VM Nginx/cert/PM2 check on the VM side.


## Mix playback fix + shared card design + MediaSession crash fix
- Mix tap: previously called /api/ytmusic/play (server). Now builds Songs locally
  (ytmusic://<id>) so a mix plays even when the API is down; player resolves the
  audio natively. Verified native homeFeed returns "Song mixes".
- Shared design components in src/components/common/cards.tsx (Artwork, GridCard,
  ListItem, CollectionHeader) modeled on Metrolist: square artwork 12dp (circular
  for artists), title + muted subtitle, play overlay, blurred backdrop. Applied to
  Search (albums/artists/playlists as square grids) and artist/album/playlist pages
  (CollectionHeader, ListItem tracks, GridCard grids for albums/related artists).
- Fixed Android 14 ForegroundServiceStartNotAllowedException crash in MediaSession
  (only foreground when app is foreground; guarded with try/catch + foreground flag).

## Useful commands
- Build app: `cd android && JAVA_HOME=/tmp/kilo/jdk-21.0.13.1+2 ./gradlew :app:assembleDebug`

## Verified / not verified
- PROVEN on phone (RZCY40B7DWX): extraction returns stream (~2-3s), audio playback
  advances (PLAYING, position increases). Installed APK includes lyrics native method.
- LRCLIB verified reachable and returns syncedLyrics (tested via curl).
- NOT verified on-device: tapping the in-fullscreen Lyrics button to open the sheet
  (fullscreen icons have no uiautomator labels). Code path is wired; tap the
  MessageSquare icon (bottom-left of full-screen player) to test.

## Next phase (approved scope)
Fix glitches (covers resolution/size, track-switch), remove search download icon,
then search tabs (Songs/Artists/Albums/Playlists via innertubex SearchFilter) +
Artist/Album pages, then Home redesign (Made-for-You mixes/recommendations,
rows).
- Build app: `cd android && JAVA_HOME=/tmp/kilo/jdk-21.0.13.1+2 ./gradlew :app:assembleDebug`
- Build innertubex (sdk36, AGP 9.5.3): `cd /tmp/kilo/innertubex && gradle-9.7.1 :assemble`
- Build quackjs: `cd /tmp/kilo/quackjs && gradle-9.7.1 :assemble`
- Install: `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`

## On-device test checklist (when phone connected)
1. Install APK. Launch. Sign in to YouTube if prompted (gate).
2. Home: check "Made For You" and "Your Playlists" rows render; tap a card -> plays.
3. Search: type a query; tap Artists/Albums/Playlists tabs -> native results load
   (spinner then rows). Tap an artist -> /artist/:id page (header blur, tracks,
   Play/Shuffle). Tap an album -> /album/:id. Tap a playlist -> /ytplaylist/:id.
4. Player: full-screen -> Lyrics icon (MessageSquare, bottom-left) -> synced lines
   highlight with playback; check it fetches (LRCLIB).
5. Playback: tap a song -> should play (native innertubex extraction). Confirm
   no 400/403 and audio advances.
6. Covers: verify not blurry / loading (maxres upgrade + object-cover).
