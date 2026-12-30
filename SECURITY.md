# MuMu Android installation and security

## Getting MuMu

Use the [official GitHub releases](https://github.com/ganapatinaik1/mumu/releases) for this project. Check the release tag, APK filename and publisher before installing. MuMu is distributed directly as an APK. GitHub hosting does not mean Google has reviewed or approved the app.

If Android asks to scan a download, keep Play Protect enabled. If the system says the file is **harmful**, **malicious** or **blocked**, stop. Do not turn off Play Protect, Samsung Auto Blocker or device management controls. Capture the exact message, APK filename, download source, phone model and Android version. Redact personal information before reporting it.

The Android prompt to allow installation from a particular source is separate from a malware verdict. You can decline. A package conflict can also happen when a development build and a release use different certificates. Uninstalling the old app clears its local data.

## Checking the download

The Android application ID is `com.example.app`. The release signing certificate used since v3.0.0 has this SHA-256 fingerprint:

```text
f6579bd2cd4a1410e8de2f1d22b6e4d5ac5088462d407c654e608498d3b0f097
```

To verify manually with Android SDK Build Tools, run `apksigner verify --verbose --print-certs MuMu-X.Y.Z.apk` using the actual filename. Compare the certificate SHA-256 with the fingerprint above or a previously trusted MuMu release. Compare the APK file's SHA-256 with the matching release checksum separately. A checksum detects a changed download. It cannot establish that an app is harmless.

## What the app requests

| Android access | Purpose |
| --- | --- |
| Internet and network state | Load music metadata, communicate with MuMu services and schedule online update checks. |
| Notifications | Show playback controls and alerts for newer releases. Check the App updates channel in Android notification settings. |
| Media playback foreground service and wake lock | Keep playback controls available and support playback with the screen off. |
| Boot completion | Let Android persist scheduled checks across restarts. |
| Request package installation | Offer a user-initiated MuMu update. Android controls the permission and final installation. |

The update checker reads the public GitHub release feed on launch or resume using a one-hour cache, and requests a background check roughly every six hours. Android can defer jobs. Alerts are for newer versions only. The Settings page offers a manual check. The updater validates the expected GitHub URL, size, SHA-256, package ID, version and installed signing identity before handing the APK to Android.

The restricted file paths, backup exclusions and background scheduling fix described on this branch apply only to builds containing these changes. Older builds can have additional permissions. On Android 14 and later, v3.1.0 and v3.2.0 may require a manual update from GitHub because their update checker can fail to start.

## Data and privacy

- MuMu stores session data, preferences, recent searches and cached media locally. Search history can be cleared from Search. This does not erase queries previously sent to network services.
- Account, social, library, playback history and friend sync features communicate with the MuMu backend. Music search and playback also contact music providers. Participating in a listening session shares track and timing information with the other participant.
- If enabled, LRCLIB receives song titles and artist names for lyrics matching. Update checks contact GitHub without MuMu account credentials. Network services receive normal connection information, including the device's public IP address.
- The app requests exclusion of its private data from Android backups and device transfers. Local-only data can be lost on uninstall or when changing devices.

## Reporting a problem

For installation warnings, use the [project issue tracker](https://github.com/ganapatinaik1/mumu/issues) with a redacted screenshot. Never post tokens, cookies, private keys, full logs or account details. For sensitive security findings, use GitHub's private vulnerability reporting option if available or contact the maintainer privately.

Maintainers should identify the affected APK by hash, review the flagged behavior, and follow [Google's Play Protect warning guidance](https://developers.google.com/android/play-protect/warning-dev-guidance). If a verified release was classified incorrectly, use Google's review process. Do not instruct users to bypass the warning.
