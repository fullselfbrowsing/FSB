// The import ban (D-33): nothing under ios/ outside spike/ may name the spike, and the spike may not hold a team id,
// a device identifier or an emoji. Exit 0 when that holds, 1 with one line per file when it does not, 2 for a wrong call.
//   node spike/check.mjs [--root <folder>]
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { holdsIdentifier } from './harness/results.mjs';

const SPIKE = 'spike';
/** An emoji, in a file that a person or a program reads. macOS's own grep cannot look for one. */
const EMOJI = /[\u2600-\u27bf\u{1f000}-\u{1faff}]/u;
const WRITTEN = /\.(?:mjs|swift|json|md)$/;
/** In quotes: the folder at the start of a word with anything below it, or at the end of a path. */
const QUOTED_PATH = /(["'`])(?:(?:[^"'`\n]*[^\w"'`\n-])?spike\/[^"'`\n]*|(?:[^"'`\n]*\/)?spike)\1/;
/** Without quotes, as in a shell script: a folder or file of the spike. */
const BARE_PATH = /(?<![\w-])spike\/(?:harness|Runner|App|results|test|check|FSBSpike)\b/;
const IMPORT = /\bimport\s+(?:(?:class|struct|enum|protocol|typealias|func|let|var)\s+)?FSBSpike(?:Runner)?\b/;
/** The project, or a path in the settings of another one. */
const PROJECT = /FSBSpike\.xcodeproj|\bpath\s*=\s*["']?(?:\.{1,2}\/)*spike\b|=\s*["']?(?:(?:\.{1,2}\/)+spike\b|spike\/)/;
/** Xcode writes the first name in build settings, with a condition in brackets if need be, and the second beside a target. */
const TEAM = /(?:DEVELOPMENT_TEAM(?:\[[^\]\n]*\])?|DevelopmentTeam)["']?\s*=\s*["']?[A-Z0-9]{10}(?![A-Za-z0-9])/;

/** Every file under `dir` with its real path. A folder is not entered again from inside itself, so a loop of links ends. */
function* filesUnder(dir, above = []) {
  const realDir = realpathSync(dir);
  if (above.includes(realDir)) return;
  const inside = [...above, realDir];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    let stat;
    try {
      stat = statSync(path);
    } catch {
      continue; // A link to nothing names nothing.
    }
    if (stat.isDirectory()) yield* filesUnder(path, inside);
    else if (stat.isFile()) yield { path, real: realpathSync(path) };
  }
}

/** The faults under `root`, each naming its file and never the value found there. */
export function check(root) {
  const faults = [];
  const spike = join(realpathSync(root), SPIKE);
  const inSpike = (path) => path === spike || path.startsWith(spike + sep);

  for (const { path, real } of filesUnder(root)) {
    const name = relative(root, path);
    const top = name.split(sep)[0];
    if (top === SPIKE) {
      const text = readFileSync(path, 'utf8');
      if (WRITTEN.test(name) && EMOJI.test(text)) faults.push(`${name}: holds an emoji`);
      if (TEAM.test(text)) faults.push(`${name}: holds a team id`);
      if (name.startsWith(join(SPIKE, 'results') + sep) && holdsIdentifier(text)) faults.push(`${name}: holds a device identifier or a UUID`);
      continue;
    }
    if (top === '.planning' || name.endsWith('.md')) continue;
    if (inSpike(real)) {
      faults.push(`${name}: links into the spike`);
      continue;
    }
    const text = readFileSync(path, 'utf8');
    if ([QUOTED_PATH, BARE_PATH, IMPORT, PROJECT].some((way) => way.test(text))) faults.push(`${name}: names the spike`);
  }
  return faults;
}

function main() {
  let root;
  try {
    root = resolve(parseArgs({ options: { root: { type: 'string' } } }).values.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
    if (!statSync(root).isDirectory()) throw new Error(`${root} is no folder`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  const faults = check(root);
  for (const fault of faults) process.stderr.write(`${fault}\n`);
  return faults.length > 0 ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();
