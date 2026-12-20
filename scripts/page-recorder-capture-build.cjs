'use strict';

// Patches the PhantomStream capture kit as the page recorder is bundled, the
// way recording-player-build.cjs patches the player. The patch sizes a batch of
// page changes with a running count; 0.3.0 encodes the whole batch again for
// every change, which froze busy pages for seconds at a time. Drop this plugin
// once the package carries the fix.

const fs = require('node:fs');
const path = require('node:path');
const { applyPatch, parsePatch } = require('diff');

const sourceDir = path.resolve(path.dirname(require.resolve('@full-self-browsing/phantom-stream/capture')), '..');
const patchFile = path.join(__dirname, 'patches', 'phantom-stream-0.3.0-capture.patch');

module.exports = {
  name: 'page-recorder-batch-size',
  setup(build) {
    const patches = parsePatch(fs.readFileSync(patchFile, 'utf8'));
    const byFile = new Map(patches.map(patch => [path.resolve(sourceDir, patch.oldFileName), patch]));
    const left = new Set(byFile.keys());
    build.onLoad({ filter: /[\\/]capture[\\/]index\.js$/ }, ({ path: filename }) => {
      const patch = byFile.get(filename);
      if (!patch) return;
      const contents = applyPatch(fs.readFileSync(filename, 'utf8'), patch);
      if (contents === false) throw new Error('Capture patch does not match ' + filename);
      left.delete(filename);
      return { contents, loader: 'js', watchFiles: [filename, patchFile] };
    });
    // A file that moved is never loaded, so its patch would be skipped in silence.
    build.onEnd((result) => {
      if (result.errors.length === 0 && left.size) return { errors: [{ text: 'Capture patch was not applied to ' + [...left].join(', ') }] };
    });
  }
};
