import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const spikeFile = fileURLToPath(import.meta.url);
const repoRoot = dirname(dirname(spikeFile));
const forbidden = 'isAccessibility' + 'Tool';
const upstreamRepo = /fullselfbrowsing\/FSB(?![\w-])/;

function readFlag(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  return argv[index + 1];
}

function listFiles(dir, seen = new Set()) {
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
    let real;
    try {
      real = realpathSync(path);
    } catch {
      continue;
    }
    if (seen.has(real)) continue;
    seen.add(real);
    if (stat.isDirectory()) {
      files.push(...listFiles(path, seen));
      continue;
    }
    if (stat.isFile()) files.push(path);
  }
  return files;
}

function readText(path) {
  return readFileSync(path, 'utf8');
}

function hasSpikeImport(text) {
  if (/['"`][^'"`]*spike\/[^'"`]*['"`]/.test(text)) return true;
  if (/project\s*\(\s*(?:path\s*=\s*)?['"]:spike['"]\s*\)/.test(text)) return true;
  if (/include(?:Build)?\s*\(?\s*['"][^'"]*spike[^'"]*['"]/.test(text)) return true;
  return false;
}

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

function spikeSources(root) {
  const spikeDir = join(root, 'spike');
  if (!existsSync(spikeDir)) return [];
  return listFiles(spikeDir).filter((path) => {
    const rel = relative(spikeDir, path);
    if (rel === 'check.mjs') return false;
    if (rel === 'test' || rel.startsWith('test/')) return false;
    return true;
  });
}

export function check(root) {
  const reasons = [];
  for (const dir of [join(root, 'android'), join(root, 'vendor', 'fsb')]) {
    if (!existsSync(dir)) continue;
    for (const path of listFiles(dir)) {
      let text = '';
      try {
        text = readText(path);
      } catch (error) {
        reasons.push(`${path}: unreadable (${error.message})`);
        continue;
      }
      if (hasSpikeImport(text)) {
        reasons.push(`${path}: imports spike`);
      }
    }
  }

  for (const path of spikeSources(root)) {
    let text = '';
    try {
      text = readText(path);
    } catch (error) {
      reasons.push(`${path}: unreadable (${error.message})`);
      continue;
    }
    if (text.includes(forbidden)) reasons.push(`${path}: forbidden flag`);
    if (hasBadUrl(text)) reasons.push(`${path}: outbound url`);
  }

  const gitConfig = join(root, '.git', 'config');
  if (existsSync(gitConfig) && statSync(gitConfig).isFile()) {
    const text = readText(gitConfig);
    if (upstreamRepo.test(text)) reasons.push('.git/config: upstream repo remote');
  }
  return reasons;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

if (isDirectRun()) {
  const requested = readFlag(process.argv, '--root');
  const root = resolve(requested || repoRoot);
  const reasons = check(root);
  if (reasons.length > 0) {
    process.stderr.write(`${reasons.join('\n')}\n`);
    process.exit(1);
  }
  process.exit(0);
}
