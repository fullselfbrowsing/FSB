# Releasing

A tag `android-v<version>` on `main` publishes a release, and phones that have FSB install it by themselves. GitHub Actions runs the unit tests, builds the APK, signs it with the release key and puts it on the [Releases page](https://github.com/fullselfbrowsing/FSB/releases?q=FSB+for+Android) as `fsb-for-android-v<version>.apk`. The workflow is [`android-app.yml`](../../.github/workflows/android-app.yml).

## Make a release

1. Set `appVersion` in `android/app/build.gradle.kts` and merge that to `main`. Android's own version number follows from it.
2. Tag that commit and push the tag:

   ```sh
   git fetch origin
   git tag android-v0.1.0 origin/main
   git push origin android-v0.1.0
   ```

3. Approve it. The run tests and builds the APK, then waits. Open the run under [Actions](https://github.com/fullselfbrowsing/FSB/actions/workflows/android-app.yml), choose **Review deployments**, tick `android-release`, then **Approve and deploy**. Only then is the APK signed and published. **Reject** publishes nothing, and so does leaving it for 30 days.
4. Once it is published, set the version, both addresses and the size in `showcase/angular/src/app/core/android/android-release.json`, which the website's download button reads. Then, in `showcase/angular`, run `node scripts/build-android-qr.mjs` for the QR code and `node scripts/build-crawler-files.mjs` for the sitemap, and merge it all to `main`. `node --test tests/showcase-android-page.test.js` fails while the QR code opens another file than the button.

Creating the release on GitHub's page with the same tag works too. The APK is attached to it once you have approved the run.

FSB looks for a newer release once a day and [installs it](phone-capabilities.md#updates), so most phones have a release within a day or two. That is why a tag alone publishes nothing: the `android-release` environment on GitHub has the owner as its required reviewer, set under **Settings**, **Environments**. To take a release back, delete it on GitHub, or make it a draft: a phone that has not installed it yet drops it the next time it looks. The others need a newer version, because Android does not go back to an older one.

The app finds its release by the tag, the APK's name and the version code, and takes it only when it is signed with the release key. Keep all four as they are.

The run stops before it builds anything if the tag and `appVersion` differ, or if the tagged commit is not on `main`.

## The voice model

**Listen to** in the app ([what it does](phone-capabilities.md#listen-to)) needs a model file that is not in this repository: nobody has said yet whether the licence of its code covers its weights ([the question to its authors](https://github.com/PalabraAI/redimnet2/issues/6)). GitHub builds the release from the repository, so a release has no such setting for now, and nothing else about it differs.

Before the first release with the model:

- The licence is settled, and the notice in the app (`assets/licenses/mit-redimnet.txt`) says what it asks for.
- The workflow gets the file, checks its SHA-256 and fails without it. Otherwise a run without the file publishes an app that lost the setting: whoever chose **Only me** is then told that this version can't tell voices apart, and voice hears nobody until they choose again.
- The owner has decided what a saved voice needs where the law treats it as biometric data.
- The [privacy policy](https://full-selfbrowsing.com/privacy#listen-to) that is live is the one with "Listening to one voice".

## Set up signing, once

Run this in your own terminal and choose a password. It needs `gh`, signed in as an admin of the repository, and a JDK.

```sh
bash android/scripts/setup-release-signing.sh
```

It makes the release key at `~/keys/fsb-release.p12` and stores a copy, its password and its certificate's fingerprint in the repository's `android-release` environment. Only a run for an `android-v*` tag may use that environment. The script does not add a required reviewer. Add one on GitHub under **Settings**, **Environments**, `android-release`; running the script again keeps it.

**Back up the key file and its password.** GitHub cannot give them back. Android installs an update only when it is signed with the same key, so without them no phone that has the app can update it.

The script prints the certificate's SHA-256. Google's Android Developer Console asks for it when you register `com.fullselfbrowsing.phone`. The console does not have to be done before a release.

To release from another repository, give it the same key: `bash android/scripts/setup-release-signing.sh --repo OWNER/NAME`.

## When a run fails

- **GitHub has no release key yet:** run the setup script, then choose **Re-run failed jobs** on the run. The tag can stay.
- **The tag does not match, or is not on `main`:** delete the tag with `git push origin --delete android-v0.1.0` and `git tag -d android-v0.1.0`, fix the cause, and tag again.
- **The APK is not signed with the release certificate:** the key on GitHub is not the one the fingerprint belongs to. Nothing was published. Run the setup script again with the right key.

## Installing over a build of your own

A build from `./gradlew` is signed with your computer's debug key, so Android refuses to install a release over it, and it has no Updates page. Uninstall it first. That deletes the app's vault, pairing and recordings, so export the vault before you do.

An internal build called 0.2.0 has to be uninstalled too, even one signed with the release key. Android does not install 0.1.0 over a higher version, and that build's own updates wait for a version above 0.2.0.
