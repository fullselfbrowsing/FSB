/* Encode one saved, scrubbed snapshot without visiting the recorded page. */
(() => {
  'use strict';

  if (window.top !== window.self) return;

  const pending = new Map();
  let tail = Promise.resolve();
  const POSTER_WIDTH = 320;
  const POSTER_HEIGHT = 180;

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
    await image.decode();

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
    return new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.8));
  }

  async function encodeFrame(frame) {
    await import('../dist/ui/recording-player-kit.js');
    const container = document.createElement('div');
    container.style.width = POSTER_WIDTH + 'px';
    container.style.height = POSTER_HEIGHT + 'px';
    document.body.append(container);
    let player;
    let timer;
    try {
      player = FsbRecordingPlayerKit.createPlayer({
        container, recording: [frame.event], inert: true, loadAssets: false
      });
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Poster frame timed out')), 10000);
      });
      await Promise.race([player.seek(0), deadline]);
      return await Promise.race([rasterize(container.querySelector('iframe'), frame.event.payload), deadline]);
    } finally {
      clearTimeout(timer);
      player?.destroy();
      container.remove();
    }
  }

  function prepare(id) {
    if (pending.has(id)) return pending.get(id);
    // Only one full-size replay document is in memory at a time. Cache hits
    // in Memory and the replay rail bypass this queue entirely.
    const task = tail.then(async () => {
      const store = FsbPageRecordingStore;
      if (await store.getPoster(id)) return true;
      const frame = await store.readPreviewFrame(id);
      if (!frame) return false;
      return store.savePoster(id, await encodeFrame(frame));
    }).catch(() => false).finally(() => pending.delete(id));
    pending.set(id, task);
    tail = task;
    return task;
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.target !== 'recording-poster-offscreen' || sender.id !== chrome.runtime.id || sender.tab ||
        typeof message.recordingId !== 'string') return false;
    prepare(message.recordingId).then(respond);
    return true;
  });
})();
