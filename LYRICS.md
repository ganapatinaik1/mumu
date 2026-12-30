# Automatic lyrics

MuMu queries an authorized catalog when the lyrics sheet opens. An imported file or pasted text overrides lookup for that profile and recording until removed. Imports stay on the device.

Set VITE_LYRICS_SEARCH_URL in .env.local to an HTTPS search endpoint authorized for display and short-lived in-memory caching. Rebuild with npm run build, copy web assets with npx cap copy android, then assemble the Android app. Without this variable no track data is sent. Vite settings are public. Keep credentials on the server and allow the WebView origin if needed.

The [LRCLIB search format](https://lrclib.net/docs) uses GET with track_name and artist_name. Return a JSON array of objects with trackName, artistName, duration in seconds, and syncedLyrics (LRC) or plainLyrics. An empty array or 404 means unavailable. Match normalized title and artist and reject differences over three seconds when duration is known. Timed text wins within that window. Successful matches are cached in memory for 15 minutes, up to 32 entries across profile-specific keys. No MuMu account ID goes to the service.

Metrolist uses Ktor and Kotlin serialization with multiple providers and local overrides. MuMu implements the search contract independently using fetch. The [public service terms](https://lrclib.net/terms) do not establish rights to every submitted lyric. Configure a rights-cleared catalog only. This client does not implement provider-specific reporting, attribution or DRM.
