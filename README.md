<p align="center">
  <img src="app_icon.jpg" width="104" height="104" alt="MuMu app icon">
</p>

<h1 align="center">MuMu</h1>

<p align="center">
  An Android music player for discovering songs and listening together with a friend.
</p>

<p align="center">
  <a href="https://github.com/ganapatinaik1/mumu/releases/latest"><strong>Download for Android</strong></a>
  &nbsp; · &nbsp;
  <a href="#listen-together">Listen together</a>
  &nbsp; · &nbsp;
  <a href="#build-from-source">Build from source</a>
</p>

MuMu brings YouTube Music discovery, a personal library, and shared playback into one app. Start a playlist on your phone, invite a friend, and either of you can pick the next track. Each phone plays its own stream while MuMu keeps the two players in sync.

## Get started

1. Open the [latest release](https://github.com/ganapatinaik1/mumu/releases/latest) on an Android phone and download the file ending in `.apk`.
2. Install MuMu and sign in or create a profile. Your MuMu account holds your playlists, listening history, and friendships.
3. Follow the YouTube sign-in prompt for music access. Open **Home** for recommendations or **Search** to find a song, artist, album, playlist, or person.

## Explore your music

- **Home** offers Quick Picks, mixes, and recommendations based on recent and frequent listens. As you listen, MuMu uses a wider range of artists and tracks to personalize the feed.
- **Library** brings favorites and playlists together. Filter your collection or browse public playlists.
- **Now Playing** uses colors from the cover art. Open the queue, shuffle, repeat, or scrub through the track without leaving the player.
- **Lyrics** replace the artwork while the song plays. Tap a timed line to jump to it. When only plain text is available, you can still read along.
- **Background playback** lets you control music from the lock screen and Android media notification.

## Listen together

1. Find your friend in **Search** and send a friend request.
2. Once they accept, open **You → Listen together** and tap **Invite** beside their name.
3. Your friend accepts the invitation in **Notifications**. Either of you can then change tracks, pause, resume, or seek.

Sessions are one-to-one. Both phones need an internet connection and access to the selected track. MuMu shares the queue, playback position, and timing information through its API. Each player corrects drift as the session progresses.

## Privacy and data

Your public profile shows your display name, username, photo, and bio. Only you can view your full friends list. Search history stays on the device and is separate for each MuMu profile.

MuMu uses listening history to personalize recommendations across devices. Music availability and some discovery shelves depend on your YouTube session and region. Opening lyrics sends the song title and artist to [LRCLIB](https://lrclib.net/) by default, without your MuMu account ID.

## How it works

| Component | Responsibility |
| --- | --- |
| [Android app](android/app/src/main) | Kotlin and Jetpack Compose render the player and browsing screens. Media3 handles playback, media controls, and audio caching. |
| [Local data](android/app/src/main/kotlin/com/example/app) | Room stores structured data, DataStore holds preferences, and WorkManager retries deferred history uploads. |
| [Web client](src) | React and TypeScript handle account flows, routing, and shared app state. Capacitor connects the web client to Android. |
| [Backend](server) | Express and PostgreSQL manage accounts, friendships, playlists, listening history, and shared playback state. |
| Music provider | YouTube Music supplies catalog metadata and playback sources. Each device resolves the selected recording for its own session. |

## Build from source

Use Node.js 22.12 or newer, pnpm, JDK 21, and Android SDK Platform 37. The repository includes the Gradle wrapper and the Android library sources under [android/third_party](android/third_party).

```bash
git clone https://github.com/ganapatinaik1/mumu.git
cd mumu
pnpm install --frozen-lockfile
pnpm run build
pnpm exec cap sync android
cd android
bash gradlew :app:assembleDebug
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. Debug builds use a different signing key from official releases. Use a separate device or emulator to avoid losing local data from an existing installation.

For web development, run `pnpm dev` from the repository root. Use an Android build to test native playback, media notifications, and background tasks.

### Run the API locally

Use a fresh PostgreSQL database with permission to enable `pgcrypto` and `pg_trgm`. From the repository root, prepare the server environment.

```bash
cd server
npm ci
cp .env.example .env
createdb mumu_dev
psql -v ON_ERROR_STOP=1 -d mumu_dev -f db/schema_v3.sql
```

Set `DATABASE_URL` in `server/.env` to point to `mumu_dev`. Generate a private `JWT_SECRET`, choose a writable `STORAGE_DIR`, and configure `PUBLIC_BASE_URL` and `CORS_ORIGIN` for your environment. Keep credentials out of client configuration and Git.

Run `npm run dev` in `server/`, then check [the local health endpoint](http://localhost:4000/api/health). A connected database returns `"database": "connected"`.

For a local web client, set `VITE_API_URL=http://localhost:4000` in the repository root’s `.env.local` before starting Vite. Android background requests also use the HTTPS origin in [HistoryUpload.kt](android/app/src/main/kotlin/com/example/app/HistoryUpload.kt). For a self-hosted Android build, configure both origins to point to a server reachable from the phone.

## Further reading

- [Discovery and personalization](DISCOVERY.md)
- [Android architecture and migration status](PHASE7.md)
- [Signing Android builds](RELEASE.md)

## License

MuMu’s original code is licensed under MIT. Third-party libraries retain their own licenses. Music, artwork, and lyrics remain subject to their respective rights and provider terms.
