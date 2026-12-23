# Releasing

A tag `android-v<version>` on `main` publishes a release. GitHub Actions runs the unit tests, builds the APK, signs it with the release key and puts it on the [Releases page](https://github.com/fullselfbrowsing/FSB-for-Android/releases) as `fsb-for-android-v<version>.apk`. The workflow is [`android-app.yml`](../.github/workflows/android-app.yml).

## Make a release

1. Set `appVersion` in `android/app/build.gradle.kts` and merge that to `main`. Android's own version number follows from it.
2. Tag that commit and push the tag:

   ```sh
   git fetch origin
   git tag android-v0.1.0 origin/main
   git push origin android-v0.1.0
   ```

Creating the release on GitHub's page with the same tag works too. The APK is attached to it when the build is done.

The run stops before it builds anything if the tag and `appVersion` differ, or if the tagged commit is not on `main`.

## Set up signing, once

Run this in your own terminal and choose a password. It needs `gh`, signed in as an admin of the repository, and a JDK.

```sh
bash scripts/setup-release-signing.sh
```

It makes the release key at `~/keys/fsb-release.p12` and stores a copy, its password and its certificate's fingerprint in the repository's `android-release` environment. Only a run for an `android-v*` tag may use that environment.

**Back up the key file and its password.** GitHub cannot give them back. Android installs an update only when it is signed with the same key, so without them nobody who has the app can update it.

The script prints the certificate's SHA-256. Google's Android Developer Console asks for it when you register `com.fullselfbrowsing.phone`. The console does not have to be done before a release.

To release from another repository, give it the same key: `bash scripts/setup-release-signing.sh --repo OWNER/NAME`.

## When a run fails

- **GitHub has no release key yet:** run the setup script, then choose **Re-run failed jobs** on the run. The tag can stay.
- **The tag does not match, or is not on `main`:** delete the tag with `git push origin --delete android-v0.1.0` and `git tag -d android-v0.1.0`, fix the cause, and tag again.
- **The APK is not signed with the release certificate:** the key on GitHub is not the one the fingerprint belongs to. Nothing was published. Run the setup script again with the right key.

## Installing over a build of your own

A build from `./gradlew` is signed with your computer's debug key, so Android refuses to install a release over it. Uninstall it first. That deletes the app's vault, pairing and recordings, so export the vault before you do.
