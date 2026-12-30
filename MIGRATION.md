# Android playback migration

Branch `feature/native-playback` starts from `main` at `3a5a7ec`. Android updater and security changes are on a separate branch. The existing provider, login, backend, signing identity and version are unchanged.

## First stage

On this branch, Android automatically uses Media3 for supported HTTPS recordings. There is no playback engine setting. A fallback warning in the console helps distinguish a browser retry from successful native playback.

- React still owns track selection, repeat, shuffle, queue order, friend sync and listening history. The existing resolver still supplies playback URLs.
- The transport in `src/playback/transport.ts` exposes seconds to the UI and sync logic. Each native load has a new token so obsolete callbacks are ignored.
- The Kotlin service owns ExoPlayer, audio focus, noisy-output handling and the Android media session for supported HTTPS recordings. Media3 controls playback and the notification. Next and previous still call the React queue.
- The standard player handles browser cache blobs, loopback proxy URLs and non-Android platforms. If native playback fails, MuMu attempts the existing browser player using the same URL and position. The legacy notification bridge is disabled while Media3 is selected for a track.

## Rollback and review

Test the branch before merging. To return to the previous player, use a build from the pre-migration checkpoint with the same signing identity. No database conversion is needed. Do not rewrite shared history.

| Checkpoint | Scope |
| --- | --- |
| `3a5a7ec` | Before migration |
| `05ddf85` | Shared transport boundary, browser playback |
| `0be74d5` | Native service and bridge registered, browser playback still selected |
| `850c1ff` | First toggle and native integration |

Playback of the current recording can run while the app is backgrounded, but queue advancement still needs the live WebView. The bridge releases the player on activity destruction. Process-death recovery, native offline cache, native queue ownership and Compose UI are future stages.

Before merging, compare this branch with main on an Android device with authorized audio. Check rapid skips, pause during startup, repeat, shuffle, offline cache, Bluetooth controls, headset disconnect, audio focus interruptions, screen-off playback, a single notification, seek accuracy, listen attribution and two-device friend sync. Confirm Media3 is active for supported streams and check browser fallback for cached recordings.

## Phase 2 — native data and synchronization

The A35-tested playback branch merged at `2f411c8`. Phase 2 is isolated on `feature/native-data-sync`. It uses the existing HTTPS API at mumu.undo.it. Browser builds, alternate API origins and builds without the plugin retain the web data path.

| Area | Android behavior |
| --- | --- |
| Listening | Room stores up to 150 recent tracks per profile. The service measures playback progress, ignores seeks, counts a play after 20 seconds or half a short recording and adds subsequent 30-second listening intervals. Web playback fallback supplies progress through the bridge. StateFlow invalidates the Home history query. React still ranks seeds against remote history and favorites. |
| Uploads | WorkManager requires connectivity. The outbox retains at most 300 events per profile for 30 days. Batches use the existing account and event IDs, up to 25 events each. Only acknowledged IDs are removed. Transient failures use exponential backoff. Permanent errors retain events for the next connection or listen. The active credential is encrypted with Android Keystore and removed on sign-out. |
| Resume | DataStore holds audio preferences and a per-profile queue window of up to 100 items including 25 preceding tracks, repeat, shuffle and position. The Android service updates position during playback every 10 seconds and on pause. Restoring prepares the current recording paused. React still owns queue transitions. |
| Cache | Media3 caches progressive HTTPS playback under a device-wide byte limit with profile, track, quality and format keys. Complete entries bypass URL extraction. Partial entries use the network. The existing blob and loopback path keeps its separate web cache. Settings adds web usage to the current profile's native usage. Android may evict cache files. |
| Metadata | Room stores up to 60 first pages per profile, at most 512 KB each, usable for seven days on request failures. Continuations remain online. |
| Friends | React manages invites, session discovery, queue changes and explicit controls. Kotlin polls active sessions, serializes edits, retries with stable command IDs and refetches on revision conflicts. A monotonic clock estimates the server position. The service corrects drift over 450 ms for followers and sends playing heartbeats via the sync loop about every four seconds. The loop lasts for the plugin lifetime. There is no permanent background polling after app teardown. |

### Device review before merging

1. Upgrade with the existing signing key. Check history, preferences, queue edits, pause, restart and restored position. Switch accounts and verify separate queues and listening history.
2. Listen while locked. Check Home and the existing batch endpoint after reconnecting. Verify that retries preserve play counts. Check the deployed server supports batch acknowledgments and revisioned session state.
3. While signed in, replay a fully cached track without connectivity, open a previously viewed collection and clear cache. Cold offline login still depends on the existing authentication path.
4. With two accounts, test invitations, seeks in both directions, pause, next, lock screen, reconnect and leaving during connection. Check for repeated seeks or a restored queue replacing the friend's track.

### Rollback

Use a same-signature build from `2f411c8` without uninstalling. Room and DataStore are local additions. The old build cannot read their content. The upgrade transfers legacy listening rows and pending event IDs into Room and removes the old copies after successful import. Let uploads drain before downgrading. Keep app data to retain unuploaded events for a later Phase 2 build. There are no server migrations in this branch.

## Phase 3 — native player UI

The Phase 2 merge is `7d989db`. The Compose player lives on `feature/compose-player`, targeting v3.4.0. This checkpoint does not change the release version.

- Android mounts a ComposeView above the existing WebView. React reserves a measured slot above BottomNav and reports when another web overlay covers it. The full player uses a Compose dialog and the queue uses a modal bottom sheet. Web and missing-plugin builds retain the React player. A bridge initialization failure also selects the React player.
- Media3 supplies a native StateFlow clock keyed to each playback load. Web playback supplies fallback timing. The player bridge carries display metadata and control events. Track and queue identifiers guard against late actions.
- Compose renders cover artwork through Coil, derives its palette on a background dispatcher and falls back to the app accent. The player supports swipe left/right for next/previous, swipe up on the mini player to expand, swipe up on artwork for the queue and swipe down to collapse. Hold a queue handle to reorder. Tap a timed lyric to seek.
- React still owns navigation, queue order, track resolution, playlist and favorite mutations, friend-session actions and automatic lyrics lookup, matching and parsing. Both interfaces use the same lookup hook. Lyrics are requested only while lyrics are visible.

### Phone review

Check mini-player placement around the system navigation area, overlays and keyboard. Check Android Back from the queue, lyrics, menus and full player. Check paused restoration, seeking, queue edits, track changes during lyric lookup, artwork colors and friend controls. Check the mini player after switching tabs. Use a same-signature build of `7d989db` to return to the Phase 2 interface without clearing data.

### Phase 3 review checkpoint

`feature/compose-player` at `a504cb1` contains the original MuMu playback controls and inline lyrics. The Lyrics button swaps the artwork for text and back. The title, progress bar, transport controls and footer stay in place. Opening the queue preserves that selection. A timed line seeks to its timestamp. Scrolling temporarily suspends automatic following. No release or tag is required to review this checkpoint.

## Phase 4 — native design system

`feature/native-design-system` starts at the Phase 3 review checkpoint. Compare this branch against `feature/compose-player` to review the design system alone. Keep the Phase 3 APK for independent device review.

The Kotlin components are under `android/app/src/main/kotlin/com/example/app`.

| Component | Intended use | Current integration |
| --- | --- | --- |
| MuMuTheme | Color scheme, typography, spacing and corner sizes | Player and queue |
| MuMuPlayerBar | Compact playback, friend badge and progress | Android mini player |
| MuMuBottomSheet | Modal sheet with shared shape, title and insets | Queue drawer |
| AccentCard | Sample displayed artwork off the UI thread and choose readable foreground colors | AccentRow |
| AccentRow | Standard or compact song, selected state, playback action and trailing controls | Queue row |
| AccentList | Lazy vertical song list, index-based queue actions and row modifiers | Queue including removal and drag handles |
| AccentRail | Horizontal columns in playback order, two compact rows by default | Ready for native Quick Picks |
| CollectionCard | Square artwork, title and subtitle | Ready for native album and playlist views |
| ArtistCard | Circular artwork and centered labels | Ready for native artist views |
| MuMuNavigationBar | Four route-driven tabs with animated selection | Ready for a native navigation host |

The existing web navigation, Home, Search and Library remain active. Do not mount both navigation bars at once. The shared components take callbacks and display data and do not perform catalog, login or friend-session requests. List color sampling reuses Coil's existing bitmap. The bounded cache retains 256 colors, with deterministic fallback colors for unavailable artwork.

## Phase 5 — native music browsing

Target v3.6.0. The review branch `feature/phase-5` starts at `e23ce02`, the Phase 4 merge. The APK version stays unchanged until a release is approved.

| Area | Compose on Android | Shared behavior |
| --- | --- | --- |
| Library | Filter, tabs, private and public playlists, favorite tracks, refresh | Account queries and playlist creation form |
| Playlist details | Cover, description, playback, track options and owner removal | Ownership checks, edits, uploads and deletion confirmation |
| Albums and provider playlists | Artwork, credits, track list, related items, pagination | Existing metadata cache and continuation requests |
| Artists | Grayscale portrait, release, three-row popular track columns and related shelves | Provider metadata and release selection |
| Search | Text input, category tabs, recent searches, people and music results | Account history, debounce, credit resolution and pagination |
| Home | Tabs, personal rails, library shortcuts, sync and alert links | Local and server listening signals, ranking and recent history |
| Discovery | Lazy artwork rows, artist cards, track columns, chips and more actions | Existing provider feed, radio seeds and continuations |

React Router still controls the route stack and the bottom navigation. React retains the playlist creation and edit dialogs, file picker, initial detail loading and error views. Browser builds, missing-plugin builds and failed bridge setup use the previous React screens. This is a UI migration. The existing Kotlin browse plugin, song resolver, login, Oracle API and synchronization model are unchanged.

`NativeBrowse.tsx` keeps playback objects and callbacks in the web layer. It sends display data and action indices to `BrowseUiPlugin.kt`. An owner identifies the mounted surface. A revision identifies the current action table. Text changes accept rapid input across result refreshes. The Compose surface fits above the measured player and navigation footer. The Home owner retains a bounded set of scroll offsets in memory while the activity lives.

### Phone review before merge

1. Switch Library tabs and filter favorites. Open and dismiss the create and edit forms. Check the keyboard, cover picker and Back.
2. Compare album row colors, open artist credits, swipe Popular tracks and open a release. Check track menus and load more.
3. Type quickly, switch Search categories, use recent searches, open a result and return. Check the player and footer while the keyboard is open.
4. Scroll Home vertically and swipe a shelf, open a detail page and return. Check refresh, discovery chips, profile switching and unavailable artwork.
5. Check the full player, queue and Back above each screen. Review on the A35 before merging. To return to Phase 4, install a same-signature build of `e23ce02` over the app without clearing data. No database migration is required.

### Floating controls on native browsing screens

The Compose feed extends behind the footer. The WebView provides the footer measurements and React Router handles tab destinations. On those screens MuMuNavigationBar renders above the feed and the web tabs are inert. PlayerUiPlugin keeps the interactive player above BrowseUiPlugin. The list reserves trailing space equal to the measured footer plus 20 dp so the last row can scroll clear. Android 12 and later reuse the feed graphics layer for two clipped blurs. Older devices use tinted pill backgrounds. Web screens and web player fallback retain the original footer.

On device, scroll a bright shelf behind both pills, confirm the last item clears the footer, open the full player, and switch between native Search and the web profile screen.
