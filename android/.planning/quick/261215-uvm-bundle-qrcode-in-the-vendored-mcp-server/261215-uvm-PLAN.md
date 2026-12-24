---
quick_id: 261215-uvm
mode: quick
type: execute
autonomous: true
files_modified:
  - vendor/fsb/mcp/package.json
  - vendor/fsb/mcp/package-lock.json
  - vendor/fsb/mcp/native-host/runtime-integrity.json
  - vendor/fsb/mcp/test/phone-packaging.test.ts
---

# Quick Task 261215-uvm: Bundle qrcode in the vendored MCP server so the Chrome helper installs from this build

The owner asked to uninstall FSB's MCP server everywhere on this Mac and install this branch's server globally. The global install from a packed build of `vendor/fsb/mcp` worked. Installing the Chrome helper from that build did not:

```
fsb-mcp-server install --native-host --browser chrome --extension-id <the owner's id>
Native messaging host was not changed: invalid-source-package
```

The helper is the native messaging host Chrome starts to wake a local `serve` daemon. It runs from its own copy of the package under `~/.fsb/native-host/runtime/package`.

## Cause

- Upstream's helper installer only accepts a package whose dependencies are all bundled.
  - `parsePackageSnapshot` in `src/native-host-install/runtime.ts` returns null when `bundleDependencies` and `dependencies` differ in length.
  - It also returns null when either differs from the lists in `native-host/runtime-integrity.json`.
  - A null snapshot is refused as `invalid-source-package`.
- Phase 2 (commit `7dcde5e`) added `qrcode` 1.5.4 to `dependencies` for the pairing QR, and nowhere else.
  - The bundle list and the integrity file are still upstream's six entries, against seven dependencies.
- So the Chrome helper cannot be installed from any build of this branch since the move to upstream's helper (Phase 10, 0.95.0).
- Nothing caught it:
  - nothing in `vendor/fsb/mcp/test` checks the packaging contract;
  - upstream checks it in `tests/mcp-native-host-packaging.test.js` at the FSB repository root, which is not vendored.
- A side effect: `npm install -g` of this build fetched `qrcode` and its dependencies (about 30 packages) from the registry. Every other dependency comes from the tarball.

## Task 1: Bundle qrcode

**Files:** `vendor/fsb/mcp/package.json`, `vendor/fsb/mcp/package-lock.json`, `vendor/fsb/mcp/native-host/runtime-integrity.json`

**Action:**
- Add `qrcode` to `bundleDependencies`, keeping the list sorted (after `@modelcontextprotocol/sdk`).
- Run `npm install --package-lock-only`.
  - The lock's root entry then records the same bundle list.
  - npm marks `qrcode` and its dependencies `inBundle`, as it does for upstream's six.
  - No version changes. `qrcode` and its dependencies are already in the lock.
- Regenerate `runtime-integrity.json` with the rule upstream's packaging test asserts:
  - `lockSha256` is the SHA-256 of `package-lock.json`;
  - `directDependencies` and `bundleDependencies` come from the bundle list;
  - `productionPackages` is the lock's production closure: breadth first from the root's dependencies, following `dependencies` and `optionalDependencies`, sorted by lock path, each entry with path, name, version and integrity.

**Verify:**
- `package.json`, the lock root and the integrity file list the same seven names.
- Upstream's six entries in `productionPackages` are unchanged. The new entries are `qrcode` and its closure.

## Task 2: A packaging test

**File:** `vendor/fsb/mcp/test/phone-packaging.test.ts`, new

**Action:** a `node:test` file that holds this package to the contract upstream's root test holds it to:
- every dependency is bundled, and the bundle list is sorted;
- the lock root's dependencies and bundle list equal `package.json`'s;
- the integrity file equals the receipt derived from the lock, with the same derivation as upstream's test;
- `qrcode` and `pngjs` are in `productionPackages`, so the pairing QR's dependencies reach the helper's runtime copy.

Setting `FSB_WRITE_RUNTIME_INTEGRITY=1` writes the derived receipt instead of comparing it. The next re-vendor needs this: upstream's integrity file will again list only upstream's dependencies.

**Verify:** the test fails on the pre-fix tree and passes after Task 1.

## Checks

- `npm run build --prefix vendor/fsb/mcp`.
- The vendored suite, the relay suite, `scripts/check-repo-boundary.mjs` with `--self-test`, and `android/check-forbidden.mjs`.
- `npm pack`:
  - the tarball bundles `qrcode` and its closure;
  - a global install of it fetches nothing from the registry.
- After the fast-forward, as part of the owner's install: `install --native-host --browser chrome` from the global build installs the helper, and its runtime copy matches this build.

No Android file changes, so Gradle is not run.
