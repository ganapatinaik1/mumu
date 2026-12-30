# MuMu Android releases

Always ask Ganapati whether to release and which version to use. Wait for explicit approval and a version for each individual release. Prior approvals never carry over. A completed feature, a fix, an APK build or a branch push does not authorize publication. Leave the version, main, tags, existing releases and Latest label unchanged unless Ganapati authorizes the corresponding action.

Ganapati chooses all three version numbers. In X.Y.Z, X marks a major milestone, Y marks substantial feature additions or removals, and Z marks small fixes and small features.

After approval, publish a separate GitHub Release from the approved commit. Keep development on feature branches. Use the configured maintainer identity and never force-push or replace a published tag.

1. Review the diff, confirm the feature works and check for backend dependencies. Set the approved version in package.json, package-lock.json, Android versionName, Settings and the lyrics client identifier. Increase Android versionCode for every release. Version 3.0.0 uses code 3.
2. Build with Node, Java 21 and the Android SDK. Run `npm run build`, `npx cap copy android`, then `cd android && bash gradlew assembleRelease`. Resolve build errors before merging.
3. Align the unsigned APK with Android SDK zipalign and sign with apksigner using the existing MuMu release key. Keep the key and password outside Git and back them up privately. Verify the certificate against the previous release, confirm the package and version with aapt and check that the APK is not debuggable.
4. Merge into main and publish the matching tag vX.Y.Z with MuMu-X.Y.Z.apk and its SHA-256 file. Include concise feature notes, known limitations and upgrade instructions. Verify the published assets and tag. Never publish a debug build.

The stable signing identity starts at v3.0.0. Android rejects in-place updates from differently signed development builds. Preserve development data before switching. Release builds keep the existing application ID.

## GitHub updates from v3.1.0

Keep the public repository and exact stable tag and APK filenames above. Mark the release Latest after uploading the signed APK. The updater reads the GitHub asset digest, size and canonical URL, then checks the downloaded package ID, Android version name, increasing version code and signer against the installed app. Reuse the v3.0.0 signing identity for every release. Its certificate SHA-256 is `f6579bd2cd4a1410e8de2f1d22b6e4d5ac5088462d407c654e608498d3b0f097`.

The app checks on foreground entry with a one-hour cache and schedules a network-dependent Android job every six hours. Delivery depends on connectivity, Android battery policy and notification permission. Settings → About → Check for updates bypasses the hourly cache with a 15-second repeat limit. No GitHub token or MuMu login is required. Downloads start only on user request. Android 8 and later may ask users to allow MuMu as an installation source. Android prompts for confirmation.

For release validation, run `bash gradlew :app:testDebugUnitTest --tests com.example.app.ReleaseFeedTest` in android. On a test device with an older release-signed updater build, allow notifications and check that the update opens from both the notification and Settings. Cancel and retry, approve installation, confirm data is preserved and check that opening the updated app does not prompt again. Debug builds have a different signer. Do not uninstall a user's debug build to run this check.

Version 3.0.0 predates update checks. Users need a one-time manual installation of v3.1.0 or later from GitHub.
