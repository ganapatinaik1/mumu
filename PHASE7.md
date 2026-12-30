# Phase 7 migration status

The Android launcher still needs BridgeActivity. A Compose view can render independently while its contents and navigation callbacks still depend on a live JavaScript owner. Keep the current application ID, signing key, WebView origin and storage through the transition.

## Current boundary

- Profile edit and notifications render in Compose. Profile edits call existing account APIs. Android Photo Picker grants access only to the selected image. Coil bounds the decoded image before JPEG upload. Choosing a photo still updates it immediately.
- Compose dialogs own Back. Visible browse details with a Back action use the Android dispatcher. React Router still owns the destination stack. Blocked pages yield to their web dialogs.
- Home, Library, collection details and Search receive serialized data and action indices through BrowseUiPlugin. PlayerSurface receives its queue and controls through PlayerUiPlugin.
- Login, reset links, profiles, friend permissions, sync, playlist writes and recommendation requests still use web state. AuthContext uses the Capacitor App plugin for cold and warm launch links. PlayerContext still has a web playback fallback for sources unsupported by the native transport.

## Cutover gates

1. Move account session ownership to Android. On upgrade, transfer only the active session through an internal bridge, verify it against the existing backend, and keep rollback possible. Never log credentials. Check sign-out, expired sessions, switching accounts and both launch-link paths.
2. Replace per-render JS callbacks with typed repository operations and Android screen state. Preserve account isolation and existing provider IDs. Move queue ownership, sync and remaining web dialogs before deleting their bridges.
3. Switch the launcher to a single native destination stack. Check cold start, background playback, process recreation, deep links, Back with keyboard and sheets open, and navigation from notifications.
4. With JavaScript disabled, verify every route and action, including TalkBack labels, focus order, font scaling, offline recovery and playback controls. Then remove the web bundle, React build steps, Capacitor modules and plugin registrations together. Keep the provider's separate authorization activity.
