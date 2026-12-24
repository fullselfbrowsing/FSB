import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// Upstream's Chrome helper installs from its own copy of this package. It
// refuses a package whose dependencies are not all bundled, with
// `invalid-source-package`. `parsePackageSnapshot` in
// src/native-host-install/runtime.ts compares package.json's `dependencies`
// and `bundleDependencies` with native-host/runtime-integrity.json.
//
// Upstream holds the package to that contract in
// tests/mcp-native-host-packaging.test.js at the FSB repository root. That
// folder is not vendored, so this file does the same check here. The phone
// work adds one dependency, `qrcode`, for the pairing QR.
//
// Run with FSB_WRITE_RUNTIME_INTEGRITY=1 to write the receipt derived from
// the lock instead of comparing it. A re-vendor needs this, because upstream's
// file lists only upstream's dependencies.

type LockEntry = {
  version?: string;
  integrity?: string;
  dev?: boolean;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  bundleDependencies?: string[];
};

type Lock = { packages: Record<string, LockEntry> };

type Manifest = {
  name: string;
  version: string;
  dependencies: Record<string, string>;
  bundleDependencies?: string[];
};

type ProductionPackage = { path: string; name: string; version: string; integrity: string };

const manifestUrl = new URL('../package.json', import.meta.url);
const lockUrl = new URL('../package-lock.json', import.meta.url);
const integrityUrl = new URL('../native-host/runtime-integrity.json', import.meta.url);

const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8')) as Manifest;
const lockBytes = readFileSync(lockUrl);
const lock = JSON.parse(lockBytes.toString('utf8')) as Lock;

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

// The three helpers below derive the production closure the way upstream's
// packaging test does, so the receipt written here is the one upstream's own
// check would expect.
function dependencyNameFromLockPath(lockPath: string): string {
  const match = lockPath.match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/);
  assert.ok(match, `cannot derive package name from lock path: ${lockPath}`);
  return match[1];
}

function resolveLockedDependencyPath(fromPackagePath: string, dependencyName: string): string {
  let current = fromPackagePath;
  while (true) {
    const candidate = current
      ? `${current}/node_modules/${dependencyName}`
      : `node_modules/${dependencyName}`;
    if (lock.packages[candidate]) return candidate;
    if (!current) break;
    const parentNodeModules = current.lastIndexOf('/node_modules/');
    current = parentNodeModules === -1 ? '' : current.slice(0, parentNodeModules);
  }
  throw new Error(`lock does not resolve ${dependencyName} from ${fromPackagePath || '<root>'}`);
}

function deriveProductionClosure(): ProductionPackage[] {
  const root = lock.packages[''];
  const queue = Object.keys(root.dependencies ?? {})
    .sort()
    .map((name) => resolveLockedDependencyPath('', name));
  const seen = new Set<string>();

  while (queue.length > 0) {
    const lockPath = queue.shift() as string;
    if (seen.has(lockPath)) continue;
    seen.add(lockPath);
    const entry = lock.packages[lockPath];
    assert.notEqual(entry.dev, true, `dev-only package entered production closure: ${lockPath}`);
    const dependencies = new Set([
      ...Object.keys(entry.dependencies ?? {}),
      ...Object.keys(entry.optionalDependencies ?? {}),
    ]);
    for (const name of [...dependencies].sort()) {
      queue.push(resolveLockedDependencyPath(lockPath, name));
    }
  }

  return [...seen].sort().map((lockPath) => {
    const entry = lock.packages[lockPath];
    assert.match(entry.version ?? '', /^\d+\.\d+\.\d+(?:[-+].+)?$/);
    assert.match(entry.integrity ?? '', /^sha512-/);
    return {
      path: lockPath,
      name: dependencyNameFromLockPath(lockPath),
      version: entry.version as string,
      integrity: entry.integrity as string,
    };
  });
}

function deriveReceipt() {
  const bundled = manifest.bundleDependencies ?? [];
  return {
    schema: 1,
    packageName: manifest.name,
    packageVersion: manifest.version,
    lockSha256: sha256(lockBytes),
    directDependencies: bundled.map((name) => ({ name, version: manifest.dependencies[name] })),
    bundleDependencies: [...bundled],
    productionPackages: deriveProductionClosure(),
  };
}

describe('the package the Chrome helper installs from', () => {
  test('bundles every dependency, in sorted order, at an exact version', () => {
    assert.deepEqual(manifest.bundleDependencies, Object.keys(manifest.dependencies).sort());
    for (const [name, version] of Object.entries(manifest.dependencies)) {
      assert.match(version, /^\d+\.\d+\.\d+$/, `${name} is not pinned to an exact version`);
    }
  });

  test('has a lock whose root lists the same dependencies and bundle', () => {
    const root = lock.packages[''];
    assert.deepEqual(root.dependencies, manifest.dependencies);
    assert.deepEqual(root.bundleDependencies, manifest.bundleDependencies);
  });

  test('carries the integrity receipt the lock derives', () => {
    const derived = deriveReceipt();
    if (process.env.FSB_WRITE_RUNTIME_INTEGRITY === '1') {
      writeFileSync(integrityUrl, JSON.stringify(derived, null, 2) + '\n');
      return;
    }
    assert.deepEqual(JSON.parse(readFileSync(integrityUrl, 'utf8')), derived);
  });

  test('ships the pairing QR library and its PNG encoder in the helper copy', () => {
    const receipt = JSON.parse(readFileSync(integrityUrl, 'utf8')) as {
      productionPackages: ProductionPackage[];
    };
    const shipped = receipt.productionPackages.map((entry) => entry.name);
    assert.ok(shipped.includes('qrcode'), 'qrcode is not in the helper copy');
    assert.ok(shipped.includes('pngjs'), 'pngjs is not in the helper copy');
  });
});
