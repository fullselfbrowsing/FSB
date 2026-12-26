// Shared by the long-page fixtures: about 21,500 characters of plain prose,
// the same on every load of the same page, with one fact somewhere in it and
// a few lines that look like the fact and are not.
//
// window.__longPage({ seed, title, intro, fact, depth, near }) fills <main>.
// `depth` is where the fact stands, 0 to 1. `near` are the look-alikes.
window.__longPage = ({ seed, title, intro, fact, depth, near }) => {
  let state = seed * 7919 + 17;
  const random = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  const pick = (list) => list[Math.floor(random() * list.length)];
  const who = ['The warehouse team', 'Our night shift', 'The packing line', 'A small crew', 'The front office', 'The loading dock', 'Each area manager', 'The quality desk', 'Our oldest driver', 'The returns bench'];
  const does = ['checks', 'counts', 'labels', 'moves', 'stacks', 'weighs', 'records', 'sorts', 'inspects', 'repacks'];
  const what = ['the incoming pallets', 'every sealed carton', 'the reserve stock', 'the outgoing crates', 'the sample shelves', 'the wrapped bundles', 'the spare trolleys', 'the damaged corners', 'the mixed orders', 'the paper reels'];
  const when = ['before the first truck leaves', 'twice in a normal week', 'as soon as the rain stops', 'at the end of each quarter', 'while the scales warm up', 'on the last working day of the month', 'whenever a new batch arrives', 'after the morning briefing', 'between the two main deliveries', 'once the yard is clear'];
  const why = ['so that nothing sits in the damp', 'because the floor slopes a little', 'which keeps the queue short', 'and signs the sheet by the door', 'so the next shift can start at once', 'since the old lift is slow', 'and leaves a note for the planner', 'which has worked well for years', 'to keep the aisles open', 'and reports anything odd'];
  const heads = ['How the site runs', 'Storage and handling', 'People', 'Transport', 'Opening hours and visits', 'Quality', 'A short history', 'Safety', 'Neighbours', 'What changed this year'];
  const sentence = () => `${pick(who)} ${pick(does)} ${pick(what)} ${pick(when)}, ${pick(why)}.`;
  const paragraphs = Array.from({ length: 50 }, () => Array.from({ length: 4 }, sentence).join(' '));
  const put = (at, text) => { const i = Math.min(paragraphs.length - 1, Math.floor(at * paragraphs.length)); paragraphs[i] = `${sentence()} ${text} ${paragraphs[i]}`; };
  near.forEach((text, i) => put((depth + (i + 1) / (near.length + 1)) % 1, text));
  put(depth, fact);
  const main = document.querySelector('main');
  const add = (tag, text) => { const el = document.createElement(tag); el.textContent = text; main.append(el); };
  document.title = title;
  add('h1', title);
  add('p', intro);
  paragraphs.forEach((text, i) => { if (i % 5 === 0) add('h2', heads[(i / 5 + seed) % heads.length]); add('p', text); });
};
