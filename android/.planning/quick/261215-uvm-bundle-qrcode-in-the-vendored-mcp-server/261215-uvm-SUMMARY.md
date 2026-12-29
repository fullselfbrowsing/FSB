---
quick_id: 261215-uvm
status: complete
date: 2026-12-15
commits:
  - 9d40f35
  - 67a5bb2
---

# Quick Task 261215-uvm: Bundle qrcode in the vendored MCP server so the Chrome helper installs from this build

The Chrome helper now installs from a build of this branch. Before this task, `install --native-host` refused every such build with `invalid-source-package`. The cause was `qrcode`, the one dependency the phone work adds, which was not bundled. The planning and edits were done inline, with no spawned agents, in a scratch worktree that reached this branch as a fast-forward.

## How it was found

The owner asked to install this branch's server globally on their Mac. The global install worked. Installing the Chrome helper from it did not:

```
Native messaging host was not changed: invalid-source-package
```

- `parsePackageSnapshot` in `src/native-host-install/runtime.ts` returns null in two cases:
  - `bundleDependencies` and `dependencies` differ in length;
  - either differs from `native-host/runtime-integrity.json`.
- Phase 2 (`7dcde5e`) added `qrcode` 1.5.4 to `dependencies` only. The bundle list and the integrity file still held upstream's six entries.
- Nothing in `vendor/fsb/mcp/test` checked this contract. Upstream checks it in `tests/mcp-native-host-packaging.test.js` at the FSB root, which is not vendored.
- The same gap made `npm install -g` fetch `qrcode` and its 28 dependencies from the registry instead of from the tarball.

## What changed

| Commit | Change | Files |
|--------|--------|-------|
| 9d40f35 | The fix, detailed below. | `vendor/fsb/mcp/package.json`, `package-lock.json`, `native-host/runtime-integrity.json` |
| 67a5bb2 | A test of the packaging contract, using upstream's derivation. `FSB_WRITE_RUNTIME_INTEGRITY=1` writes the derived receipt. | `vendor/fsb/mcp/test/phone-packaging.test.ts`, new |

The fix in 9d40f35:
- `qrcode` joins `bundleDependencies`.
- `npm install --package-lock-only` records the same list in the lock root. It marks `qrcode` and its 28 dependencies `inBundle`. No version, integrity or entry changed.
- `runtime-integrity.json` is regenerated with a new lock hash, seven bundled dependencies and 124 production packages. Upstream's 95 entries are unchanged.

The derivation was checked against upstream first, on upstream's own `package.json`, lock and integrity file at `83b9b3ba`:
- The test passes its three contract checks.
- The `qrcode` check fails there, as it should: upstream has no `qrcode`.
- Write mode reproduces upstream's `runtime-integrity.json` byte for byte (22,247 bytes).

## Checks

- **New test:** before 9d40f35 it fails in three places: the bundle list, the integrity receipt, and `qrcode` in the helper copy. After 9d40f35 it passes.
- **Build** (`npm run build --prefix vendor/fsb/mcp`): exit 0. The build changed no tracked file.
- **Vendored suite:** 438 of 438, which is 434 plus the four new tests. None failed, was cancelled or was skipped.
- **Relay suite:** 34 of 34.
- **Repo boundary:** `node scripts/check-repo-boundary.mjs` and its `--self-test`: exit 0.
- **Forbidden scan:** `node android/check-forbidden.mjs` is clean (10 needles).
- **Audit:** `npm audit --omit=dev` shows the same three advisories before and after the fix.
  - They are `@hono/node-server` through the SDK, and `zod` below 4.6.6. All three come from upstream's pins.
  - The bundled `qrcode` closure adds none.
- **Pack:** `npm pack` gives a 4.4 MB tarball with 124 bundled packages, including `qrcode`, `pngjs`, `yargs` and `dijkstrajs`.
- **Helper install:** on the owner's Mac, with the tarball installed globally, `install --native-host --browser chrome` installs the helper.
  - The helper's runtime copy has a `build/` and integrity file identical to this branch's.
  - The global folder holds exactly the 124 bundled packages.
- **Gradle:** not run. No Android file changed.

## Open

- A re-vendor brings back upstream's `runtime-integrity.json` and bundle list without `qrcode`. The new test then fails until two things are done:
  - `qrcode` is added back to `bundleDependencies`, followed by `npm install --package-lock-only`;
  - `FSB_WRITE_RUNTIME_INTEGRITY=1` regenerates the file.
- The helper installer keeps an installed helper of the same version. A build with the same version number replaces it only after `uninstall --native-host`. Phase 10 recorded this as a known limit.
- Not run: Chrome waking the helper, a real MCP client against the new build, or a phone.
