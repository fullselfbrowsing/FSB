---
phase: 01-measurement-spike
reviewed: 2026-12-02T02:31:20Z
depth: deep
files_reviewed: 28
files_reviewed_list:
  - spike/.gitignore
  - spike/MEASUREMENTS.md
  - spike/README.md
  - spike/check.mjs
  - spike/fixtures/compose-with-tags.json
  - spike/fixtures/compose-without-tags.json
  - spike/fixtures/flutter-empty.json
  - spike/fixtures/game-empty.json
  - spike/fixtures/recyclerview-after.json
  - spike/fixtures/recyclerview-before.json
  - spike/fixtures/views.json
  - spike/harness.mjs
  - spike/page/index.html
  - spike/page/serve.mjs
  - spike/run.mjs
  - spike/serialized/compose-with-tags.a11y.json
  - spike/serialized/compose-without-tags.a11y.json
  - spike/serialized/flutter-empty.a11y.json
  - spike/serialized/game-empty.a11y.json
  - spike/serialized/recyclerview-after.a11y.json
  - spike/serialized/recyclerview-before.a11y.json
  - spike/serialized/views.a11y.json
  - spike/serialized/webview.a11y.json
  - spike/test/boundary.test.mjs
  - spike/test/expect-missing-harness.mjs
  - spike/test/measurements.test.mjs
  - spike/test/skeleton.test.mjs
findings:
  critical: 0
  warning: 4
  info: 0
  total: 4
status: findings
---

# Phase 01: Code Review Report

**Reviewed:** 2026-12-02T02:31:20Z
**Depth:** deep
**Files Reviewed:** 28
**Status:** findings

## Summary

Reviewed the spike harness, fixtures, serialized output, loopback page, boundary checker, and tests from commits `bffe696`, `e2cb9b5`, and `cd1b6b7`.

The current committed table is not stale. A fresh `SPIKE_SKIP_ADB=1` run into a temp root matched `spike/MEASUREMENTS.md` and all eight serialized files byte for byte. Token cells match `ceil(projection.length / 4)`. The RecyclerView Send key stays `21|com.example.list:id/send|android.widget.Button|send` at `e4` across the bounds change, and its hash is the sha256 of that four-field key. `s3cret-views` is only in the Views fixture and in tests that assert its absence. The contiguous accessibility-tool flag is absent under `spike/`. `android/` and `vendor/` do not exist, and the page binds `127.0.0.1` with no current outbound client.

The gates that are supposed to keep that true do not. Tests never read the committed table, the documented partial run replaces it, and `check.mjs` fails open on phone-home URLs and on some spike imports.

## Warnings

### WR-01: Tests pass while the committed table is wrong

**File:** `spike/test/measurements.test.mjs:67-74`
**Classification:** WARNING
**Issue:** The phase record is `spike/MEASUREMENTS.md` plus `spike/serialized/`. The tests never check those files. They regenerate into a temp `SPIKE_ROOT`, assert that copy, and only fingerprint the repo files to prove the test did not mutate them. `repoSerializedNames()` compares filenames, not contents. The token formula is checked only for the temp Views document (`measurements.test.mjs:145`), not for the committed files and not for the other seven rows. `skeleton.test.mjs:19-32` does the same for `MEASUREMENTS.md` and `views.a11y.json`.

A hand-edited committed table can change tokens, fidelity, `grammar_change`, or ref stability, and `node --test` still exits 0. Putting `s3cret-views` back into a committed serialized file also passes, because the secret assertion reads the temp tree. The attached-device branch in `probeDevices` is never executed either; every test sets `SPIKE_SKIP_ADB=1`.

This is not a claim that the table is wrong today. A temp regeneration matched it. The defect is that the green suite does not lock the artifact later phases will read.
**Fix:** After the temp run, compare the committed table's stable cells to the regenerated table, and compare each committed serialized document to the regenerated one. Allow only `fixture-local:{digits}` to differ. Assert every committed projection, not only Views.

```javascript
const committed = readFileSync(join(repoRoot, 'spike', 'MEASUREMENTS.md'), 'utf8');
const fresh = readFileSync(join(spikeRoot, 'MEASUREMENTS.md'), 'utf8');
const stable = (markdown) => markdown.replace(/fixture-local:\d+/g, 'fixture-local:N');
assert.equal(stable(committed), stable(fresh));
assert.equal(committed.includes('s3cret-views'), false);
for (const name of readdirSync(join(repoRoot, 'spike', 'serialized'))) {
  const committedDoc = JSON.parse(readFileSync(join(repoRoot, 'spike', 'serialized', name), 'utf8'));
  const freshDoc = JSON.parse(readFileSync(join(spikeRoot, 'serialized', name), 'utf8'));
  assert.deepEqual(committedDoc, freshDoc);
  assert.equal(committedDoc.tokens, Math.ceil(committedDoc.projection.length / 4));
  assert.equal(JSON.stringify(committedDoc).includes('s3cret-views'), false);
}
```

### WR-02: Documented partial run deletes the nine-row record

**File:** `spike/run.mjs:238-264`
**Classification:** WARNING
**Issue:** `node spike/run.mjs --fixture views` and `--fixture recyclerview` always rewrite `MEASUREMENTS.md` at `outputRoot()`. With `SPIKE_ROOT` unset, that is the committed file. A temp run of `--fixture views` produced only `Views, Pixel, Samsung`. The other six measurement rows are gone, while the other serialized files are left in place, so the record is both incomplete and inconsistent. `spike/README.md:9` documents that command next to the full run, with no warning. Combined with WR-01, running the README command and committing the result still leaves the tests green.
**Fix:** Do not shrink an existing full table unless the caller set `SPIKE_ROOT` or passed an explicit partial-write flag. Print the reason on stderr. Keep `--fixture` working for tests, which already set `SPIKE_ROOT`.

```javascript
const destination = join(root, 'MEASUREMENTS.md');
const shrinkingCommittedTable = root === spikeDir
  && requested
  && existsSync(destination)
  && /Compose-with-testTags/.test(readFileSync(destination, 'utf8'));
if (shrinkingCommittedTable) {
  process.stderr.write(
    'refusing to replace the nine-row table; set SPIKE_ROOT or run with no --fixture\n',
  );
  return 1;
}
```

### WR-03: Phone-home check treats a 127.0.0.1 prefix as loopback

**File:** `spike/check.mjs:42-46`
**Classification:** WARNING
**Issue:** `hasBadUrl` accepts any `http://` URL that starts with `http://127.0.0.1`. That is not a host check. Pointing `check.mjs --root` at a temp spike file containing `http://127.0.0.1.evil.example/collect` exited 0. The same happened for `http://127.0.0.1@evil.example/collect`, which is user `127.0.0.1` at host `evil.example`. `ws://evil.example/collect` also exited 0. No current spike file phones home; the gate that is supposed to keep it that way does not.
**Fix:** Parse the URL and compare the hostname. Keep any `https://` as a failure. Reject `ws://` and `wss://`.

```javascript
function hasBadUrl(text) {
  if (text.includes('https://') || /wss?:\/\//i.test(text)) return true;
  const urls = text.match(/http:\/\/[^\s'")\]]*/g) || [];
  return urls.some((raw) => {
    try {
      const url = new URL(raw);
      return url.hostname !== '127.0.0.1' || url.username !== '' || url.password !== '';
    } catch {
      return true;
    }
  });
}
```

### WR-04: Import scan skips symlinks and misses real Gradle imports

**File:** `spike/check.mjs:21-22`
**Classification:** WARNING
**Issue:** `listFiles` continues past symbolic links, so the file at the link is never read. A temp `android/Hidden.kt` symlink to a file containing `implementation(project(":spike"))` made `check.mjs` exit 0. The same walker is used for the forbidden-flag and URL scans, so a linked spike file can hide those too.

`hasSpikeImport` also misses forms the threat model has to catch. `implementation(project(path = ":spike"))` and `includeBuild("../spike")` both exited 0. The boundary test only plants a quoted `spike/harness.mjs` string, so these bypasses stay green. There is no product import in this repo today: `android/` and `vendor/` are absent, and a quoted `spike/` path still exits 1.
**Fix:** Follow a symlink to a file or directory, with a realpath set to avoid cycles. Accept a named `path` argument and `includeBuild`.

```javascript
const seen = new Set();
function listFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    let stat = entry;
    if (entry.isSymbolicLink()) {
      try {
        stat = statSync(path);
      } catch {
        continue;
      }
    }
    const real = realpathSync(path);
    if (seen.has(real)) continue;
    seen.add(real);
    if (stat.isDirectory()) files.push(...listFiles(path));
    else if (stat.isFile()) files.push(path);
  }
  return files;
}

function hasSpikeImport(text) {
  if (/['"`][^'"`]*spike\/[^'"`]*['"`]/.test(text)) return true;
  if (/project\s*\(\s*(?:path\s*=\s*)?['"]:spike['"]\s*\)/.test(text)) return true;
  if (/include(?:Build)?\s*\(?\s*['"][^'"]*spike[^'"]*['"]/.test(text)) return true;
  return false;
}
```

---

_Reviewed: 2026-12-02T02:31:20Z_
_Reviewer: the agent (gsd-code-reviewer)_
_Depth: deep_
