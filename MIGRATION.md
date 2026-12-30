# Android playback migration

Branch `feature/native-playback` starts from `main` at `3a5a7ec`. Android updater and security changes are on a separate branch. The existing provider, login, backend, signing identity and version are unchanged.

## First stage

On Android, Settings → Playback → Native playback (preview) selects the engine for the next track. The preference is local to the device and initially off. The current recording keeps playing on the same engine when the preference changes.

- React still owns track selection, repeat, shuffle, queue order, friend sync and listening history. The existing resolver still supplies playback URLs.
- The transport in `src/playback/transport.ts` exposes seconds to the UI and sync logic. Each native load has a new token so obsolete callbacks are ignored.
- The Kotlin service owns ExoPlayer, audio focus, noisy-output handling and the Android media session for supported HTTPS recordings. Media3 controls playback and the notification. Next and previous still call the React queue.
- The standard player handles browser cache blobs, loopback proxy URLs and non-Android platforms. If native playback fails, MuMu attempts the existing browser player using the same URL and position. The legacy notification bridge is disabled while Media3 is selected for a track.

## Rollback and review

Turn off the preview and select another recording for the standard player. No database conversion is needed. For source rollback, use a new branch from the appropriate checkpoint. Do not rewrite shared history.

| Checkpoint | Scope |
| --- | --- |
| `3a5a7ec` | Before migration |
| `05ddf85` | Shared transport boundary, browser playback |
| `0be74d5` | Native service and bridge registered, browser playback still selected |
| `850c1ff` | First toggle and native integration |

Native playback is a preview. Playback of the current recording can run while the app is backgrounded, but queue advancement still needs the live WebView. The bridge releases the player on activity destruction. Process-death recovery, native offline cache, native queue ownership and Compose UI are future stages.

Before changing the default, compare both modes on an Android device with authorized audio. Check rapid skips, pause during startup, repeat, shuffle, offline cache, Bluetooth controls, headset disconnect, audio focus interruptions, screen-off playback, a single notification, seek accuracy, listen attribution and two-device friend sync. Confirm that switching back to standard playback requires no data reset.
