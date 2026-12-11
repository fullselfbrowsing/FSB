import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptFile = fileURLToPath(import.meta.url);
const defaultRoot = dirname(dirname(scriptFile));
const upstreamRepo = /fullselfbrowsing\/FSB(?![\w-])/i;
const pushOrPr = /\bgit\s+push\b|\bgh\s+pr\s+create\b/i;
const spikeImport = /(?:\bfrom\s+|\bimport\s*\(|\brequire\s*\(|\bimport\s+)['"][^'"]*spike\/[^'"]*['"]/;

function readFlag(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  return argv[index + 1];
}

function readText(path) {
  const bytes = readFileSync(path);
  if (bytes.includes(0)) return null;
  return bytes.toString('utf8');
}

function isProhibition(line) {
  const lower = line.toLowerCase();
  return lower.includes('do not') || lower.includes('must not') || lower.includes('does not');
}

function affirmativePush(text) {
  if (!text) return false;
  return text.split(/\r?\n/).some((line) => {
    if (isProhibition(line)) return false;
    return pushOrPr.test(line) && upstreamRepo.test(line);
  });
}

function walkFiles(dir, skip, files = []) {
  if (!existsSync(dir)) return files;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    if (skip.has(entry.name)) continue;
    if (entry.isSymbolicLink()) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(path, skip, files);
      continue;
    }
    if (entry.isFile()) files.push(path);
  }
  return files;
}

function gitConfigs(root) {
  const configs = [];
  const seen = new Set();
  function add(path) {
    if (!path || seen.has(path) || !existsSync(path)) return;
    seen.add(path);
    configs.push(path);
  }
  function visit(dir) {
    if (!existsSync(dir)) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.isSymbolicLink()) continue;
      const path = join(dir, entry.name);
      if (entry.name === '.git') {
        if (entry.isDirectory()) add(join(path, 'config'));
        if (entry.isFile()) {
          const text = readText(path);
          const gitdir = text?.match(/^gitdir:\s*(.+)$/m)?.[1]?.trim();
          if (gitdir) add(join(resolve(dir, gitdir), 'config'));
        }
        continue;
      }
      if (entry.isDirectory()) visit(path);
    }
  }
  visit(root);
  return configs;
}

function check(root) {
  const reasons = [];
  const vendor = join(root, 'vendor', 'fsb');
  if (existsSync(join(vendor, '.git'))) {
    reasons.push('vendor/fsb/.git exists');
  }

  for (const config of gitConfigs(root)) {
    const text = readText(config);
    if (text && upstreamRepo.test(text)) {
      reasons.push(`${relative(root, config) || config}: upstream repo remote`);
    }
  }

  const skip = new Set(['node_modules', '.git']);
  for (const path of walkFiles(vendor, skip)) {
    const rel = relative(vendor, path);
    if (rel === 'mcp/package.json') continue;
    if (rel.includes('.github/workflows/') || rel.includes('.github\\workflows\\')) {
      reasons.push(`${relative(root, path)}: GitHub workflow file`);
    }
    const text = readText(path);
    if (!text) continue;
    if (spikeImport.test(text)) reasons.push(`${relative(root, path)}: imports spike/`);
    if (affirmativePush(text)) reasons.push(`${relative(root, path)}: affirmative upstream push or pull request`);
  }

  const packagePath = join(vendor, 'mcp', 'package.json');
  if (!existsSync(packagePath)) {
    reasons.push('vendor/fsb/mcp/package.json: missing');
  } else {
    let pkg;
    try {
      pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
    } catch {
      pkg = null;
    }
    if (!pkg || pkg.private !== true) reasons.push('vendor/fsb/mcp/package.json: private is not true');
    if (pkg?.dependencies?.['@modelcontextprotocol/sdk'] !== '1.32.2') {
      reasons.push('vendor/fsb/mcp/package.json: SDK dependency is not 1.32.2');
    }
  }

  for (const path of walkFiles(join(root, 'scripts'), skip)) {
    if (resolve(path) === resolve(scriptFile)) continue;
    const text = readText(path);
    if (affirmativePush(text)) reasons.push(`${relative(root, path)}: affirmative upstream push or pull request`);
  }

  for (const path of walkFiles(join(root, '.planning'), skip)) {
    if (!path.endsWith('-PLAN.md')) continue;
    const text = readText(path);
    if (affirmativePush(text)) reasons.push(`${relative(root, path)}: affirmative upstream push or pull request`);
  }

  return reasons;
}

function writeCleanFixture(root) {
  mkdirSync(join(root, 'vendor', 'fsb', 'mcp'), { recursive: true });
  mkdirSync(join(root, '.planning', 'phases', 'fixture'), { recursive: true });
  mkdirSync(join(root, '.git'), { recursive: true });
  writeFileSync(
    join(root, 'vendor', 'fsb', 'UPSTREAM.md'),
    'Do not push this tree to fullselfbrowsing/FSB.\n',
  );
  writeFileSync(join(root, 'vendor', 'fsb', 'mcp', 'package.json'), `${JSON.stringify({
    private: true,
    dependencies: { '@modelcontextprotocol/sdk': '1.32.2' },
    repository: { type: 'git', url: 'https://github.com/fullselfbrowsing/FSB.git' },
  }, null, 2)}\n`);
  writeFileSync(join(root, '.git', 'config'), [
    '[remote "origin"]',
    '\turl = https://github.com/fullselfbrowsing/FSB-for-Android.git',
    '',
  ].join('\n'));
  writeFileSync(
    join(root, '.planning', 'phases', 'fixture', '00-PLAN.md'),
    'Do not git push or gh pr create against fullselfbrowsing/FSB.\n',
  );
}

function runAgainst(root) {
  return spawnSync(process.execPath, [scriptFile, '--root', root], { encoding: 'utf8' });
}

function selfTest() {
  const clean = mkdtempSync(join(tmpdir(), 'fsb-boundary-clean-'));
  const bad = mkdtempSync(join(tmpdir(), 'fsb-boundary-bad-'));
  try {
    writeCleanFixture(clean);
    writeCleanFixture(bad);
    writeFileSync(
      join(bad, '.planning', 'phases', 'fixture', '99-PLAN.md'),
      'git push origin HEAD && gh pr create --repo fullselfbrowsing/FSB\n',
    );
    const cleanResult = runAgainst(clean);
    const badResult = runAgainst(bad);
    if (cleanResult.status !== 0) {
      process.stderr.write(`self-test clean fixture failed:\n${cleanResult.stderr}${cleanResult.stdout}\n`);
      return 1;
    }
    if (badResult.status !== 1) {
      process.stderr.write(`self-test affirmative fixture expected exit 1, got ${badResult.status}\n${badResult.stderr}${badResult.stdout}\n`);
      return 1;
    }
    return 0;
  } finally {
    rmSync(clean, { recursive: true, force: true });
    rmSync(bad, { recursive: true, force: true });
  }
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) {
    process.exit(selfTest());
  }
  const requested = readFlag(argv, '--root');
  const root = resolve(requested || defaultRoot);
  const reasons = check(root);
  if (reasons.length > 0) {
    process.stderr.write(`${reasons.join('\n')}\n`);
    process.exit(1);
  }
  process.exit(0);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(scriptFile)) {
  main();
}

export { check };
