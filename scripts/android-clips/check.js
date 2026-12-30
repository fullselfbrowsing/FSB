// The recorder runs this in a page that is at rest. It returns how many lines of words show there, and what does not fit:
// words that are cut off, that leave the screen or the box they are in, or that lie over or under something else.
(() => {
  const SCREEN = { left: 0, top: 0, right: 384, bottom: 832 }, SLACK = 1;
  const name = el => el.dataset?.word || (el.getAttribute('class') ?? '').split(' ')[0] || el.localName;
  const drawn = color => !/^(transparent|rgba\(.*, 0\)|color\(.* \/ 0\))$/.test(color);
  const painted = ({ backgroundColor, backgroundImage, backgroundClip, borderTopWidth, borderTopColor }) => drawn(backgroundColor)
    || (backgroundImage !== 'none' && backgroundClip !== 'text') || (borderTopWidth !== '0px' && drawn(borderTopColor));
  const shown = el => {
    let opacity = 1;
    for (let at = el; at; at = at.parentElement) opacity *= getComputedStyle(at).opacity;
    return opacity >= .5;
  };
  /** What is drawn over `el` at a point. A step that has flown past still lies on top, but there is nothing to see of it. */
  const over = (el, x, y) => {
    for (const other of document.elementsFromPoint(x, y)) {
      if (other.contains(el) || el.contains(other)) return null;
      if ((other.closest('svg, img') || painted(getComputedStyle(other))) && shown(other)) return other;
    }
    return null;
  };

  const lines = [], wrong = [];
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node; (node = words.nextNode());) {
    const el = node.parentElement, text = node.data.trim();
    // The letters of the wordmark touch.
    if (!text || el.closest('script, style, .mark') || !el.checkVisibility({ visibilityProperty: true }) || !shown(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const boxes = [['the screen', SCREEN]];
    for (let at = el; at && at !== document.body; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (painted(style) || style.overflowX !== 'visible') boxes.push([name(at), at.getBoundingClientRect()]);
    }
    for (const { left, top, right, bottom, width, height } of range.getClientRects()) {
      if (!width || !height) continue;
      // The words the camera sees are aslant, so their box has corners without words, where the picture shows.
      const above = el.closest('.desk') ? [] : [.02, .25, .5, .75, .98].map(at => over(el, left + width * at, top + height / 2)).filter(Boolean);
      if (above.length === 5) continue;
      if (above.length) wrong.push(`"${text}" is under ${name(above[0])}`);
      // A line's box is taller than its letters.
      const line = { el, text, left, right, top: top + height * .2, bottom: bottom - height * .2 };
      for (const [box, edge] of boxes) {
        // An app's name stands below its icon, not in it.
        if (box !== 'the screen' && (line.top > edge.bottom || line.bottom < edge.top)) continue;
        if (line.left < edge.left - SLACK || line.right > edge.right + SLACK || line.top < edge.top - SLACK || line.bottom > edge.bottom + SLACK) wrong.push(`"${text}" leaves ${box}`);
      }
      if (getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth) wrong.push(`"${text}" is cut off`);
      lines.push(line);
    }
  }
  lines.forEach((a, i) => lines.slice(i + 1).forEach(b => {
    if (a.el !== b.el && Math.min(a.right, b.right) - Math.max(a.left, b.left) > SLACK && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SLACK) wrong.push(`"${a.text}" lies over "${b.text}"`);
  }));
  return { lines: lines.length, wrong: [...new Set(wrong)] };
})()
