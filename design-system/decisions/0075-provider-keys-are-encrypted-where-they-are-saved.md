# 0075. Provider keys are encrypted where they are saved

- Status: Accepted
- Date: 2026-12-26

## Context and problem statement

The privacy policy and the answers in the Chrome Web Store said that FSB encrypts the API keys of a person's AI providers. The extension did not. Up to 1.0.0 every version saved them as readable text in `chrome.storage.local`, which the browser keeps in files of the user's profile. No key was logged, shown to an agent or sent anywhere but to its own provider, but whoever got at those files had the keys. Chrome asks for [strong encryption such as AES](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) of the personal data an extension stores.

The Android app already encrypts its OpenRouter key with a key the phone holds.

## Considered options

1. Encrypt each key with one random key that cannot be exported, kept in the extension's own IndexedDB.
2. Encrypt them under a PIN, as the FSB vault does with logins and cards.
3. Keep them in memory only and ask for them after each browser start.
4. Leave them readable and correct the policy.

## Decision outcome

Chosen option: 1, by the owner, in 1.1.0. Options 2 and 3 protect more, but no task could start and the mic could not listen before somebody typed something, after every browser start. Option 4 is honest and leaves the keys as they were.

## Consequences

- **Nobody has to do anything.** The update encrypts the saved keys, and each browser start looks again in case that did not finish. The settings show a key as before.
- **One module seals and opens** ([`provider-keys.js`](../../extension/utils/provider-keys.js)): AES-256-GCM, with the field's name bound to each key. A task, the mic and the settings form open the key they need when they need it. A test lists every file that handles a key, so a new one has to go through the module.
- **An empty field still means "no key".** What only asks whether a key is set, such as the free trial's default or the agents' `settings` tool, needs nothing from the module.
- **What it does not stop.** The key that opens the others is in the same browser profile. A program that runs as the user, or a copy of the whole profile, has both. The policy says so.
- **A key that no longer opens counts as missing.** FSB asks for it again. A task does not move to the free trial by itself, and saving other settings leaves the field alone.
- **Never readable by accident.** A key that cannot be encrypted is not saved, and the page says so. The readable copy of an earlier version goes only after its encrypted one has opened.
- **An old copy can linger.** The browser cleans up its files in its own time, so the readable text can stay in them for a while after the update. Whoever is worried about it makes a new key at the provider.
- **No way back.** An earlier version cannot read an encrypted key. After a return to one, the keys have to be entered again.
- **Safari runs the same code.** A browser that cannot store a key object keeps its bytes instead.
- **Web pages cannot reach the storage.** A browser lets an extension's scripts on a web page read `chrome.storage.local` unless told otherwise, so a page that took over its own process could have asked for all of it. The worker closes it at each start ([`page-settings-host.js`](../../extension/utils/page-settings-host.js)). FSB's page scripts get the three settings they use from the worker, hear of a change from it, and can save one thing, where the pill was dragged to ([`page-settings.js`](../../extension/content/page-settings.js)). A test fails when a script that FSB puts on pages reaches for the storage itself. Where a browser cannot close it, the keys are still encrypted; the settings and the history are as open as before.
- **An agent cannot upload the profile.** `upload_file` refuses the profile folders of the browsers FSB knows, and the folders where a Chromium profile kept elsewhere stores its extensions' data ([`upload-path-denylist.js`](../../extension/utils/upload-path-denylist.js)).

## Evidence

[Control panel](../surfaces/control-panel.md) · [Onboarding](../surfaces/onboarding.md) · [`provider-keys.js`](../../extension/utils/provider-keys.js) `open`, `seal`, `convert` · [`background.js`](../../extension/background.js) `encryptSavedProviderKeys` · [`loop-provider.js`](../../extension/ai/loop-provider.js) `loadSettings`, `missingKey` · [`voice-session.js`](../../extension/utils/voice-session.js) `openKey` · [`options.js`](../../extension/ui/options.js) `loadSettings`, `saveSettings`, `unopenedKeys` · [`onboarding.js`](../../extension/ui/onboarding.js) `validateAndContinue` · [provider-keys.test.js](../../tests/provider-keys.test.js) · [page-settings.test.js](../../tests/page-settings.test.js) · [upload-path-denylist.test.js](../../tests/upload-path-denylist.test.js)
