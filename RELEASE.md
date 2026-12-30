# MuMu Android releases

After each successful feature, publish a stable GitHub Release from the tested commit on main. Keep development on feature branches. Use the configured maintainer identity and never force-push or replace a published tag.

1. Review the diff, confirm the feature works and check for backend dependencies. Bump the semantic version in package.json, package-lock.json, Android versionName, Settings and the lyrics client identifier. Increase Android versionCode for every release. Version 3.0.0 uses code 3.
2. Build with Node, Java 21 and the Android SDK. Run `npm run build`, `npx cap copy android`, then `cd android && bash gradlew assembleRelease`. Resolve build errors before merging.
3. Align the unsigned APK with Android SDK zipalign and sign with apksigner using the existing MuMu release key. Keep the key and password outside Git and back them up privately. Verify the certificate against the previous release, confirm the package and version with aapt and check that the APK is not debuggable.
4. Merge into main and publish the matching tag vX.Y.Z with MuMu-X.Y.Z.apk and its SHA-256 file. Include concise feature notes, known limitations and upgrade instructions. Verify the published assets and tag. Never publish a debug build.

The stable signing identity starts at v3.0.0. Android rejects in-place updates from differently signed development builds. Preserve development data before switching. Release builds keep the existing application ID.
