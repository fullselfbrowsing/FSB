// Opens a page in headless Chrome with its clock stopped, moves it on frame by frame and takes a picture of each.
// clip.js says how time works in the page.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchChrome } from '../../mind2web/harness/chrome.mjs';
import { findRigChrome } from '../perf/rig.mjs';

export const RATE = 60;
// The phone's screen in CSS pixels, drawn at twice that.
export const SCREEN = { width: 384, height: 832, deviceScaleFactor: 2, mobile: false };

const CLIP = readFile(new URL('clip.js', import.meta.url), 'utf8');

/** One Chrome. Each holds one page at a time, so several clips record side by side in as many of these. */
export async function openRecorder() {
  const profile = await mkdtemp(join(tmpdir(), 'fsb-android-clips-'));
  const chrome = await launchChrome({ chromePath: findRigChrome(), userDataDir: profile, extraArgs: [
    '--headless=new', '--hide-scrollbars', '--force-color-profile=srgb', '--allow-file-access-from-files',
    // Without these, many pictures show parts of the page missing or blurred. picture() catches the few that are left.
    '--run-all-compositor-stages-before-draw', '--disable-new-content-rendering-timeout',
    // Nothing here needs the network.
    '--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking', '--disable-component-update', '--disable-sync',
  ] });

  /** Opens `url` with `data` as window.CLIP, one step before the clip's first frame. */
  async function open(url, data = {}) {
    const { targetId } = await chrome.cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await chrome.cdp.send('Target.attachToTarget', { targetId, flatten: true });
    // Time stands still in the page, so asking again after a timeout on a busy machine changes nothing.
    const send = async (method, params, tries = 1) => {
      for (;;) {
        try { return await chrome.cdp.send(method, params, sessionId); } catch (error) { if (!--tries) throw error; }
      }
    };
    const evaluate = async expression => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(`${url}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      return result.value;
    };
    const loaded = new Promise(resolve => {
      const listen = event => {
        if (event.sessionId !== sessionId || event.method !== 'Page.loadEventFired') return;
        chrome.cdp.listeners.delete(listen);
        resolve();
      };
      chrome.cdp.listeners.add(listen);
    });
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', SCREEN);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.CLIP = ${JSON.stringify(data)};\n${await CLIP}` });
    await send('Page.navigate', { url });
    await loaded;
    await evaluate('Promise.all([...document.fonts].map(font => font.load())).then(() => { while (clip.next() < -1); })');
    return {
      send, evaluate,
      next: () => evaluate('clip.next()'),
      // Chrome may take a picture before it has redrawn a part that changes its size. So one counts once the next is the
      // same. What still comes and goes after a few of them is a rounding error.
      async picture() {
        for (let last, taken = 1; ; taken += 1) {
          const { data } = await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, 5);
          if (data === last || taken === 6) return Buffer.from(data, 'base64');
          last = data;
        }
      },
      close: () => chrome.cdp.send('Target.closeTarget', { targetId }),
    };
  }

  return { open, version: chrome.version.product, close: async () => { await chrome.close(); await rm(profile, { recursive: true, force: true, maxRetries: 5 }); } };
}
