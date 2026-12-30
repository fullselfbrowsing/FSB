// What the two pages of the Android clips share. The recorder runs this before a page's own scripts, with what the clip
// shows in window.CLIP: its language, its theme and its words.
//
// Time stands still in the page. It moves on by one frame when the recorder calls clip.next(), so every frame shows its
// own moment, however long its picture takes. A page draws each frame in clip.draw, and CSS animations and transitions
// follow the same clock.
window.clip = (() => {
  // The page has been open for a second and a half when the clip starts, so its slow background is already moving.
  const OPENED = -91, started = new WeakMap();
  let frame = OPENED - 1;

  /** Sets every CSS animation and transition to where it is in this frame. A new one starts now. */
  function animate() {
    for (const animation of document.getAnimations()) {
      if (!started.has(animation)) { started.set(animation, frame); animation.pause(); }
      const at = clip.ms(frame - started.get(animation));
      if (at < animation.effect.getComputedTiming().endTime) animation.currentTime = at; else animation.finish();
    }
  }

  const clip = {
    OPENED,
    ms: frames => frames * 1000 / 60,
    draw() {},
    next() {
      frame += 1;
      clip.draw(frame);
      animate();
      return frame;
    },
    /** Android breaks no line after the hyphen in a word, nor between a Korean word in quotation marks and its ending. It
        also keeps 即将, "about to", whole where Chrome does not. */
    whole: text => text.replace(/(?<=\p{L})-(?=\p{L})|[’”](?=\p{Script=Hangul})|即(?=将)/gu, '$&\u2060'),
    /** Puts each `data-word` element's words in place. What a string marks with *...* goes in a <b>. */
    fill() {
      const { lang, dir, theme, words } = CLIP;
      Object.assign(document.documentElement, { lang, dir });
      document.documentElement.dataset.theme = theme;
      for (const el of document.querySelectorAll('[data-word]')) {
        if (!words[el.dataset.word]) throw new Error(`No words for ${el.dataset.word}`);
        el.append(...clip.whole(words[el.dataset.word]).split('*').map((part, i) => i % 2 ? Object.assign(document.createElement('b'), { textContent: part }) : part));
      }
    },
  };
  return clip;
})();
