/* Still posters shared by the recording player and Memory. */
(function (root) {
  'use strict';

  function create({ store }) {
    const entries = new Map();
    // Chrome draws missing posters in its offscreen document. Safari has none,
    // so this page draws them itself.
    const local = root.FsbPlatform?.caps?.offscreen === false && root.FsbRecordingPosterRender
      ? root.FsbRecordingPosterRender.create({ store, hideStage: true }) : null;
    const observer = store?.getPoster && root.IntersectionObserver
      ? new root.IntersectionObserver(changes => {
        for (const change of changes) {
          const entry = entries.get(change.target);
          if (!entry) continue;
          entry.nearby = change.isIntersecting;
          if (entry.nearby) void load(entry);
        }
      }, { rootMargin: '80px 0px' }) : null;

    async function load(entry) {
      if (entry.loading || entry.url || entry.shown || !entry.nearby) return;
      entry.loading = true;
      const { id, mirror, poster } = entry.card;
      try {
        let blob = await store.getPoster(id);
        let canvas = null;
        if (!blob && entry.nearby && entries.get(poster) === entry) {
          if (local) {
            // A canvas when Safari will not let the poster be saved.
            ({ blob = null, canvas = null } = (await local.render(id)) || {});
          } else {
            const ready = await chrome.runtime.sendMessage({ action: 'prepareRecordingPoster', recordingId: id });
            if (ready === true) blob = await store.getPoster(id);
          }
        }
        if (canvas && entries.get(poster) === entry) {
          mirror.replaceChildren(canvas);
          entry.shown = true;
          poster.classList.add('has-preview');
          return;
        }
        if (!blob || entries.get(poster) !== entry) return;
        const image = document.createElement('img');
        image.alt = '';
        entry.url = URL.createObjectURL(blob);
        image.src = entry.url;
        await image.decode();
        if (entries.get(poster) !== entry) return;
        mirror.replaceChildren(image);
        poster.classList.add('has-preview');
      } catch (_error) {
        if (entry.url) URL.revokeObjectURL(entry.url);
        entry.url = null;
      } finally {
        entry.loading = false;
        if (entry.refreshPending) {
          entry.refreshPending = false;
          void load(entry);
        }
      }
    }

    function observe(card) {
      if (!observer || entries.has(card.poster)) return;
      card.mirror.inert = true;
      card.mirror.setAttribute('aria-hidden', 'true');
      entries.set(card.poster, { card, nearby: false });
      observer.observe(card.poster);
    }

    function unobserve(card) {
      const entry = entries.get(card.poster);
      if (entry?.card !== card) return;
      entries.delete(card.poster);
      observer.unobserve(card.poster);
      entry.nearby = false;
      if (entry.url) URL.revokeObjectURL(entry.url);
      entry.url = null;
      entry.shown = false;
      card.mirror.replaceChildren();
      card.poster.classList.remove('has-preview');
    }

    function refresh(card) {
      const entry = entries.get(card.poster);
      if (entry?.card !== card) return;
      if (entry.loading) entry.refreshPending = true;
      else void load(entry);
    }

    function clear() {
      for (const entry of entries.values()) unobserve(entry.card);
    }

    return { observe, unobserve, refresh, clear };
  }

  root.FsbRecordingPreview = Object.freeze({ create });
})(globalThis);
