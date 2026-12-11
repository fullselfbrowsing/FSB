/* Encode one saved, scrubbed snapshot without visiting the recorded page. */
(() => {
  'use strict';

  if (window.top !== window.self) return;

  // utils/recording-poster-render.js draws it; Safari pages share that code.
  const renderer = FsbRecordingPosterRender.create({ store: FsbPageRecordingStore });

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.target !== 'recording-poster-offscreen' || sender.id !== chrome.runtime.id || sender.tab ||
        typeof message.recordingId !== 'string') return false;
    renderer.prepare(message.recordingId).then(respond);
    return true;
  });
})();
