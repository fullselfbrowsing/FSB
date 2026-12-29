// Runs one screen of the design in an ordinary browser: fills in its {{ values }}, shows and hides its parts, and
// hands taps, typing and swipes to the screen's own script. Written for this export; it needs nothing else.
class DCLogic {
  constructor(props) { this.props = props || {}; this.state = {}; }
  setState(next) { this.state = { ...this.state, ...(typeof next === 'function' ? next(this.state) : next) }; DCLogic.draw(); }
  forceUpdate() { DCLogic.draw(); }
}
function runScreen(Component) {
  const HOLE = /\{\{\s*([\w$.]+)\s*\}\}/g, ONE = /^\s*\{\{\s*([\w$.]+)\s*\}\}\s*$/, me = new Component({}), refs = [], jobs = [];
  let vals = {};
  const at = path => path === 'true' ? true : path === 'false' ? false : path.split('.').reduce((o, k) => o == null ? undefined : o[k], vals);
  const fill = text => text.replace(HOLE, (_, path) => { const v = at(path); return v == null || v === false ? '' : v; });
  const put = (e, name, v) => {
    if (name === 'value') { const s = v == null ? '' : String(v); if (e.value !== s) e.value = s; }
    else if (name === 'disabled') e.toggleAttribute('disabled', !!v);
    else if (v == null || (v === false && !name.startsWith('aria-'))) e.removeAttribute(name);
    else if (e.getAttribute(name) !== String(v)) e.setAttribute(name, v);
  };
  const build = (from, into, todo) => {
    for (const n of from.childNodes) {
      if (n.nodeType === 3) {
        const t = document.createTextNode(n.data); into.append(t);
        if (n.data.includes('{{')) todo.push(() => { const s = fill(n.data); if (t.data !== s) t.data = s; });
      } else if (n.nodeType === 1 && n.localName === 'sc-if') {
        const start = document.createComment(''), end = document.createComment(''), path = ONE.exec(n.getAttribute('value'))[1]; into.append(start, end);
        let own = null;
        todo.push(() => {
          const on = !!at(path);
          if (on && !own) { const box = document.createDocumentFragment(); own = []; build(n, box, own); end.before(box); }
          if (!on && own) { while (start.nextSibling !== end) start.nextSibling.remove(); own = null; }
          if (own) own.forEach(f => f());
        });
      } else if (n.nodeType === 1) {
        const e = n.cloneNode(false);
        for (const { name, value } of [...n.attributes]) {
          const whole = ONE.exec(value);
          if (name.startsWith('on') && whole) {
            const kind = name.slice(2).toLowerCase(); e.removeAttribute(name);
            e.addEventListener({ change: 'input', focus: 'focusin' }[kind] || kind, event => { const f = at(whole[1]); if (typeof f === 'function') f(event); });
          } else if (name === 'ref' && whole) { e.removeAttribute(name); refs.push([whole[1], e]); }
          else if (value.includes('{{')) { e.removeAttribute(name); todo.push(() => put(e, name, whole ? at(whole[1]) : fill(value))); }
        }
        build(n, e, todo); into.append(e);
      }
    }
  };
  DCLogic.draw = () => { vals = me.renderVals() || {}; jobs.forEach(f => f()); };
  build(document.getElementById('template').content, document.getElementById('screen'), jobs);
  DCLogic.draw();
  for (const [path, e] of refs) { const f = at(path); if (typeof f === 'function') f(e); }
  if (me.componentDidMount) me.componentDidMount();
}
