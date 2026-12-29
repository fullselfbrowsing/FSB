import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const child = spawnSync(process.execPath, ['--test', 'spike/test/skeleton.test.mjs'], {
  cwd: repoRoot,
  encoding: 'utf8',
});

if (child.error) {
  process.stderr.write(`${child.error.message}\n`);
  process.exit(1);
}

const output = `${child.stdout || ''}\n${child.stderr || ''}`;
if (/SyntaxError/.test(output)) {
  process.stderr.write(output);
  process.exit(1);
}

if (child.status === 0) {
  process.stderr.write('skeleton test passed unexpectedly\n');
  process.exit(1);
}

const missingHarness = /Cannot find module|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND/.test(output)
  && /spike\/run\.mjs/.test(output);
if (missingHarness) {
  process.exit(0);
}

process.stderr.write(output);
process.exit(1);
