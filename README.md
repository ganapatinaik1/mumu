# MuMu

[Android installation, permissions and security](SECURITY.md)

**Mobile-first music streaming and social listening**

A lightweight, touch-friendly music player with a global streaming engine, an admin-managed catalog, friend sync listening, and Android-native YouTube Music extraction. Runs in the browser and as a Capacitor Android app.

`React 19` · `TypeScript` · `Vite` · `Express` · `PostgreSQL` · `Capacitor`

Overview · The Stack · Features · Architecture · API · Database · Quickstart · Android · Media Ingestion · Security · Status · License

> **Important — Supabase is no longer the backend.**
> MuMu migrated to a self-hosted PostgreSQL + Express API on an Oracle VM (`https://mumu.undo.it`). Supabase was removed from the client and database. The canonical schema is `server/db/schema_v3.sql`; `schema.sql`, `schema_v2.sql`, `music_schema.sql`, and `sync_schema.sql` are historical Supabase-era files.

## Overview

MuMu turns a small self-hosted music library and the open YouTube Music catalog into one player. It is built for phone viewports first: a bottom navigation bar, a persistent player pinned above it, safe-area insets, and full desktop responsiveness.

The app is organized around a few ideas:

- **One global player.** A single HTML5 `Audio` instance keeps playing while you navigate. The next track is pre-buffered in the background, and HTTP Range requests allow instant seeking instead of full downloads.
- **An admin-built catalog.** Batch MP3 uploads are parsed for ID3 tags, artists are resolved automatically, audio is transcoded for streaming, and cover art is stored alongside the track.
- **Social listening.** Friend requests, public profiles, notifications, and one-to-one sync listening let a host and a guest play the same track at the same time.
- **Open discovery beyond the library.** Universal search covers local songs, artists, albums, and people, while YouTube Music search, artist/album/playlist pages, and synced lyrics are available on web and Android.
- **Media ingestion from the edges.** Torrents (`rqbit` + Prowlarr + `ffmpeg`) and SoundCloud (`yt-dlp`) have ingestion pipelines that search, download, and import into the catalog.

The client is a React single-page app; the API is an Express service backed by PostgreSQL. Media files are served directly by Nginx from a shared storage directory, bypassing Express for audio range requests.

## The Stack

| Layer | Technology | Notes |
|---|---|---|
| Client | React 19, TypeScript, Vite 8, Tailwind CSS v4, Framer Motion, TanStack Query, React Router 7, Lucide React | Mobile-first UI, guarded routes, global providers |
| Player | HTML5 `Audio` singleton, preload buffer, `timeupdate` throttling | Playback, queue, full-screen player, lyrics sheet |
| Backend | Node, Express 4, TypeScript, `pg`, `bcryptjs`, `jsonwebtoken`, `multer`, `dotenv`, `cors` | REST API under `/api`, JWT auth, disk uploads |
| Database | PostgreSQL (`pgcrypto`, `pg_trgm`) | Canonical schema: `server/db/schema_v3.sql` |
| Mobile | Capacitor 8, Android SDK 36, Gradle 9.7.1, AGP 9.5.3, Kotlin 2.5.0, JDK 21 | Native YouTube extraction plugins, `mumu://auth` deep link |
| Media | Nginx (HTTP/2, byte ranges), `rqbit`, Prowlarr, `ffmpeg`, `yt-dlp`, `innertubex`/`quackjs` | Static `/storage/` serving and ingestion pipelines |

## Features

### Streaming & the global player

- **Persistent playback** across pages and tabs, with a floating player bar and a full-screen player.
- **Gapless-style transitions:** the next track is preloaded on a hidden `Audio` instance before the current one ends.
- **Seeking without full downloads:** transcoded files live under `/storage/audio-files/compressed/`, and Nginx serves `/storage/` with `Accept-Ranges: bytes` so browsers issue `206 Partial Content` requests.
- **Queue and playback controls:** queue drawer, play/pause, next/previous, shuffle, repeat, progress scrubbing, and per-track action menus.
- **Lyrics:** a synced-lyrics sheet fetched from LRCLIB (LRC parsing) and highlighted against playback time, with plain lyrics as a fallback.
- **Performance:** playback time updates are isolated to the player components via `PlayerTimeContext`, and song/playlist cards use `contentVisibility: 'auto'`.
- **Offline streaming cache:** streamed songs can be cached in the Cache API (default 2 GB, configurable in Settings) for offline playback.
- **Analytics:** authenticated plays increment `play_count` and write a `listening_history` row; recently played drives the Home tab.

### Catalog, admin, and playlists

- **Admin portal** guarded server-side by `requireAdmin` and client-side by `AdminRoute`.
- **Batch MP3 upload:** multiple files in one pass with per-file progress; ID3 tags are read in the browser (`jsmediatags`), missing titles fall back to filenames, and unknown artists are created automatically.
- **Transcoding:** audio is transcoded in the browser before upload, with the original uploaded as a fallback if transcoding fails; the resulting file becomes the track's audio URL.
- **Cover art and metadata:** upload or edit title, artist, album, genre, release year, duration, lyrics, and artwork; delete tracks from the same view.
- **Bulk JSON import:** `POST /api/songs/json` lets admins insert catalog rows programmatically.
- **Playlists:** public, unlisted, or private visibility, system playlists, collaborative playlists, fractional track positions for painless reordering, and add/remove tracks.
- **Favorites:** liked songs are stored in `liked_songs` and exposed through playlist/favorite endpoints.

### Social & sync listening

- **Friends:** send, accept, reject, cancel, and remove friend requests; the friendship state drives the action button on profiles.
- **Public profiles:** `/user/:username` shows a bio, avatar, friend action, and shared/friend context.
- **Notifications:** an inbox for friend and sync requests.
- **Sync listening:** a host invites a friend, the guest accepts, and both clients play the same track with shared play/pause, track changes, and position. State is broadcast over `POST /api/sync/sessions/:id/state` and polled by peers (notifications every 3 s, playback state every 1.5 s), with timestamp-based resync to correct drift.
- **Group jam rooms:** the schema includes `jam_rooms` and `jam_members` for larger shared sessions.

### Discovery & search

- **Universal search:** a debounced (300 ms) query across songs, artists, albums, and users, returned together for the **All** tab plus category tabs.
- **YouTube Music:** search and browse via `youtubei.js` on web and the native `YtBrowse` plugin on Android; artist, album, and playlist detail pages with Play/Shuffle.
- **Home:** `All Songs` / `Recently Played` tabs, cover-color-matched banner cards, a “Made For You” row, and a “Your Playlists” row.
- **Library:** user playlists, public playlists, and favorites, with matching color treatment.
- **YouTube sign-in:** optional sign-in and manual cookie entry in Settings for catalog access; a startup gate prompts when needed.

## Architecture

```
Browser / Android WebView
  ├─ AuthProvider · AccentThemeProvider · SettingsProvider
  ├─ PlayerProvider · SyncProvider
  ├─ React Query + React Router (protected/public/admin guards)
  └─ apiFetch (JWT bearer, media URL resolution)
        │  HTTPS
        ▼
Nginx  (mumu.undo.it)
  ├─ /storage/*  →  /var/www/mumu-storage   (static, HTTP/2, Range/206)
  └─ /api/*      →  127.0.0.1:4000           (Express, PM2: mumu-api)
        │  SQL
        ▼
PostgreSQL  (mumu_db)
```

**Player flow**

1. A track is selected. If its URL is a YouTube link, `extractYTVideoId` extracts the video ID and `extractStreamUrl` resolves a stream URL (native `YtExtract` plugin on Android, `youtubei.js` on web).
2. The main `Audio` element starts with `preload = "auto"` and waits for `canplay`, so playback begins as soon as the first data buffers.
3. The next track is loaded into the hidden preload buffer; when it is ready, the switch is immediate.
4. On play, the client calls `POST /api/songs/:id/play` (optional auth) and records listening history.
5. Time updates flow through a separate context so only the player UI re-renders.

**Server structure**

- `server/src/index.ts` mounts `/api/auth`, `/api/users`, `/api/friends`, `/api/upload`, `/api/songs`, `/api/playlists`, `/api/catalog`, and `/api/sync`, plus `/api/health`.
- `/storage` is served statically by Express with range support (Nginx normally takes over in production).
- Auth middleware validates the JWT and exposes `req.user`; catalog writes additionally require `requireAdmin`.
- Responses map database `role` → `is_admin` and `visibility` → `is_public` for frontend compatibility.

## API

Base URL: `https://mumu.undo.it` (or `VITE_API_URL` at build time). All routes are JSON; uploads use `multipart/form-data` with the field `file`.

- **Health:** `GET /api/health` — status, database connectivity, Google auth configuration, timestamp.
- **Auth:** `GET /api/auth/check-username` · `POST /api/auth/register` · `POST /api/auth/login` · `GET /api/auth/me` · `PATCH /api/auth/me` · `POST /api/auth/password` · `GET /api/auth/google` · `GET /api/auth/google/callback`.
- **Users:** `GET /api/users/by-username/:username` · `POST /api/users/batch` · `GET /api/users/:id`.
- **Friends:** `GET /api/friends` · `GET /api/friends/between/:otherUserId` · `POST /api/friends/request` · `PATCH /api/friends/:id` · `DELETE /api/friends/:id`.
- **Upload:** `POST /api/upload/:bucket` for `audio-files`, `cover-art`, or `artist-images`; returns a `/storage/...` URL.
- **Songs:** `GET /api/songs` · `GET /api/songs/liked/me` · `POST /api/songs/json` (admin) · `GET /api/songs/:id` · `POST /api/songs/:id/play` · `PATCH /api/songs/:id` (admin) · `DELETE /api/songs/:id` (admin).
- **Playlists:** `GET /api/playlists/public` · `GET /api/playlists/me` · `GET /api/playlists/favorites/ids` · `GET /api/playlists/favorites/songs` · `GET /api/playlists/favorites/playlist` · `POST /api/playlists/favorites/ensure` · `POST /api/playlists/favorites/toggle` · `GET /api/playlists/:id` · `POST /api/playlists` · `PATCH /api/playlists/:id` · `DELETE /api/playlists/:id` · `POST /api/playlists/:id/tracks` · `DELETE /api/playlists/:id/tracks/:songId`.
- **Catalog:** `GET /api/catalog/artists` · `POST/PATCH/DELETE /api/catalog/artists/:id` (admin) · `GET /api/catalog/albums` · `POST/PATCH/DELETE /api/catalog/albums/:id` (admin) · `GET /api/catalog/history/me` · `GET /api/catalog/search?q=`.
- **Sync:** `GET/POST /api/sync/sessions` · `PATCH/DELETE /api/sync/sessions/:id` · `POST/GET /api/sync/sessions/:id/state`.

> **Note — route modules vs. mounts.** `server/src/routes/torrents.ts`, `soundcloud.ts`, and `ytmusic.ts` implement search, download, and stream handlers, but `server/src/index.ts` currently mounts only auth, users, friends, upload, songs, playlists, catalog, and sync. The web client reaches YouTube Music through `youtubei.js` or the native plugin; torrent and SoundCloud ingestion becomes available when those routers are mounted.

## Database

The canonical schema is `server/db/schema_v3.sql`. It uses UUID primary keys, `gen_random_uuid()`, triggers to maintain `updated_at`, and GIN `pg_trgm` indexes for name/title search.

| Table | Purpose |
|---|---|
| `users` | Accounts, email, optional password hash, Google ID, provider, username, display name, avatar, bio, `listener`/`admin` role |
| `artists` | Artist profiles, bios, artwork, verification flag |
| `albums` | Albums, singles, and EPs with artist, cover, and release year |
| `songs` | Master catalog: title, artists/album, duration, genre, year, audio URLs, bitrate, size, format, waveform peaks, lyrics, play count |
| `song_artists` | Collaborations and feature credits with a role (primary/featured/producer) |
| `playlists` | User playlists with description, cover, visibility (`public`/`unlisted`/`private`), system and collaborative flags |
| `playlist_tracks` | Playlist membership with fractional `position`, `added_by`, and ordering index |
| `liked_songs` | Favorites per user |
| `listening_history` | Playback events with seconds listened, completion flag, and timestamp |
| `artist_follows` / `album_saves` | Follows and saved albums |
| `friendships` | Friend requests with `pending`/`accepted`/`rejected` status and uniqueness per pair |
| `jam_rooms` / `jam_members` | Group jam rooms and membership |
| `sync_sessions` | One-to-one sync invitations and shared `sync_state` JSON |

Supabase-era files (`schema.sql`, `schema_v2.sql`, `music_schema.sql`, `sync_schema.sql`) reference `auth.users`, `profiles`, and storage buckets. They are kept for history only; deploy with `schema_v3.sql`.

## Quickstart

### Prerequisites

- Node.js 20.19+ / 22.12+ for the web client and server development (Capacitor CLI wants Node 22+).
- PostgreSQL with `pgcrypto` and `pg_trgm`.
- Android SDK 36, JDK 21, and Gradle/Android Studio for Android builds.
- Optional for ingestion: `rqbit`, Prowlarr, `ffmpeg`, and `yt-dlp`.

### 1. Web client

```bash
git clone <repo-url> mumu
cd mumu
npm install
copy .env.example .env        # set VITE_API_URL to your API
npm run dev                   # http://localhost:5173
npm run build                 # tsc -b && vite build
npm run lint                  # oxlint
```

The build is a static bundle; serve `dist/` behind the same origin or configure CORS for your API host.

### 2. API server

```bash
cd server
npm install
cp .env.example .env          # set DATABASE_URL, JWT_SECRET, STORAGE_DIR, PUBLIC_BASE_URL, Google credentials
createdb mumu_db              # or use your preferred setup
psql "$DATABASE_URL" -f db/schema_v3.sql
npm run dev                   # tsx watch src/index.ts
# or: npm run build && npm start
```

Confirm `GET /api/health` returns `status: ok` and `database: connected`. The first registered account (local or Google) is created with `role = 'admin'`. Secrets belong in `server/.env` (or the server’s environment) with restrictive permissions; never commit them.

### 3. Android (Capacitor)

```bash
npm run build
# Capacitor CLI requires Node 22+; with older Node, copy dist/ into
# android/app/src/main/assets/public/ manually.
cd android
JAVA_HOME=<jdk-21> ./gradlew :app:assembleDebug
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The native project includes the `YtExtract` and `YtBrowse` Capacitor plugins, registered in `MainActivity`. `innertubex` and `quackjs` are built from source and included via `includeBuild` from `android/third_party`. The manifest declares the `mumu://auth` deep link used by Google Sign-In.

### 4. Production deployment

- Run the API under PM2 (`mumu-api`) on `127.0.0.1:4000`.
- Serve the built SPA through Nginx over HTTPS with a Let’s Encrypt certificate.
- Proxy `/api/*` to the API and serve `/storage/*` directly from the media directory with `sendfile`, HTTP/2, and `Accept-Ranges: bytes`.
- Store media in `/var/www/mumu-storage` (or `$STORAGE_DIR`) and ensure the API user can read/write it.
- Keep `DATABASE_URL`, `JWT_SECRET`, and Google OAuth credentials out of git.

## Android

The Android app is a Capacitor shell around the same React bundle. Native work is focused on where the WebView cannot go:

- **YouTube extraction:** `MumuYtExtractor.kt` builds an `InnerTube` client, applies player cipher/PO-token/nsig handling, and returns a direct/HLS/SABR stream URL with headers. It is exposed through the `YtExtract` plugin; `YtExtractPlugin` also exposes synced lyrics from LRCLIB.
- **YouTube browse:** `YtBrowsePlugin.kt` returns search results and artist/album/playlist pages for the web `ytBrowse` layer.
- **Sign-in:** Google OAuth returns a token that the app exchanges and persists; the callback deep-links back through `mumu://auth?token=...`.
- **Build toolchain:** Gradle 9.7.1, AGP 9.5.3, Kotlin 2.5.0, compileSdk/targetSdk 37, JDK 21. Native build outputs are ignored; source, manifest, Gradle files, and vendored `includeBuild` projects are tracked under `android/`.

## Media Ingestion

### Torrents

`server/src/routes/torrents.ts` uses `rqbit` (PM2, `127.0.0.1:3030`) and Prowlarr:

- Search queries Prowlarr with a 10-minute cache and hides results over 20 MB.
- Downloads resolve 301 magnet redirects, enforce the 20 MB cap, and queue the torrent in `rqbit`.
- Completed torrents are auto-imported: audio is converted to 128 kbps MP3, or copied directly when the source is at or below 192 kbps.
- Rows are inserted into `public.songs` with `compressed_audio_url` and metadata.

### SoundCloud

`server/src/routes/soundcloud.ts` uses `yt-dlp` (2026.12.12) for cached search and download. Downloads produce a 128 kbps MP3 plus cover art and insert a catalog row.

### YouTube Music

- **Android:** native `innertubex`/`quackjs` extraction handles client selection, the player cipher, PO tokens, signature transforms, and direct/HLS/SABR transport. Extraction takes roughly 2–3 seconds; the plugin enforces a 45-second timeout.
- **Web:** `youtubei.js` resolves stream URLs, with the older Java proxy kept as a fallback. `extractStreamUrl` is used by `PlayerContext` whenever the selected track is a YouTube link.
- **Lyrics:** LRCLIB provides synced LRC or plain lyrics; the native extractor and web lyrics sheet consume them.

## Security & Privacy

- Passwords are hashed with `bcryptjs` (cost 10); authentication uses JWTs sent as `Authorization: Bearer` over HTTPS.
- Google OAuth uses a server-side state token (15-minute JWT) and a fixed redirect URI; Android returns through the `mumu://auth` deep link, web returns to the configured origin.
- Catalog mutations are restricted to admins on the server, not just in the UI; uploads are limited to three known storage buckets and a single file per request.
- Secrets live in environment files with restrictive permissions; the database is not exposed publicly. Nginx serves media and API traffic through one HTTPS origin.
- CORS is configurable (`CORS_ORIGIN`), and static media is cached for 7 days by default with range support for efficient playback.
- Audio is streamed rather than uploaded to third-party services; YouTube extraction uses the same account cookie/OAuth session the user signs in with.

## Status

**Verified**

- `npm run build` (`tsc -b && vite build`) passes in the current tree.
- The API returns healthy responses, and authenticated calls to catalog, songs, playlists, friends, and sync endpoints succeed.
- Google Sign-In works end-to-end on Android; the first account was created with `auth_provider = google` and `role = admin`.
- Native YouTube extraction returns a stream in about 2–3 seconds and playback advances on a test device.
- LRCLIB is reachable and returns synced lyrics; the debug APK builds and installs.

**Still open**

- Tapping the full-screen lyrics button has not been manually exercised on-device (the code path is wired).
- On-device audio upload was not exercised during the install verification; the catalog was empty at that point.
- Torrent and SoundCloud routers are implemented but not mounted in `server/src/index.ts`.
- Native `includeBuild` paths and toolchain versions depend on the machine setup; keep `android/third_party` vendored for reproducible builds.

## License

MIT.
