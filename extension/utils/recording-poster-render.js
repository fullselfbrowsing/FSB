/*
 * Draws a recording's poster from its first saved, scrubbed snapshot,
 * without visiting the recorded page. Chrome draws in its offscreen document
 * (offscreen/recording-poster.js); Safari has none, so the page that shows
 * the cards draws them (ui/recording-preview.js).
 */
(function (root) {
  'use strict';

  const POSTER_WIDTH = 320;
  const POSTER_HEIGHT = 180;
  const FRAME_TIMEOUT_MS = 10000;
  // Posters a page keeps when Safari will not let it save them.
  const SHOWN_LIMIT = 40;

  // WebKit has rejected decode() for SVG images; load still says when it is ready.
  async function decoded(image) {
    try {
      await image.decode();
      return;
    } catch (error) {
      if (image.complete) {
        if (image.naturalWidth) return;
        throw error;
      }
    }
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Poster image failed to load'));
    });
  }

  async function rasterize(iframe, payload) {
    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    const { scrollX = 0, scrollY = 0 } = payload;
    win.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
    doc.getAnimations().forEach(animation => animation.pause());
    // Keep the saved head styles, root attributes and viewport units. SVG used
    // as an image disables scripts and external resources during rasterization.
    const viewportWidth = win.innerWidth;
    const viewportHeight = win.innerHeight;
    const snapshot = new XMLSerializer().serializeToString(doc.documentElement);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + viewportWidth + '" height="' + viewportHeight + '">' +
      '<foreignObject x="' + (-win.scrollX) + '" y="' + (-win.scrollY) + '" width="' + viewportWidth +
      '" height="' + (viewportHeight + win.scrollY) + '">' + snapshot + '</foreignObject></svg>';
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await decoded(image);

    const canvas = document.createElement('canvas');
    canvas.width = POSTER_WIDTH;
    canvas.height = POSTER_HEIGHT;
    const ctx = canvas.getContext('2d');
    const scale = Math.min(POSTER_WIDTH / viewportWidth, POSTER_HEIGHT / viewportHeight);
    const drawWidth = viewportWidth * scale;
    const drawHeight = viewportHeight * scale;
    const x = (POSTER_WIDTH - drawWidth) / 2;
    const y = (POSTER_HEIGHT - drawHeight) / 2;
    // A transparent document normally paints on the browser's white canvas.
    ctx.fillStyle = 'white';
    ctx.fillRect(x, y, drawWidth, drawHeight);
    ctx.drawImage(image, x, y, drawWidth, drawHeight);
    return canvas;
  }

  // WebKit taints a canvas that has drawn an SVG image with a foreignObject,
  // and a tainted canvas cannot be read back: null then, and the page shows
  // the canvas itself. Safari, which cannot encode WebP, gives a PNG.
  function encode(canvas) {
    return new Promise(resolve => {
      try {
        canvas.toBlob(resolve, 'image/webp', 0.8);
      } catch (_error) {
        resolve(null);
      }
    });
  }

  function copyOf(canvas) {
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d').drawImage(canvas, 0, 0);
    return copy;
  }

  async function loadKit() {
    if (!root.FsbRecordingPlayerKit) await import(chrome.runtime.getURL('dist/ui/recording-player-kit.js'));
  }

  function create({ store, hideStage = false }) {
    const pending = new Map();
    const shown = new Map(); // recording id -> canvas, oldest first
    let tail = Promise.resolve();

    async function drawFrame(frame) {
      await loadKit();
      const container = document.createElement('div');
      container.style.width = POSTER_WIDTH + 'px';
      container.style.height = POSTER_HEIGHT + 'px';
      if (hideStage) {
        // The offscreen document is never seen; a page is.
        Object.assign(container.style, {
          position: 'fixed', left: '-10000px', top: '0', visibility: 'hidden', pointerEvents: 'none'
        });
        container.inert = true;
        container.setAttribute('aria-hidden', 'true');
      }
      document.body.append(container);
      let player;
      let timer;
      try {
        player = FsbRecordingPlayerKit.createPlayer({
          container, recording: [frame.event], inert: true, loadAssets: false
        });
        const deadline = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Poster frame timed out')), FRAME_TIMEOUT_MS);
        });
        await Promise.race([player.seek(0), deadline]);
        return await Promise.race([rasterize(container.querySelector('iframe'), frame.event.payload), deadline]);
      } finally {
        clearTimeout(timer);
        player?.destroy();
        container.remove();
      }
    }

    // { blob, saved } once a poster is stored, { canvas } when it cannot be,
    // or null while the recording has no snapshot to draw.
    function draw(id) {
      if (pending.has(id)) return pending.get(id);
      // Only one full-size replay document is in memory at a time. Cache hits
      // in Memory and the replay rail bypass this queue entirely.
      const task = tail.then(async () => {
        const stored = await store.getPoster(id);
        if (stored) return { blob: stored, saved: true };
        const frame = await store.readPreviewFrame(id);
        if (!frame) return null;
        const canvas = await drawFrame(frame);
        const blob = await encode(canvas);
        return blob ? { blob, saved: await store.savePoster(id, blob) } : { canvas };
      }).catch(() => null).finally(() => pending.delete(id));
      pending.set(id, task);
      tail = task;
      return task;
    }

    // True once the recording has a stored poster.
    async function prepare(id) {
      return (await draw(id))?.saved === true;
    }

    // For a page: { blob }, a { canvas } of its own, or null.
    async function render(id) {
      let canvas = shown.get(id);
      if (!canvas) {
        const result = await draw(id);
        if (!result) return null;
        if (result.blob) return { blob: result.blob };
        canvas = result.canvas;
      }
      shown.delete(id);
      shown.set(id, canvas);
      if (shown.size > SHOWN_LIMIT) shown.delete(shown.keys().next().value);
      return { canvas: copyOf(canvas) };
    }

    return { prepare, render };
  }

  root.FsbRecordingPosterRender = Object.freeze({ create });
})(globalThis);
