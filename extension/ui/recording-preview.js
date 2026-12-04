/* Offline keyframe thumbnails shared by the recording player and Memory. */
(function (root) {
  'use strict';

  const PREVIEW_LOAD_TIMEOUT_MS = 3000;

  function create({ store, kit }) {
    const entries = new Map();
    const frameKeys = new WeakMap();
    const queue = new Set();
    const observer = store?.readPreviewFrame && kit?.createPlayer && root.IntersectionObserver
      ? new root.IntersectionObserver(onIntersection, { rootMargin: '80px 0px' })
      : null;
    let preparing = false;

    function releaseEntry(entry) {
      queue.delete(entry);
      const player = entry.player;
      entry.player = null;
      entry.card.poster.classList.remove('has-preview');
      player?.destroy();
    }

    async function prepareEntry(entry) {
      const { card } = entry;
      let timeout;
      try {
        const frame = await store.readPreviewFrame(card.id, frameKeys.get(card));
        if (!frame || !entry.nearby) return;
        frameKeys.set(card, frame.key);

        const player = kit.createPlayer({
          container: card.mirror, recording: [frame.event], inert: true, loadAssets: false
        });
        entry.player = player;
        // A failed iframe load must leave the fallback in place and free the queue.
        const loaded = await Promise.race([
          player.seek(0).then(() => true),
          new Promise(resolve => { timeout = setTimeout(resolve, PREVIEW_LOAD_TIMEOUT_MS, false); })
        ]);
        if (entry.player !== player) return;
        if (!loaded) {
          releaseEntry(entry);
          return;
        }

        const iframe = card.mirror.querySelector('iframe');
        // The viewer unhides the iframe after its initial scroll attempt.
        iframe.contentWindow.scrollTo({
          left: frame.event.payload.scrollX || 0, top: frame.event.payload.scrollY || 0, behavior: 'instant'
        });
        iframe.contentDocument.getAnimations().forEach(animation => animation.pause());
        iframe.contentDocument.querySelectorAll('video, audio').forEach(media => media.pause());
        card.poster.classList.add('has-preview');
      } catch (_error) {
        releaseEntry(entry);
      } finally {
        clearTimeout(timeout);
      }
    }

    async function preparePreviews() {
      if (preparing) return;
      preparing = true;
      try {
        for (const entry of queue) {
          queue.delete(entry);
          if (!entry.player) await prepareEntry(entry);
        }
      } finally {
        preparing = false;
      }
    }

    function queueEntry(entry) {
      if (entry?.nearby && !entry.player) {
        queue.add(entry);
        void preparePreviews();
      }
    }

    function onIntersection(changes) {
      for (const change of changes) {
        const entry = entries.get(change.target);
        if (!entry) continue;
        entry.nearby = change.isIntersecting;
        if (entry.nearby) queueEntry(entry);
        else releaseEntry(entry);
      }
    }

    function observe(card) {
      if (entries.has(card.poster)) return;
      card.mirror.inert = true;
      card.mirror.setAttribute('aria-hidden', 'true');
      if (!observer) return;
      entries.set(card.poster, { card, nearby: false, player: null });
      observer.observe(card.poster);
    }

    function entryOf(card) {
      const entry = entries.get(card.poster);
      return entry?.card === card ? entry : null;
    }

    function unobserve(card) {
      const entry = entryOf(card);
      if (!entry) return;
      observer.unobserve(card.poster);
      entries.delete(card.poster);
      entry.nearby = false;
      releaseEntry(entry);
    }

    function release(card) {
      const entry = entryOf(card);
      if (entry) releaseEntry(entry);
    }

    function refresh(card) {
      queueEntry(entryOf(card));
    }

    function clear() {
      for (const entry of entries.values()) unobserve(entry.card);
    }

    return { observe, unobserve, release, refresh, clear };
  }

  root.FsbRecordingPreview = Object.freeze({ create });
})(globalThis);
