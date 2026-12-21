'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { applyPatch, parsePatch } = require('diff');

const sourceDir = path.resolve(path.dirname(require.resolve('@full-self-browsing/phantom-stream/renderer')), '..');
const patchFile = path.join(__dirname, 'patches', 'phantom-stream-0.3.0-replay.patch');

// Applies the patches for the bundled PhantomStream: page capture in the recorder,
// and the renderer and player in the recording player.
module.exports = {
  name: 'phantom-stream-patch',
  setup(build) {
    const patches = parsePatch(fs.readFileSync(patchFile, 'utf8'));
    const byFile = new Map(patches.map(patch => [path.resolve(sourceDir, patch.oldFileName), patch]));
    build.onLoad({ filter: /[\\/](capture|renderer|player)[\\/](index|snapshot)\.js$/ }, ({ path: filename }) => {
      const patch = byFile.get(filename);
      if (!patch) return;
      const contents = applyPatch(fs.readFileSync(filename, 'utf8'), patch);
      if (contents === false) throw new Error('PhantomStream patch does not match ' + filename);
      return { contents, loader: 'js', watchFiles: [filename, patchFile] };
    });
  }
};
