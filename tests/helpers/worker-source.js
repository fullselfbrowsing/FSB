'use strict';

/**
 * The code of the extension's service worker, as one text.
 *
 * Some of extension/background.js lives in files of its own under
 * extension/background/. Each is loaded from the line its statements stood on:
 *
 *   importScripts('background/delegation.js'); // in place: its statements keep their turn
 *
 * A test that looks for a function, cuts between two markers or checks that
 * something is gone wants all of that code, whichever file a line is in. So
 * readWorkerSource() puts each part back at its line.
 *
 * A test that asks which files the worker loads reads background.js itself:
 * the lines that load the parts are not in this text.
 */

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

// A line that loads a part, whole: nothing before it, only a comment after it.
const PART_LINE = /^importScripts\('(background\/[^'/]+\.js)'\);[ \t]*(?:\/\/[^\n]*|\/\*(?:(?!\*\/)[^\n])*\*\/[ \t]*)?\n/gm;
// A part's name in quotes, wherever it stands.
const PART_NAME = /['"`][^'"`\n]*\bbackground\/[^'"`\n]*\.js['"`]/;

function fail(message) {
  throw new Error('tests/helpers/worker-source.js: ' + message);
}

function readBackground(root) {
  return fs.readFileSync(path.join(root, 'extension', 'background.js'), 'utf8');
}

/**
 * The parts background.js loads, in load order, as paths inside extension/.
 * Throws when what it loads and what is in extension/background/ differ, or
 * when a part is loaded in a way readWorkerSource() cannot undo. Either would
 * otherwise hide code from every test that reads the worker.
 */
function workerPartFiles(root = REPO_ROOT) {
  const background = readBackground(root);
  const parts = Array.from(background.matchAll(PART_LINE), (match) => match[1]);

  const other = background.replace(PART_LINE, '\n').split('\n').findIndex((line) => PART_NAME.test(line));
  if (other >= 0) {
    fail('extension/background.js:' + (other + 1) + ' names a script of extension/background/ in another way than'
      + " importScripts('background/<name>.js'); alone on its line, from the first column: "
      + background.split('\n')[other].trim());
  }
  const twice = parts.find((file, at) => parts.indexOf(file) !== at);
  if (twice) fail('extension/background.js loads ' + twice + ' more than once');

  const folder = path.join(root, 'extension', 'background');
  // A name that starts with a dot is not the extension's (macOS leaves .DS_Store).
  const onDisk = fs.existsSync(folder)
    ? fs.readdirSync(folder).filter((name) => !name.startsWith('.')).map((name) => 'background/' + name)
    : [];
  const missing = parts.filter((file) => !onDisk.includes(file));
  if (missing.length) fail('extension/background.js loads a file that does not exist: ' + missing.join(', '));
  const unused = onDisk.filter((file) => !parts.includes(file));
  if (unused.length) fail('extension/background.js does not load: ' + unused.join(', '));
  return parts;
}

/** extension/background.js with each part put back at the line that loads it. */
function readWorkerSource(root = REPO_ROOT) {
  workerPartFiles(root);
  // A function, not a string: in a replacement string "$&" and the like mean something.
  return readBackground(root).replace(PART_LINE, (line, file) => {
    const part = fs.readFileSync(path.join(root, 'extension', file), 'utf8');
    if (!part.endsWith('\n')) fail('extension/' + file + ' must end with a line break, or its last line runs into the next one');
    return part;
  });
}

module.exports = { readWorkerSource, workerPartFiles };
