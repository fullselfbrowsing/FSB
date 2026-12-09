// Bundled playback kit for ui/recording-player.html.
//
// Extension pages load classic scripts only, so esbuild bundles the PhantomStream
// player and recording helpers into an IIFE (dist/ui/recording-player-kit.js) that
// exposes one frozen global. Playback runs through the PhantomStream viewer: a
// sandboxed, script-free mirror that never sends anything back to a site.

import { createPlayer as createPhantomPlayer, PLAYER_MIN_SPEED, PLAYER_MAX_SPEED } from '@full-self-browsing/phantom-stream/player';
import {
  createRecording,
  validateRecording,
  RECORDING_FORMAT,
  HOST_MARK_TYPE,
} from '@full-self-browsing/phantom-stream/recorder';
import { STREAM } from '@full-self-browsing/phantom-stream/protocol';

// createPlayer builds the mirror synchronously. The first seek or play writes
// its srcdoc. Install the policy before handing either operation to the caller.
function createPlayer({ loadAssets = true, ...options }) {
  if (loadAssets) return createPhantomPlayer(options);
  const player = createPhantomPlayer({ ...options, assetOriginPolicy: () => false });
  const frame = options.container.lastElementChild?.querySelector('iframe');
  if (!frame || !('csp' in frame)) {
    player.destroy();
    throw new Error('Offline playback requires iframe CSP support');
  }
  frame.csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; frame-src about:";
  return player;
}

globalThis.FsbRecordingPlayerKit = Object.freeze({
  createPlayer,
  createRecording,
  validateRecording,
  RECORDING_FORMAT,
  HOST_MARK_TYPE,
  PLAYER_MIN_SPEED,
  PLAYER_MAX_SPEED,
  STREAM: Object.freeze({ ...STREAM }),
});
