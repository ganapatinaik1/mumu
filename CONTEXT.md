# MuMu Project Context & Documentation

> For full architectural details, database schemas, and setup instructions, please see [PROJECT_CONTEXT.md](./PROJECT_CONTEXT.md).

## Quick Summary
- **App Name**: MuMu Music Streaming
- **Target Platform**: Mobile-First (Web & Android/Capacitor ready)
- **Key Modules**:
  - **Auth**: Oracle Express API (`/api/auth`) with email/password (JWT) + Google Sign-In; Supabase removed.
  - **Player**: Global Streaming Audio Context (`PlayerContext`) with gapless next-track preloading & HTTP range support.
  - **Admin**: Batch MP3 Upload, automatic ID3 tag extraction, auto artist resolution, cover art upload, and track editor.
  - **Social**: Friend requests, status management, public profile pages (`/user/:username`), and friend list.
  - **Search**: Debounced multi-category universal search across songs, artists, albums, and users.
  - **Profile**: Profile customization with direct avatar image upload to Oracle server media storage (`/var/www/mumu-storage` served by the API).

---

## Migration Log

### Dec 19, 2026 — Migrated from Supabase to self-hosted Oracle VM (PostgreSQL + Express), added Google Sign-In, rebuilt & installed Android APK

**Infrastructure (Oracle VM `129.225.68.119`)**
- `quickfileshare.mooo.com` (port 3000, existing Nginx config) left completely untouched.
- New API server deployed to `ubuntu@129.225.68.119:~/mumu-server`, managed by PM2 as `mumu-api` on `127.0.0.1:4000`.
- Live over HTTPS at `https://mumu.undo.it` via new Nginx site `/etc/nginx/sites-available/mumu` (proxy to `127.0.0.1:4000`) with Let's Encrypt cert via certbot (`--nginx`, auto-renew enabled; expires 2027-03-19).
- Health check: `GET https://mumu.undo.it/api/health` → `{"status":"ok","database":"connected","googleAuth":true}`.
- Media storage directory on VM: `/var/www/mumu-storage`.
- Secrets live in `server/.env` locally and `~/mumu-server/.env` on the VM (`chmod 600`, git-ignored; contains `DATABASE_URL`, `JWT_SECRET`, `PUBLIC_BASE_URL=https://mumu.undo.it`, Google OAuth client ID/secret). OAuth credential JSON also git-ignored.

**Database (`mumu_db` on Oracle PostgreSQL)**
- Existing 14 tables reused; migrations applied to match app schema:
  - `users`: `password_hash` nullable, added `google_id`, `auth_provider`.
  - `songs`: added `compressed_audio_url`; relaxed duration check to `duration >= 0`.
  - `playlists`: added `is_system`.
  - Added `sync_sessions` table with indexes/trigger.
  - Full grants to `mumu_user` on all current/future tables.
- Supabase project/data left untouched (no data migrated).
- Canonical schema: `server/db/schema_v3.sql`.
- First registered user automatically becomes `admin`.

**Backend (Express + PostgreSQL, `server/`)**
- Rewritten route modules: `server/src/routes/{auth,users,friends,upload,songs,playlists,catalog,sync}.ts`, entry `server/src/index.ts`.
- Compatibility mapping in responses: DB `role` → `is_admin`, `visibility` → `is_public`.
- Routes: `/api/auth` (register, login, `/me`, username check, password update), `/api/auth/google` + `/api/auth/google/callback`, `/api/users`, `/api/friends`, `/api/upload`, `/api/songs`, `/api/playlists` (incl. favorites), `/api/catalog` (artists/albums), `/api/sync/sessions`.
- Google OAuth uses a **Web application** client ID with redirect `https://mumu.undo.it/api/auth/google/callback`; on Android the callback deep-links back to the APK via `mumu://auth?token=...` (no Android SHA-1 needed); web falls back to `<origin>/login?token=...`.

**Frontend (`src/`)**
- Removed Supabase: deleted `@supabase/supabase-js` dependency, `src/services/supabase.ts`, `src/components/SupabaseWarning.tsx`.
- Added `src/services/api.ts` (API base, JWT storage, `apiFetch`, `apiUpload`, `resolveMediaUrl`, auto `Authorization: Bearer`).
- Rewrote services: `auth`, `profile`, `users`, `songs`, `playlists`, `search`, `friends`, `admin`, `normalize`; updated `src/context/AuthContext.tsx` (token load + deep-link/URL callback handling), `src/hooks/usePlaylists.ts`, `src/contexts/SyncContext.tsx` (REST polling instead of Supabase realtime; removed unused `playQueue`/`broadcastTimerRef`).
- Added **"Continue with Google"** button to `src/pages/Login.tsx` and `src/pages/SignUp.tsx` (login uses `identifier` for email or username).
- `.env` / `.env.example`: `VITE_API_URL=https://mumu.undo.it`.
- `npm run build` passes (`tsc -b && vite build`).

**Android (Capacitor)**
- `android/app/src/main/AndroidManifest.xml`: cleaned up duplicate `<application>` block; added `mumu://auth` deep-link intent filter.
- `android/local.properties`: `sdk.dir=/home/notganaa/.local/android-sdk` (Linux SDK installed: platform-tools, platforms;android-36, build-tools;35.0.0; Temurin JDK 21 at `/tmp/opencode/jdk-21` used for build).
- Fresh Vite `dist/` copied into `android/app/src/main/assets/public/`; `Capacitor CLI` sync skipped because local Node is v20 (<22 required) — assets manually updated.
- Debug APK built successfully at `android/app/build/outputs/apk/debug/app-debug.apk` (~4.58 MB).
- Installed on connected device `RZCY40B7DWX` (SM-A356E) after uninstalling older build with mismatched signature.
- Verified on-device: app launches, **Google Sign-In works end-to-end** (first user `thehonouredonegojo@gmail.com` / `Gojo Satoru` created with `auth_provider=google`, `role=admin`), authenticated API calls to `https://mumu.undo.it` return 200 (`/api/auth/me`, `/api/songs`, `/api/catalog/*`, `/api/playlists/*`, `/api/friends`, `/api/sync/sessions`). No server errors in PM2/Nginx logs.
- Device screenshot confirmed on-device audio upload is still pending testing (DB had 0 songs, 1 playlist at install time; phone was on Android file picker).

**Deferred / Not done**
- Unrelated: `profiles`/Supabase tables in old schema docs (`schema.sql`, `schema_v2.sql`, `PROJECT_CONTEXT.md`) are historical; current backend is Oracle + `server/db/schema_v3.sql`.

---

### Dec 22, 2026 — Streaming Speed, Grey Theme & UI Redesign, `rqbit` + Prowlarr, and `yt-dlp` SoundCloud

**Streaming & Performance**
- **Nginx (`/etc/nginx/sites-enabled/mumu`)**: Enabled HTTP/2 (`listen 443 ssl http2;`) and direct `/storage/` static serving (`sendfile on`, `tcp_nopush on`, `tcp_nodelay on`, `Accept-Ranges: bytes`), bypassing Express for audio/cover-art range requests (`HTTP/2 206`).
- **Player (`src/contexts/PlayerContext.tsx`)**: Split `PlayerTimeContext` (`usePlayerTime()`) so `timeupdate` ticks only re-render `MusicPlayer` and `FullScreenPlayer`; removed double cache blob read and redundant `audio.load()`; wired `incrementPlayCount(song.id)` into `listening_history`.
- **UI**: Wrapped `App.tsx` in `<MotionConfig reducedMotion="user">`; removed heavy `backdrop-blur-xl` on sticky scroll headers; added `contentVisibility: 'auto'` on song/playlist cards.

**UI & Theme**
- Replaced default purple (`#8b5cf6`) with neutral grey (`#71717a` / `zinc-*`) app-wide.
- **Home (`src/pages/Home.tsx`)**: Redesigned with `All Songs` / `Recently Played` top tabs and infinitely scrollable cover-color-matched banner cards (`src/utils/cardColor.ts`).
- **Library (`src/pages/Library.tsx`)**: User-specific (`My Playlists`, `Public`, `Favorites`) with matching color-tinted banner cards.
- **Menu (`src/components/common/SongActionMenu.tsx`)**: Rendered via `createPortal(..., document.body)` to prevent card clipping.

**Media Sourcing (`server/src/routes/torrents.ts`, `server/src/routes/soundcloud.ts`)**
- **Torrents (`rqbit 9.1.0` + `Prowlarr` + `ffmpeg`)**: `rqbit` running under PM2 (`127.0.0.1:3030`); `/api/torrents/search` queries Prowlarr (cached 10m, hides `>20 MB` results); `/api/torrents/download` resolves 301 magnet redirects, enforces `20 MB` max, queues in `rqbit`, and auto-imports/compresses (`128k` MP3 or direct copy if `<=192 kbps`) into `public.songs`.
- **SoundCloud (`yt-dlp 2026.12.12`)**: `/api/soundcloud/search` (cached 10m) and `/api/soundcloud/download` (128k MP3 + cover + `public.songs` insert).
- **Search (`src/pages/Search.tsx`)**: Streams local, SoundCloud, and torrent results immediately under **More Results** without internal source labels/logs.
