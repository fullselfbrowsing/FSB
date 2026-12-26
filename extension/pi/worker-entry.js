/**
 * The worker half of pi (@earendil-works/pi-agent-core and the parts of
 * @earendil-works/pi-ai it needs), for the autopilot's agent loop
 * (ai/agent-loop-pi.js). esbuild.config.js bundles this file into
 * extension/dist/pi/agent.js, a classic script the service worker loads with
 * importScripts. No provider code is in it: model calls go to the offscreen
 * document (offscreen/pi-host.js) through the port stream function.
 *
 * One global: FsbPi.
 */
import { Agent } from '@earendil-works/pi-agent-core';
import { PI_AI_VERSION, normalizeContext } from '@earendil-works/pi-ai';
import { PORT_NAME, askOverPort, portStreamFn, portOptions, applyEvent } from './port-stream.js';

globalThis.FsbPi = Object.freeze({
  version: PI_AI_VERSION,
  Agent,
  normalizeContext,   // a prompt and messages as the transcript a model call takes (the summary before a trim)
  PORT_NAME,
  portStreamFn,
  askOverPort,
  portOptions,
  applyEvent
});
