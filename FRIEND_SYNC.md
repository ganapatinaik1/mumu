# Listening together

Two friends use the existing invitation and acceptance flow. Only the two members of an active session can connect. Either person can select a track, edit the shared queue, pause, resume or seek. The inviter provides the initial snapshot if already playing. The most recent controller drives automatic advancement and heartbeats so the phones do not both shuffle on track end.

## Transport

The Android client opens `wss://<api>/api/sync/sessions/<session-id>/live` using its existing bearer token in the Authorization header. The server verifies membership before upgrading and checks the active session again on each message. Clients never send authentication tokens in the URL. Audio stays on each device.

- JSON requests use an integer correlation ID. Media edits carry a unique command ID and the last observed database revision. WebSocket and HTTP updates use the same PostgreSQL compare-and-swap boundary. A push supplies the new state to both clients.
- A newly connected socket checks the authoritative revision. Network interruptions trigger HTTP fallback and WebSocket reconnect with bounded backoff. Older builds continue to use the original HTTP API.
- Each snapshot carries a window of up to 48 queue entries. A track change between two live clients first prepares both players paused. Readiness is tied to the track and revision. After both acknowledge, the API schedules playback 450 ms ahead. After eight seconds the faster phone can proceed. An extended mid-track stall can pause the pair for up to three seconds, with a 30-second cooldown per device.
- The Android player estimates server time from monotonic round trips, excluding server processing. Small drift below 50 ms is ignored. During playback a temporary speed adjustment of up to 1.5% corrects moderate drift. Large errors above 750 ms and paused mismatches use a seek. These thresholds are policy settings, not measured accuracy guarantees.
- Timing and reconciliation run in Kotlin. The existing app bridge still owns queue selection and track resolution. Killing the app process interrupts the connection. Sync does not compensate for the acoustic latency of separate Bluetooth devices.

## Operations

Run one API process with WebSocket upgrade forwarding. Socket presence and readiness are process-local. PostgreSQL stores the playback snapshot. No additional tables are needed. A multi-worker deployment would require shared presence and event distribution.

From `server/`, build the API and run `node test/friend-playback.mjs` and `node test/friend-live.mjs`. The latter uses localhost WebSockets with synthetic identities and a simulated database. From `android/`, run `bash gradlew :app:testDebugUnitTest --tests com.example.app.FriendClockTest`.

## Two-phone check

Install the same test APK on both phones. Open **You → Listen together**, invite a friend and accept. Wait for **Live** on each phone. Server round trip measures network delay, not the difference between what the two listeners hear.

1. Have the invited friend start a track. Check both phones prepare it, then start together.
2. Alternate pause, play, seek, previous, next and queue edits. Skip rapidly and check an older track cannot take over.
3. Lock one screen and repeat the controls from the other phone. Switch one phone between Wi-Fi and mobile data. Check the session returns to Live with matching queue and position.
4. End the session on either phone. Check that subsequent actions affect only the local player.
