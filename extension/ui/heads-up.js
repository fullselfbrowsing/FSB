/**
 * The frame behind the autopilot's bar on the page (ui/heads-up.html). The bar
 * holds two of them, one per role:
 *   field   the text box in the status pill, with the mic at its end;
 *   card    the card above it: answers, conversations, questions.
 *
 * They are extension frames because a page hears every key typed in its own
 * document, shadow roots included (design-system/decisions/0009).
 *
 * A page can embed this file too. So the frame shows nothing until the worker
 * has accepted its token: content/heads-up.js gets one from the worker and
 * posts it here with a message port. The page can post a hello of its own, but
 * not a token the worker knows; hellos are tried one at a time, and the port
 * that came with the accepted one is the only one used.
 *
 * The worker keeps the state (utils/heads-up-controller.js, which lists the
 * messages both ways) and sends whole views; this file draws them. When the
 * worker sleeps its port closes, and the frame connects again only once there
 * is something to say or the bar wakes it, so an answer left open does not
 * keep the worker running.
 */
(function () {
  'use strict';

  const PORT = 'fsb-heads-up';
  const MAX_WAITING = 8;
  const LINE = 18;
  const MAX_LINES = 6;
  const BOX = 44;
  // The card is as tall as what it holds, up to these; then it scrolls.
  const MAX_LIST = 356;
  const MAX_CARD = 440;
  const WIDE = 480;
  // Start and approve buttons take a press only after this long in plain
  // sight, so a page cannot put one under the pointer.
  const ARM_MS = 400;

  const box = document.getElementById('box');
  const mic = document.getElementById('mic');
  const level = document.getElementById('level');
  const everyone = document.getElementById('everyone');
  const unlocked = document.getElementById('unlocked');
  const card = document.getElementById('card');
  const inner = document.getElementById('inner');

  // ---- words ---------------------------------------------------------------

  const locale = globalThis.fsbUiLocale;
  /** A line of this surface, by its catalog key. */
  const say = (key, english, subs) => (locale ? locale.text(key, english, subs) : english);
  /** A line the catalogs already know by its English. */
  const line = (english, subs) => (locale ? locale.line(english, subs) : english);

  function ago(at) {
    const seconds = Math.round((at - Date.now()) / 1000);
    const units = [['day', 86400], ['hour', 3600], ['minute', 60]];
    const [unit, size] = units.find((u) => Math.abs(seconds) >= u[1]) || ['minute', 60];
    try {
      const said = (style) => new Intl.RelativeTimeFormat(locale ? locale.current() : 'en', { style, numeric: 'auto' })
        .format(Math.round(seconds / size), unit);
      // French, Norwegian and Russian shorten "3 hours ago" to a bare "-3 h".
      return /^[-\u2212]/.test(said('narrow')) ? said('short') : said('narrow');
    } catch (_error) {
      return '';
    }
  }

  function clock(ms) {
    const seconds = Math.max(0, Math.floor((ms || 0) / 1000));   // as the pill counts
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }

  const steps = (count) => (count === 1
    ? say('headsup_step', '$COUNT$ step', { count })
    : say('headsup_steps', '$COUNT$ steps', { count }));

  const TONES = {
    done: () => say('headsup_tone_done', 'done'),
    partial: () => say('headsup_tone_partial', 'partial'),
    failed: () => say('headsup_tone_failed', 'failed'),
    stopped: () => say('headsup_tone_stopped', 'stopped')
  };

  // ---- the worker, through its port -----------------------------------------

  let role = null;
  let accepted = null;       // the hello whose token the worker took
  let port = null;           // to the worker
  let trying = false;
  let keepText = false;      // the box is newer than the draft the worker is about to send
  let back = false;          // the port is a new one: the worker slept, and sends the card again
  const waiting = [];
  const outbox = [];

  function attempt(hello) {
    let link;
    try { link = chrome.runtime.connect({ name: PORT }); } catch (_error) { return; }   // the extension is gone
    trying = true;
    let settled = false;
    link.onMessage.addListener((message) => {
      if (settled) {
        if (link === port) receive(message);
      } else if (message?.type === 'ready') {
        settled = true;
        trying = false;
        accepted = hello;
        role = hello.role;
        port = link;
        back = true;
        waiting.length = 0;
        begin();
      } else if (message?.type === 'refused') {
        settled = true;
        trying = false;
        if (accepted === hello) accepted = null;
        link.disconnect();
        next();
      }
    });
    link.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (link === port) port = null;
      else if (!settled) {
        settled = true;
        trying = false;
        next();
      }
    });
    link.postMessage({ type: 'hello', role: hello.role, token: hello.token });
  }

  // Another hello waits its turn; with none left the bar is asked for a new one.
  function next() {
    const hello = waiting.shift();
    if (hello) attempt(hello);
    else if (window.parent !== window) window.parent.postMessage({ fsbHeadsUp: 'again' }, '*');
  }

  window.addEventListener('message', (event) => {
    const hello = event.data;
    if (event.source !== window.parent || hello?.fsbHeadsUp !== 'hello' || port) return;
    if ((hello.role !== 'field' && hello.role !== 'card') || (role && hello.role !== role)) return;
    if (typeof hello.token !== 'string' || hello.token.length > 96 || !event.ports[0]) return;
    const offer = { role: hello.role, token: hello.token, bar: event.ports[0] };
    if (!trying) attempt(offer);
    else if (waiting.length < MAX_WAITING) waiting.push(offer);
  });

  function wake() {
    if (!port && !trying && accepted) attempt(accepted);
  }

  function send(message) {
    if (port) {
      try { port.postMessage(message); return; } catch (_error) { port = null; }
    }
    outbox.push(message);
    wake();
  }

  /** To the bar on the page: sizes and focus, never text. */
  const tellBar = (message) => { if (accepted) accepted.bar.postMessage(message); };

  function begin() {
    accepted.bar.onmessage = (event) => {
      const message = event.data || {};
      if (message.type === 'wake') wake();
      else if (role === 'field' && message.type === 'submit') submit(false);
      else if (role === 'field' && message.type === 'focus') takeFocus();
    };
    keepText = outbox.some((message) => message.type === 'draft' || message.type === 'send');
    for (const message of outbox.splice(0)) send(message);
  }

  function receive(message) {
    if (role === 'field') onField(message);
    else if (message.type === 'card') {
      const stands = back && !!view.view && sorted(message) === sorted(view);
      back = false;
      if (stands) size();        // only its place on the page is told again
      else draw(message);
    }
  }

  // The same for the same message, also when storage has given its fields another order.
  const sorted = (message) => JSON.stringify(message, (_key, value) => (value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value));

  // ---- the text box -----------------------------------------------------------

  let bar = { open: null, hint: 'ask', agent: '' };
  let hadText = null;

  const HINTS = {
    ask: () => say('headsup_ask_hint', 'Ask FSB to do something on this tab'),
    steer: () => say('headsup_steer_hint', 'Steer: add or change an instruction'),
    follow: () => say('headsup_follow_hint', 'Ask a follow-up'),
    listening: () => say('headsup_voice_listening', 'Listening...'),
    locked: () => (bar.agent
      ? say('headsup_locked', '$NAME$ is using this tab', { name: bar.agent })
      : say('headsup_locked_other', 'Another agent is using this tab'))
  };

  // The box is hidden until its first state: focus asked for before then waits for it.
  let wantsFocus = false;
  function takeFocus() {
    wantsFocus = box.hidden;
    if (!wantsFocus) box.focus({ preventScroll: true });
  }

  function onField(message) {
    if (message.type === 'draft') {
      if (keepText) { keepText = false; return; }
      if (box.value === message.text) return;
      box.value = message.text;
      box.setSelectionRange(box.value.length, box.value.length);
      fit();
    } else if (message.type === 'state') {
      bar = message;
      box.hidden = false;
      box.className = bar.open === 'steer' ? 'steer' : '';
      box.readOnly = bar.hint === 'locked';
      offer(!!bar.open && bar.opens === true);
      if (!bar.open) {
        wantsFocus = false;
        box.blur();
      } else if (wantsFocus) takeFocus();
      nameBox();
      drawMic();
      fit();
    }
  }

  // Beside a task the pill's status line says it, over the box.
  const unsure = () => bar.unlocked === true && bar.open === 'ask';
  const apart = () => say('lang_voice_unlocked', "Can't tell voices apart");

  function nameBox() {
    box.placeholder = unsure() ? apart() : (HINTS[bar.hint] || HINTS.ask)();
    box.setAttribute('aria-label', bar.open === 'steer'
      ? say('headsup_steer', 'Steer the autopilot') : say('headsup_field', 'Task for the autopilot'));
  }

  // ---- the mic at the end of the box -------------------------------------------

  const MIC = [['rect', { x: 9, y: 3, width: 6, height: 11, rx: 3 }], ['path', { d: 'M5.5,11a6.5,6.5,0,0,0,13,0M12,17.5V21' }]];
  const SQUARE = [['rect', { x: 6.5, y: 6.5, width: 11, height: 11, rx: 2.5 }]];
  let drawnMic = null;

  // bar.mic: null without one, else { state: 'idle', 'starting', 'on' or 'ending', hearing, talk }.
  // `talk`: voice mode, which goes on when the box closes. The square is what ends it.
  function drawMic() {
    const state = bar.mic ? bar.mic.state : null;
    const on = state === 'on';
    mic.hidden = !state;
    level.hidden = !on;
    level.className = on && bar.mic.hearing ? 'heard' : '';
    if (!state) return;
    mic.className = on ? 'on' : state === 'idle' ? '' : 'wait';
    mic.setAttribute('aria-label', state !== 'on' && state !== 'starting' ? say('headsup_voice_mic', 'Speak instead of typing')
      : bar.mic.talk ? say('headsup_voice_end', 'Stop listening and end voice mode') : say('headsup_voice_stop', 'Stop listening'));
    const shape = on ? SQUARE : MIC;
    if (drawnMic === shape) return;
    drawnMic = shape;
    mic.replaceChildren(drawing(shape));
  }

  // A press leaves the keyboard in the box; Tab can bring it here.
  for (const node of [mic, everyone]) node.addEventListener('mousedown', (event) => event.preventDefault());
  mic.addEventListener('click', () => send({ type: 'mic' }));

  // ---- over the box ---------------------------------------------------------------

  // "Listen to everyone" takes a press only once it has stood for a moment: it can come up
  // under the pointer, and the second of two clicks on the pill is not meant for it.
  let offered = false;
  let offerTimer = null;
  let takes = false;
  function offer(on) {
    if (on === offered) return;
    offered = on;
    takes = false;
    clearTimeout(offerTimer);
    if (on) offerTimer = setTimeout(() => { takes = true; }, ARM_MS);
  }
  everyone.addEventListener('click', () => { if (takes) send({ type: 'everyone' }); });

  // The state comes again whenever somebody speaks: words that stand are not written anew.
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };

  function drawOver() {
    const held = document.activeElement === everyone;
    write(everyone, say('lang_voice_everyone', 'Listen to everyone'));
    everyone.hidden = bar.opens !== true;
    if (held && everyone.hidden) takeFocus();
    // An empty box says it in its placeholder.
    write(unlocked, apart());
    unlocked.hidden = !unsure() || !box.value;
  }

  function fit() {
    drawOver();
    box.style.height = BOX + 'px';
    const wanted = Math.max(BOX, box.value ? box.scrollHeight : 0);
    const height = Math.min(wanted, BOX + LINE * (MAX_LINES - 1));
    box.style.height = height + 'px';
    box.style.overflowY = wanted > height ? 'auto' : 'hidden';
    tellBar({ type: 'size', height: height + everyone.offsetHeight + unlocked.offsetHeight });
    const has = !!box.value.trim();
    if (has !== hadText) {
      hadText = has;
      tellBar({ type: 'text', has });
    }
  }

  // Another width wraps the text anew: the page got narrower, say.
  let fitWidth = 0;
  window.addEventListener('resize', () => {
    if (role !== 'field' || window.innerWidth === fitWidth) return;
    fitWidth = window.innerWidth;
    fit();
  });

  function submit(queue) {
    const text = box.value;
    if (!text.trim() || box.readOnly) return;
    box.value = '';
    fit();
    send({ type: 'send', text, queue });
  }

  box.addEventListener('input', () => {
    fit();
    send({ type: 'draft', text: box.value });
  });
  box.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;   // still picking a character
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit(event.altKey && bar.open === 'steer');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      send({ type: 'escape' });
    } else if (bar.open === 'steer') {
      send({ type: 'key' });
    }
  });
  for (const node of [mic, everyone]) {
    node.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      send({ type: 'escape' });
    });
  }
  window.addEventListener('focus', () => {
    if (role !== 'field') return;
    // Chrome clears the box when the page's own focus on this frame arrives
    // after the box took it: the frame then has the keyboard, and the box not.
    if (bar.open) takeFocus();
    tellBar({ type: 'focus', on: true });
  });
  window.addEventListener('blur', () => { if (role === 'field') tellBar({ type: 'focus', on: false }); });

  // ---- the card -------------------------------------------------------------------

  let view = { view: null };
  let drawn = 0;             // counts the views drawn, so a late answer knows its view is gone
  let armed = false;         // the card has been in plain sight for ARM_MS
  let covered = false;
  let hidden = false;        // it was in plain sight, and now something covers it
  let asking = false;        // "Delete this?" is up

  const SVG = 'http://www.w3.org/2000/svg';
  const ICONS = { close: 'M6,6l12,12M18,6L6,18', back: 'M14.5,5.5L8,12l6.5,6.5' };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  // A 24px line drawing: [[tag, attributes], ...].
  function drawing(shapes) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const [tag, attributes] of shapes) {
      const shape = document.createElementNS(SVG, tag);
      for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, String(value));
      svg.appendChild(shape);
    }
    return svg;
  }

  function icon(name, label, message) {
    const button = el('button', 'icon');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.appendChild(drawing([['path', { d: ICONS[name] }]]));
    button.dataset.does = name;
    button.addEventListener('click', () => send(message));
    return button;
  }

  // options: go (the main button), guard (waits until the card is in plain sight), off.
  function button(label, press, options = {}) {
    const node = el('button', options.go ? 'btn go' : 'btn', label);
    node.type = 'button';
    node.dataset.does = label;
    if (options.guard) node.dataset.guard = 'yes';
    node.disabled = options.off === true || (options.guard === true && !armed);
    node.addEventListener('click', () => {
      if (options.guard && (!armed || covered)) return;
      press(node);
    });
    return node;
  }

  function cap(what, meta, options = {}) {
    const node = el('div', 'cap' + (options.tone ? ' ' + options.tone : ''));
    if (options.back) node.append(icon('back', say('headsup_back', 'Back to conversations'), { type: 'list' }));
    const name = el('span', 'what', what);
    if (options.name) name.setAttribute('translate', 'no');
    node.append(name);
    if (meta) node.append(el('span', 'meta', meta));
    if (!options.plain) node.append(icon('close', say('panel_7d9eb7acb1', 'Close'), { type: 'close' }));
    return node;
  }

  function actions(...nodes) {
    const node = el('div', 'acts');
    node.append(...nodes.filter(Boolean));
    return node;
  }

  function title(text) {
    return el('h2', '', text);
  }

  const settings = (label, section = 'api-config') => button(label || line('Open provider setup'), () => send({ type: 'settings', section }));

  function copyButton(label, command) {
    return button(label, async (node) => {
      try {
        await navigator.clipboard.writeText(command);
        node.textContent = say('headsup_copied', 'Copied');
      } catch (_error) { /* the command is on the card to select */ }
    }, { go: true });
  }

  function command(text) {
    const node = el('code', 'command', text);
    node.setAttribute('translate', 'no');
    return node;
  }

  // ---- answers ----------------------------------------------------------------

  const loaded = {};
  function script(url) {
    loaded[url] = loaded[url] || new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = url;
      node.onload = resolve;
      node.onerror = () => { delete loaded[url]; reject(new Error(url)); };
      document.head.append(node);
    });
    return loaded[url];
  }

  // Markdown, with the chart and diagram libraries only for an answer that
  // has one. The plain text stands until it is ready, or if that fails.
  function answer(text, bad) {
    const node = el('div', bad ? 'answer bad' : 'answer', text);
    node.style.whiteSpace = 'pre-wrap';
    if (bad || !text) return node;
    const mine = drawn;
    (async () => {
      await Promise.all([script('../lib/marked.min.js'), script('../lib/purify.min.js')]);
      await script('markdown-renderer.js');
      if (/```mermaid\s/.test(text)) await script('../lib/mermaid.min.js');
      if (/```chart\s/.test(text)) await script('../lib/chart.min.js');
      if (mine !== drawn) return;
      node.style.whiteSpace = '';
      FSBMarkdown.applyToElement(node, text);
      size();
    })().catch(() => {});
    return node;
  }

  function returnedNote() {
    if (view.returned === 'unread') return el('p', 'say warn', line('The task ended before it read your message. It is back in the message box.'));
    if (view.returned === 'queued') return el('p', 'say warn', line('Your queued follow-up is back in the message box.'));
    return null;
  }

  // What a coding agent's run used, and who pays for it.
  function usage(used) {
    if (!used) return '';
    const paid = {
      included: () => say('headsup_included', 'Included in your subscription'),
      grok: () => say('panel_ce4f452059', 'Uses your signed-in Grok account. SuperGrok usage draws from its shared weekly allowance; extra usage may apply.'),
      usd: () => '$' + Number(used.usd).toFixed(4) + ' USD'
    }[used.billing];
    return [
      used.tokens ? say('panel_88cc87e3a4', '$COUNT$ tokens', { count: Number(used.tokens).toLocaleString() }) : '',
      paid ? paid() : ''
    ].filter(Boolean).join(' · ');
  }

  const again = (options) => button(say('entry_mic_try', 'Try again'), () => send({ type: 'retry' }), Object.assign({ go: true, off: view.busy }, options));

  function drawResult() {
    const result = view.result || {};
    const heads = {
      partial: line('Partial result'),
      failed: say('headsup_failed', 'Not finished')
    };
    const meta = [result.steps ? steps(result.steps) : '', result.ms ? clock(result.ms) : ''].filter(Boolean).join(' · ');
    const failed = result.tone === 'failed';
    const nodes = [cap(heads[result.tone] || say('headsup_result', 'Result'), meta, { tone: result.tone })];
    // A task the free trial's server refused: why, in the user's language, and the way on first.
    const trial = failed && result.trial ? trialLine(result.trial) : '';
    nodes.push(answer(trial || result.text || (failed ? line('$NAME$ stopped before the task was complete.', { name: { english: 'The agent' } }) : line('Completed')), failed));
    const used = usage(result.usage);
    if (used) nodes.push(el('p', 'say soft', used));
    nodes.push(returnedNote());
    if (trial) nodes.push(actions(button(say('headsup_settings', 'Open settings'), () => send({ type: 'settings', section: 'api-config' }), { go: true }), again({ go: false })));
    else if (failed || result.tone === 'partial') nodes.push(actions(again(), result.settings ? settings(say('headsup_settings', 'Open settings')) : null));
    return nodes;
  }

  // ---- conversations -------------------------------------------------------------

  function row(item) {
    const node = el('button', 'row');
    node.type = 'button';
    node.dataset.does = item.id;
    const words = el('span', 'two');
    // No tone: the task still works, or nothing says how it ended.
    const meta = [ago(item.at), item.agent || (item.tone ? TONES[item.tone]() : ''), item.steps ? steps(item.steps) : ''].filter(Boolean).join(' · ');
    words.append(el('b', '', item.title || say('headsup_untitled', 'Untitled task')), el('span', '', meta));
    node.append(el('span', item.tone ? 'dot ' + item.tone : 'dot'), words);
    node.addEventListener('click', () => send({ type: 'open', id: item.id, kind: item.kind }));
    return node;
  }

  function drawList() {
    const here = view.rows.filter((item) => item.here);
    const rest = view.rows.filter((item) => !item.here);
    const name = say('headsup_conversations', 'Conversations');
    if (!view.rows.length) return [cap(name, '', { plain: true }), el('p', 'say soft', say('headsup_none', 'No conversations yet'))];
    const nodes = [];
    if (here.length) nodes.push(cap(name, say('headsup_this_tab', 'this tab'), { plain: true }), ...here.map(row));
    if (rest.length) nodes.push(cap(here.length ? '' : name, say('headsup_earlier', 'earlier'), { plain: true }), ...rest.map(row));
    return nodes;
  }

  function drawConversation() {
    const nodes = [cap(view.agent || say('headsup_conversation', 'Conversation'), '', { back: true, name: !!view.agent })];
    if (view.notice) nodes.push(el('p', 'say warn', line(view.notice.text, view.notice.subs)));
    for (const message of view.messages) {
      nodes.push(message.role === 'user' ? el('div', 'asked', message.text) : answer(message.text, message.error));
    }
    if (view.steps.length) {
      const list = el('ol');
      list.append(...view.steps.map((text) => el('li', '', text)));
      const fold = el('details', 'steps');
      fold.append(el('summary', '', steps(view.steps.length)), list);
      nodes.push(fold);
    }
    const foot = asking
      ? [
          button(say('panel_e2d0a54968', 'Delete'), () => send({ type: 'delete', id: view.id, kind: view.kind }), { go: true }),
          button(line('Cancel'), () => { asking = false; draw(view); })
        ]
      : [
          view.kind === 'conversation' ? button(say('headsup_new', 'New chat'), () => send({ type: 'new' }), { off: view.busy }) : null,
          view.watch ? button(say('headsup_watch', 'Watch'), () => send({ type: 'watch', id: view.sessionId })) : null,
          view.replay ? button(say('headsup_replay', 'Replay'), () => send({ type: 'replay', id: view.sessionId }), { off: view.busy }) : null,
          button(say('panel_e2d0a54968', 'Delete'), () => { asking = true; draw(view); }, { off: view.busy })
        ];
    if (asking) nodes.push(el('p', 'say warn', say('headsup_delete_ask', 'Delete this for good?')));
    const last = actions(...foot);
    last.classList.add('end');
    nodes.push(last);
    return nodes;
  }

  // ---- why a task did not start --------------------------------------------------

  const DOCTOR = 'npx -y fsb-mcp-server@latest doctor';
  const PAIR_RESET = 'npx -y fsb-mcp-server@latest pair --reset';
  const START_REASONS = {
    adapter_unavailable: 'the provider became unavailable',
    sandbox_unavailable: 'the required sandbox could not start',
    capability_missing: 'the CLI is missing a required capability',
    isolation_unavailable: 'the private agent configuration could not be verified',
    binary_changed: 'the CLI changed while it was being checked',
    spawn_failed: 'the agent process could not be started',
    activation_failed: 'the agent process could not be verified',
    agent_protocol_drift: 'the agent spoke an unexpected protocol',
    route_lost: 'the connection to the local agent service was lost',
    daemon_shutdown: 'the local agent service shut down',
    tree_unsettled: 'an earlier agent process did not shut down',
    runtime_cleanup_failed: 'an earlier agent run was not cleaned up',
    cancelled: 'the start was cancelled'
  };

  function drawSetup() {
    const agent = view.agent || { english: 'Selected provider' };
    const code = view.code;
    const start = cap(say('headsup_not_started', 'Not started'), '', { tone: 'partial' });
    const doctor = (heading, body) => [
      start, title(line(heading)), el('p', 'say', line(body)), command(DOCTOR),
      actions(copyButton(line('Copy doctor command'), DOCTOR), again({ go: false }))
    ];
    const provider = (heading, body, subs) => [
      start, title(line(heading, { name: agent })), el('p', 'say', line(body, subs || { name: agent })),
      actions(settings(), again({ go: false }))
    ];
    switch (code) {
      case 'agent_offline':
      case 'runtime_unavailable':
        return doctor('Agent offline', 'FSB cannot reach the local agent service. Run the doctor command, then try this message again.');
      case 'bridge_session_unavailable':
        return doctor('Local agent session is unavailable', 'Run the doctor command, restart the local FSB service if prompted, then try this message again.');
      case 'agent_unpaired':
      case 'native_host_missing': {
        const install = FsbNativeHostInstallCommand.buildInstallCommand(chrome.runtime.id, navigator);
        return [
          start, title(line('Automatic connection needs the native helper')),
          el('p', 'say', line('Install or update the FSB native helper, then try this message again. FSB will connect this browser automatically.')),
          install ? command(install) : null,
          actions(install ? copyButton(line('Copy install command'), install) : null, again({ go: false }))
        ];
      }
      case 'extension_origin_mismatch':
        return [
          start, title(line('Native helper is paired with another extension')),
          el('p', 'say', line('Reset the native helper pairing, then try this message again. FSB will pair this extension automatically.')),
          command(PAIR_RESET), actions(copyButton(line('Copy reset command'), PAIR_RESET), again({ go: false }))
        ];
      case 'unsupported_provider':
        return provider('$NAME$ cannot run browser tasks', 'The selected provider does not support agents that control browser tabs. Choose a supported agent provider, then try this message again.');
      case 'auth_unauthenticated':
        return provider('$NAME$ cannot start this task', 'Sign in to $NAME$ locally, then try this message again.');
      case 'auth_unknown':
        return provider('$NAME$ cannot start this task', '$NAME$ sign-in status could not be verified. Use Test Connection in API Configuration, then try again.');
      case 'start_rejected': {
        const reason = Object.prototype.hasOwnProperty.call(START_REASONS, view.detail) ? START_REASONS[view.detail] : null;
        return reason
          ? provider('$NAME$ cannot start this task',
            '$NAME$ could not start a delegated browser run because $REASON$ ($CODE$). Test Connection may still succeed because it does not start a delegated run. Retry the message or review provider setup.',
            { name: agent, reason: { english: reason }, code: view.detail })
          : provider('$NAME$ cannot start this task',
            '$NAME$ could not pass FSB\'s final delegated-browser start checks. Test Connection may still succeed because it does not start a delegated run. Retry the message or review provider setup.');
      }
      default:
        return provider('Agent could not start this task', 'Keep this message in the composer, review the provider settings, and try again.');
    }
  }

  // The free trial's ends, in the user's language (utils/heads-up-controller.js TRIAL_ENDS).
  // Own names only, so a reason such as "constructor" reads as none.
  const TRIAL_LINES = {
    trial_spent: () => say('headsup_trial_spent', 'Your Complimentary Credits are used up. Add your own API key to keep going.'),
    trial_paused: () => say('headsup_trial_paused', 'Complimentary Credits are temporarily paused. Add your own API key to keep going now.'),
    new_id_limit: () => say('headsup_trial_day', 'No more Complimentary Credits can start on this network today. Try again tomorrow, or add your own API key.')
  };
  const trialLine = (reason) => (typeof reason === 'string' && Object.prototype.hasOwnProperty.call(TRIAL_LINES, reason) ? TRIAL_LINES[reason]() : '');

  function drawError() {
    if (view.trial && trialLine(view.trial)) {
      return [
        cap(say('headsup_not_started', 'Not started'), '', { tone: 'partial' }),
        el('p', 'say', trialLine(view.trial)),
        actions(button(say('headsup_settings', 'Open settings'), () => send({ type: 'settings', section: 'api-config' }), { go: true }), again({ go: false }))
      ];
    }
    if (view.needsKey) {
      return [
        cap(say('headsup_not_started', 'Not started'), '', { tone: 'partial' }),
        el('p', 'say', say('headsup_no_key', 'FSB needs an API key for $NAME$ before it can start a task.', { name: view.needsKey })),
        actions(button(say('headsup_settings', 'Open settings'), () => send({ type: 'settings', section: 'api-config' }), { go: true }), again({ go: false }))
      ];
    }
    return [
      cap(say('headsup_not_started', 'Not started'), '', { tone: 'failed' }),
      el('p', 'say bad', view.text || say('headsup_start_failed', 'FSB could not start this task.')),
      actions(again(), settings(say('headsup_settings', 'Open settings')))
    ];
  }

  function drawLocked() {
    const name = view.agent;
    return [
      cap(say('headsup_in_use', 'Tab in use'), '', { plain: true }),
      el('p', 'say', name
        ? say('headsup_locked_body', '$NAME$ is working with this tab. Take control to stop that and use the tab for your own task.', { name })
        : say('headsup_locked_body_other', 'Another agent is working with this tab. Take control to stop that and use the tab for your own task.')),
      view.failed ? el('p', 'say bad', say('headsup_take_failed', 'FSB could not stop the agent. Try again.')) : null,
      actions(button(say('headsup_take', 'Take control'), () => send({ type: 'take' }), { go: true }))
    ];
  }

  // ---- voice input -----------------------------------------------------------------

  const SERVICES = { openrouter: 'OpenRouter', openai: 'OpenAI' };

  // Shown before an engine hears anything for the first time, and before voice
  // mode does: on the user's own key ('continuous'), or on the free trial.
  function drawVoiceFirst() {
    const talk = view.engine === 'continuous' || view.engine === 'continuous_fsb';
    const where = view.engine === 'continuous'
      ? say('headsup_voice_first_mode', 'The mic stays on until you end it, also while a task works. What you say goes to $NAME$, which turns it into text and runs your tasks, billed to your own key. Nothing is sent while you are silent. To end it, say goodbye or press the red square.', { name: SERVICES.openrouter })
      : talk
        ? say('headsup_voice_first_mode_trial', "The mic stays on until you end it, also while a task works. What you say goes through FSB's server to OpenRouter, which turns it into text and runs your tasks, using your Complimentary Credits. FSB's server keeps none of it. Nothing is sent while you are silent. To end it, say goodbye or press the red square.")
        : SERVICES[view.engine]
          ? say('headsup_voice_first_key', 'While the mic is on, what you say goes to $NAME$ to be turned into text, billed to your own key. Nothing is sent while you are silent.', { name: SERVICES[view.engine] })
          : view.engine === 'fsb'
            ? say('headsup_voice_first_trial', "While the mic is on, what you say goes through FSB's server to OpenRouter to be turned into text, using your Complimentary Credits. FSB keeps neither the audio nor the text. Nothing is sent while you are silent.")
            : say('headsup_voice_first_browser', "Your browser's speech recognition turns what you say into text. Chrome sends the audio to Google for that.");
    return [
      cap(talk ? say('headsup_voice_mode', 'Voice mode') : say('shell_voice', 'Voice input'), ''), el('p', 'say', where), coveredNote(),
      actions(
        button(say('headsup_voice_start', 'Start listening'), () => send({ type: 'voice-go' }), { go: true, guard: true }),
        button(line('Cancel'), () => send({ type: 'close' }))
      )
    ];
  }

  // Why the mic is off, or which engine it uses from now on.
  const VOICE = {
    refused: () => [refusal(), NEXT[view.next] ? NEXT[view.next]() : ''].filter(Boolean).join(' '),
    clip_failed: () => say('headsup_voice_failed', 'FSB could not turn that into text. Try again.'),
    failing: () => say('headsup_voice_failing', 'FSB could not turn your speech into text three times in a row, so the mic is off. Check your connection, then try again.'),
    blocked: () => say('entry_mic_blocked', 'Microphone access is blocked for FSB. Open Chrome microphone settings, remove the blocked FSB entry, then try again.'),
    not_enabled: () => say('headsup_voice_not_enabled', 'The microphone was not enabled. Press the mic to try again.'),
    no_mic: () => say('entry_mic_none', 'No microphone was found. Connect or enable an input device, then try again.'),
    mic_busy: () => say('entry_mic_busy', 'The microphone is busy or unavailable. Close other recording apps, then try again.'),
    mic_refused: () => say('entry_mic_macos', 'Chrome could not access the microphone. On macOS, enable Google Chrome in System Settings → Privacy & Security → Microphone, then try again.'),
    mic_failed: () => say('entry_mic_generic', 'FSB could not access the microphone. Check Chrome and macOS microphone settings, then try again.'),
    mic_lost: () => say('headsup_voice_mic_lost', 'The microphone was disconnected, so the mic is off.'),
    unsupported: () => say('entry_mic_no_api', 'This Chrome build does not provide microphone access to extensions.'),
    speech_network: () => say('headsup_voice_speech_network', 'Speech recognition could not reach its server. Check your connection, then try again.'),
    speech_language: () => say('headsup_voice_speech_language', "Your browser's speech recognition does not support this language."),
    speech_failed: () => say('headsup_voice_speech_failed', 'Speech recognition failed. Try again.'),
    // Safari, where FSB's Mac app hears the microphone and macOS grants it.
    mac_mic_off: () => say('headsup_voice_mac_off', 'The microphone is off for FSB. Turn FSB on in System Settings, under Privacy & Security, then Microphone, and press the mic again.'),
    mac_app_silent: () => say('headsup_voice_mac_silent', "FSB's Mac app did not answer. Open the FSB app once, then press the mic again."),
    mac_mic_failed: () => say('headsup_voice_mac_failed', "FSB could not open the Mac's microphone. Check the input in System Settings, under Sound, then try again."),
    no_engine: () => say('headsup_voice_no_engine', 'Voice input in Safari needs an OpenRouter or OpenAI API key that works, or Complimentary Credits. Add or check your key in API Configuration.'),
    // The user chose that FSB hears only them.
    no_engine_me: () => say('lang_voice_no_engine_me', "With Only me, FSB needs your own key or Complimentary Credits to hear you. Browser speech recognition can't tell voices apart."),
    no_voice: () => say('lang_voice_no_voice', "FSB can't check your voice, so it hears nobody. Record your voice.")
  };
  // The one thing a card's reader can do about it. A key of one's own is the
  // way on from a free trial that is over or held back, and from a key that was refused.
  const VOICE_DOES = {
    refused: () => ((view.service === 'fsb' ? trialLine(view.reason) : view.reason !== 'missing_model') ? settings(say('headsup_settings', 'Open settings')) : null),
    no_engine: () => settings(say('headsup_settings', 'Open settings')),
    // Whoever picked the browser's recognition changes that, and the others need a key.
    no_engine_me: () => settings(say('headsup_settings', 'Open settings'), view.picked === true ? 'advanced' : undefined),
    no_voice: () => settings(say('headsup_settings', 'Open settings'), 'your-voice'),
    mac_mic_off: () => button(say('headsup_voice_mac_settings', 'Open System Settings'), () => send({ type: 'mic-settings' }))
  };
  const NEXT = {
    openai: () => say('headsup_voice_next_openai', 'The mic now uses your OpenAI key.'),
    fsb: () => say('headsup_voice_next_fsb', 'The mic now uses your Complimentary Credits.'),
    browser: () => say('headsup_voice_next_browser', "The mic now uses your browser's speech recognition.")
  };
  function refusal() {
    // The free trial's server says why in its own words: over, paused, a full day, or not there.
    if (view.service === 'fsb') return trialLine(view.reason) || say('headsup_trial_unavailable', 'Complimentary Credits are not available right now.');
    const name = { name: SERVICES[view.service] || '' };
    if (view.reason === 'auth') return say('headsup_voice_auth', '$NAME$ did not accept your API key.', name);
    if (view.reason === 'billing') return say('headsup_voice_billing', '$NAME$ refused the request: the account is out of credit, or the key has reached its limit.', name);
    return say('headsup_voice_no_model', "$NAME$ does not offer FSB's speech model to your key.", name);
  }

  function drawVoice() {
    if (view.why === 'first') return drawVoiceFirst();
    const known = Object.prototype.hasOwnProperty.call(VOICE, view.why) ? view.why : 'mic_failed';
    const notice = VOICE[known]();
    // A refused key with no engine left after it (next 'none') has nothing to press the mic for.
    const lost = view.lost === true || (known === 'refused' && view.next !== 'none');
    const does = VOICE_DOES[known] ? VOICE_DOES[known]() : null;
    return [
      cap(say('shell_voice', 'Voice input'), '', { tone: 'partial' }),
      el('p', 'say', lost ? say('shell_voice_dictate_again', '$NOTICE$ Press the mic to dictate again.', { notice }) : notice),
      does ? actions(does) : null
    ];
  }

  // ---- a task handed to a coding agent ---------------------------------------------

  function drawConsent() {
    const name = view.agent || { english: 'The agent' };
    const box = el('input');
    box.type = 'checkbox';
    box.disabled = view.working === true;
    const trust = el('label', 'check');
    trust.append(box, el('span', '', line('Trust $NAME$ for future runs', { name })));
    return [
      cap(say('headsup_permission', 'Permission'), ''),
      title(line('Let $NAME$ control this browser?', { name })),
      el('p', 'say', line('$NAME$ may drive FSB browser tools for this task.', { name }) + ' '
        + line('It cannot edit files, run shell commands, or fetch arbitrary URLs.')),
      trust,
      el('p', 'say soft', line('This turns off confirmation for future $NAME$ runs on this browser.', { name })),
      view.failed ? el('p', 'say bad', line(view.failed === 'trust_storage_failed'
        ? 'Confirmation preference could not be saved. Try again or continue without trust.'
        : 'The agent could not be started. Review the permission and try again.')) : null,
      coveredNote(),
      actions(
        button(line('Allow & start $NAME$', { name }), () => send({ type: 'consent', allow: true, trust: box.checked }), { go: true, guard: true, off: view.working }),
        button(line('Cancel'), () => send({ type: 'consent', allow: false }), { off: view.working })
      )
    ];
  }

  function agentFailure(code, name) {
    if (code === 'tree_unsettled') return say('headsup_agent_alive', 'FSB could not confirm that $NAME$ has stopped. It may still be working.', { name });
    const lines = {
      provider_error: '$NAME$ reported an error before completing this task. Raw provider output was not retained.',
      daemon_restart_lost_run: 'The previous agent process was stopped and was not reattached. Start a new task when the local service is ready.',
      resume_ownership_lost: 'FSB could not return this tab to $NAME$, so the run ended and the tab remains under your control.',
      hold_expired: 'FSB could not return this tab to $NAME$, so the run ended and the tab remains under your control.',
      wall_clock_timeout: '$NAME$ ran past the time limit for this task.',
      event_silence_timeout: '$NAME$ stopped sending updates, so FSB ended the run.',
      agent_offline: '$NAME$ is not reachable. Start the local FSB service, then try this message again.',
      unsupported_provider: '$NAME$ cannot run browser tasks. Choose a supported agent provider in Settings.'
    };
    return line(Object.prototype.hasOwnProperty.call(lines, code) ? lines[code] : '$NAME$ stopped before the task was complete.', { name });
  }

  function drawAgent() {
    const run = view.run || {};
    const name = run.name || { english: 'The agent' };
    const who = run.name || line(name.english);
    if (['failed', 'restart_lost'].includes(run.state)) {
      return [
        cap(who, run.calls ? steps(run.calls) : '', { tone: 'failed', name: !!run.name }),
        el('p', 'say bad', agentFailure(run.code, name)),
        run.code ? codeNote(run.code) : null,
        returnedNote(),
        actions(again(), settings())
      ];
    }
    const nodes = [cap(who, line('Working'), { name: !!run.name, plain: true })];
    const recent = run.recent || [];
    if (!recent.length) nodes.push(el('p', 'say soft', line('Starting agent')));
    recent.forEach((call, index) => {
      const item = el('div', 'row');
      item.style.cursor = 'default';
      const words = el('span', 'two');
      words.append(el('b', '', call.text));
      item.append(el('span', 'dot ' + (call.failed ? 'failed' : index === recent.length - 1 ? 'live' : 'done')), words);
      nodes.push(item);
    });
    nodes.push(actions(button(say('entry_stop', 'Stop'), () => send({ type: 'stop' }))));
    return nodes;
  }

  function codeNote(text) {
    const node = el('p', 'say soft', text);
    node.setAttribute('translate', 'no');
    return node;
  }

  // ---- replaying a recorded session --------------------------------------------------

  const count = (n, one, many) => line(n === 1 ? one : many, { count: n });

  function drawReplay() {
    const nodes = [cap(say('headsup_replay', 'Replay'), view.preview ? steps(view.preview.steps.length) : '')];
    if (view.failed) nodes.push(el('p', 'say bad', line('Failed to start replay: $ERROR$', { error: { english: view.failed } })));
    if (!view.preview) return nodes;
    const { tabs, writes, high, executable, truncated, total } = view.preview;
    if (truncated) {
      nodes.push(el('p', 'say', line('This recording is inspect-only because only the latest $LATEST$ of $TOTAL$ recorded calls are available. Earlier browser state cannot be reconstructed safely.',
        { latest: view.preview.steps.length, total })));
    } else if (!executable) {
      nodes.push(el('p', 'say', line('This recording is verified for inspection, but it has no executable steps.')));
    } else {
      nodes.push(el('p', 'say', [
        view.requestId
          ? count(tabs, 'An MCP client requested this replay in $COUNT$ fresh tab.', 'An MCP client requested this replay in $COUNT$ fresh tabs.')
          : count(tabs, 'Replay this verified timeline in $COUNT$ fresh tab?', 'Replay this verified timeline in $COUNT$ fresh tabs?'),
        high
          ? count(high, 'One approval covers only the exact verified manifest, including $COUNT$ high-impact step.', 'One approval covers only the exact verified manifest, including $COUNT$ high-impact steps.')
          : writes ? line('One approval covers only the exact verified manifest.') : line('The timeline contains only read and navigation steps.')
      ].join(' ')));
    }
    const list = el('ol');
    const risks = {
      write: () => say('headsup_risk_write', 'changes something'),
      high: () => say('headsup_risk_high', 'high impact'),
      blocked: () => say('headsup_risk_blocked', 'not replayed')
    };
    for (const step of view.preview.steps) {
      const item = el('li', '', step.label);
      if (step.risk) item.append(' ', el('small', '', '· ' + risks[step.risk]()));
      list.append(item);
    }
    const fold = el('details', 'steps');
    fold.open = high > 0;
    fold.append(el('summary', '', say('panel_1de3df70dd', 'Steps')), list);
    nodes.push(fold, coveredNote());
    const can = executable && !truncated;
    nodes.push(actions(
      can ? button(line('Approve replay'), () => send({ type: 'replay-go' }), { go: true, guard: true, off: view.busy || view.working }) : null,
      button(line('Cancel'), () => send({ type: 'replay-cancel' }), { off: view.working })
    ));
    return nodes;
  }

  function drawDecision() {
    const choose = (decision) => () => send({ type: 'replay-decide', decision });
    return [
      cap(say('headsup_replay', 'Replay'), say('headsup_paused', 'paused'), { tone: 'partial', plain: true }),
      el('p', 'say', line('Replay paused before a potentially duplicated write.')),
      el('p', 'say soft', view.stepNumber + '. ' + view.label + (view.error ? ': ' + view.error : '')),
      view.failed ? el('p', 'say bad', line('Could not apply replay decision: $ERROR$', { error: { english: view.failed } })) : null,
      actions(
        button(line('Retry'), choose('retry'), { go: true, off: view.working }),
        button(say('copy_28d03596d2', 'Skip'), choose('skip'), { off: view.working }),
        button(say('entry_stop', 'Stop'), choose('stop'), { off: view.working })
      )
    ];
  }

  // ---- drawing ---------------------------------------------------------------------

  const VIEWS = {
    list: drawList, conversation: drawConversation, result: drawResult, locked: drawLocked, error: drawError,
    setup: drawSetup, consent: drawConsent, agent: drawAgent, replay: drawReplay, 'replay-decision': drawDecision, voice: drawVoice
  };

  const sameCard = (a, b) => a.view === b.view && (a.id || '') === (b.id || '') && (a.why || '') === (b.why || '') && (a.engine || '') === (b.engine || '');

  function draw(message) {
    const before = view;
    view = message;
    if (!Object.prototype.hasOwnProperty.call(VIEWS, view.view || '')) return;   // the bar hides the card
    const same = sameCard(before, view);
    if (!same) {
      asking = false;
      arm();
    }
    drawn += 1;
    const top = card.scrollTop;
    const held = document.activeElement && inner.contains(document.activeElement) ? document.activeElement.dataset.does : null;
    const open = !!inner.querySelector('details[open]');
    // Read out as it comes in, but not a list someone opened or a live feed.
    inner.setAttribute('aria-live', ['list', 'agent'].includes(view.view) ? 'off' : 'polite');
    card.hidden = false;
    inner.replaceChildren(...VIEWS[view.view]().filter(Boolean));
    if (same && open) inner.querySelector('details')?.setAttribute('open', '');
    if (held) Array.from(inner.querySelectorAll('[data-does]')).find((node) => node.dataset.does === held)?.focus();
    size();
    card.scrollTop = same ? top : view.view === 'conversation' ? inner.scrollHeight : 0;
  }

  // The page's card takes its size from here. A frame that is not on screen
  // yet runs no observers, so the first size is read right after drawing, at
  // the width it is about to get.
  function size() {
    if (!drawn || !view.view) return;
    const wide = !!inner.querySelector('table, pre, .fsb-chart, .mermaid-container');
    if (wide && window.innerWidth < WIDE && !size.widened) inner.style.width = WIDE + 'px';
    const height = Math.min(inner.offsetHeight, view.view === 'list' ? MAX_LIST : MAX_CARD);
    inner.style.width = '';
    size.widened = wide;
    tellBar({ type: 'size', height, wide });
  }
  new ResizeObserver(() => { if (role === 'card') size(); }).observe(inner);

  // ---- a card someone could cover -----------------------------------------------------

  let armTimer = null;

  function coveredNote() {
    const node = el('p', 'say warn', say('entry_vault_sheet_covered', 'Partly covered by the page'));
    node.id = 'covered';
    node.hidden = !hidden;
    return node;
  }

  function setArmed(on) {
    armed = on;
    for (const node of inner.querySelectorAll('[data-guard]')) node.disabled = !on || view.working === true || view.busy === true;
  }

  function arm() {
    clearTimeout(armTimer);
    setArmed(false);
    if (!covered) armTimer = setTimeout(() => setArmed(true), ARM_MS);
  }

  new IntersectionObserver((entries) => {
    const entry = entries[entries.length - 1];
    const plain = typeof entry.isVisible === 'boolean' ? entry.isVisible : entry.isIntersecting;
    if (covered === !plain) return;
    covered = !plain;
    hidden = covered && armed;
    const note = document.getElementById('covered');
    if (note) note.hidden = !hidden;
    arm();
  }, { trackVisibility: true, delay: 100, threshold: [0, 1] }).observe(card);

  document.addEventListener('keydown', (event) => {
    if (role !== 'card' || event.key !== 'Escape') return;
    event.preventDefault();
    if (asking) {
      asking = false;
      draw(view);
    } else send({ type: 'escape' });
  });

  if (locale) {
    const relabel = () => {
      if (role === 'field') { nameBox(); drawMic(); fit(); }
      else if (role === 'card' && view.view) draw(view);
    };
    locale.boot().then(relabel).catch(() => {});
    locale.onChange(relabel);
  }
})();
