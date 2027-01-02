/**
 * Heads up: what the autopilot shows on the page, as the service worker keeps
 * it (self.fsbHeadsUp). The user types a task in a bar at the bottom of the
 * page, steers or stops it there, and reads the answer in a card above it.
 *
 * Who draws what. A page and its frames die on every navigation, so the state
 * lives here, one entry per tab, in memory and in chrome.storage.session:
 *   content/heads-up.js   the bar's buttons around the status pill. It gets
 *                         `pageState` (no text the user typed and no answer)
 *                         and sends { action: 'headsUp', do } messages;
 *   ui/heads-up.html      two extension frames in that bar: 'field' (the text
 *                         box) and 'card' (answers, conversations, prompts).
 *                         Keys typed in a page's own shadow root reach the
 *                         page's listeners (design-system/decisions/0009),
 *                         so all text goes through these frames.
 *
 * Trust. A page can embed ui/heads-up.html too. A frame therefore proves
 * itself: this worker mints a random token per tab and role, the content
 * script hands it to the frame it made (postMessage to the extension's own
 * origin), and the frame presents it over the 'fsb-heads-up' port. A frame
 * without the token gets nothing and can start nothing. A token belongs to
 * the first document that presents it.
 *
 * Runs. The bar starts a task with the same messages the extension's pages
 * send (deps.dispatch), and learns how it ended from the worker's lifecycle
 * bus. Three kinds of run show in a tab:
 *   own      started here. The user can steer it (run.steerable) and stop it;
 *   agent    handed to a coding agent from here (run.kind 'agent'): Stop, and
 *            its feed in the card;
 *   outside  another agent, over MCP: Stop only. Nothing is stored for it.
 *
 * Text a run never read. A message a run took but ended before reading comes
 * back into the text box and never runs on its own. One that reaches a run
 * after it ended is the next task. A queued follow-up runs when the task ends,
 * or comes back after a stop. A message for a task that is still starting waits
 * (`held`) and goes to its run. A start that does not happen gives back all of
 * its text.
 *
 * Voice mode (utils/voice-session.js). A sentence spoken to FSB starts a task
 * (`start` with `spoken`), goes to the one that works (`say`) or waits for its
 * end. A task may start on the first words of its sentence: it is `open` until
 * the whole of it is known (`heard`), and ends without a trace when the words
 * were not meant for FSB (`drop`). Tasks of voice mode have an engine of their
 * own. The words reach the page only for the pill's line, and are not kept. For
 * a voice FSB is told to ignore nothing of this moves, as if nobody had spoken.
 *
 * Typing hold. While the user types in the steer box, a call of the run that
 * needs the keyboard waits (`hold`): FSB's keys and the user's would mix. It
 * ends when the box closes, or after TYPING_IDLE_MS without a key. Other
 * calls go on; one that acts on the page only waits for a short pause in the
 * typing, so its click does not take the focus in the middle of a word.
 *
 * createHeadsUp(deps) makes an instance. deps, all from background.js:
 *   chrome            storage, runtime and tabs;
 *   log, tabStore     utils/conversation-log.js and utils/tab-conversations.js;
 *   dispatch(request) runs one of the worker's message handlers, as a page of
 *                     the extension would call it;
 *   deliver(tabId, message, { inject })  sends to the tab's top frame;
 *   status(tabId, data)                  the status pill's line;
 *   missingKey()             the AI provider that still needs a key, or '';
 *   trialOver()              'trial_spent' once the free trial the tasks run
 *                            on is used up, else '';
 *   restricted(url), openPanel(tab, section), openTab(url);
 *   searchHome(tabId)        the homepage of the browser's search engine, asked
 *                            for through that tab, or ''. Null where the browser
 *                            has no way to ask;
 *   chosenHome()             the homepage of the engine the user picked in the
 *                            Control Panel, or '', where searchHome is null (Safari);
 *   liveSession(tabId)       the FSB session working in a tab, or null;
 *   sessionInfo(sessionId)   { steps } while the run is known, else null;
 *   delegation(id)           a delegated run's snapshot, or null;
 *   foreignOwner(tabId)      { agentId, label, working, delegationId } of the
 *                            outside agent holding a tab, or null;
 *   stopOutside(tabId)       stops an outside agent's use of a tab;
 *   describe(tool, params)   a step in words;
 *   replayLabel(step)        a recorded step in words;
 *   restored()               settles once the worker has restored its sessions;
 *   canAsk                   false, or a function that says so: a build without
 *                            the built-in autopilot, or Enterprise mode is on;
 *   held()                   whether Enterprise mode holds the autopilot. The bar
 *                            asks nothing then, but shows a replay to approve;
 *   policyReady()            settles once the worker knows that;
 *   voice()                  utils/voice-session.js, the mic in the text box, or null;
 *   micSettings()            opens the system's microphone settings, where the
 *                            microphone is not the browser's (Safari);
 *   now, sleep               a clock and a timer, for tests.
 */
(function (root) {
  'use strict';

  const PORT = 'fsb-heads-up';
  const PAGE = 'ui/heads-up.html';
  const KEY = 'fsbHeadsUp';
  const ROLES = Object.freeze(['field', 'card']);
  const MAX_TEXT = 20000;
  const LIST_LIMIT = 60;
  const STEP_LIMIT = 40;
  // The hold ends this long after the last key, so a box left open cannot
  // stop a run for good.
  const TYPING_IDLE_MS = 60000;
  // A call that acts on the page without typing waits for a pause this long.
  const TYPING_PAUSE_MS = 600;
  const TYPING_PAUSE_MAX_MS = 5000;
  const POLL_MS = 150;
  const SAID_CHARS = 120;      // of the user's spoken words, for the pill
  const END_CHARS = 300;       // of an answer, for what sorts the next spoken sentence

  // Whether the icon opens the search engine's homepage where the bar cannot be
  // drawn (Advanced Settings, on by default). Off, it opens the Control Panel.
  const SEARCH_KEY = 'fsbIconOpensSearch';
  // A tab with nothing on it to lose.
  const EMPTY_TAB = /^(?:about:(?:blank|newtab)|favorites:\/\/.*|(?:chrome|edge|brave):\/\/(?:newtab|new-tab-page(?:-third-party)?)\/?)?$/;

  const REFUSED = 'refused';

  // Who holds the tabs of the bar's own runs (utils/agent-registry.js getOrRegisterLegacyAgent).
  const OWN_AGENT = 'legacy:headsup';

  // What the pill says when it took a message.
  const TAKEN = Object.freeze({ statusText: 'Got it' });
  const QUEUED = Object.freeze({ statusText: 'Queued for when this task ends' });

  // A page's address without its query, for comparing. Safari writes the
  // extension's own host in capitals in runtime.getURL() and in small letters
  // elsewhere, so that host alone is compared without regard to case.
  function pageAddress(value) {
    return String(value || '').split(/[?#]/)[0]
      .replace(/^(safari-web-extension:\/\/)([^/]*)/i, (_match, scheme, host) => scheme.toLowerCase() + host.toLowerCase());
  }

  function plainText(value, max) {
    const text = typeof value === 'string' ? value : '';
    return text.length > (max || MAX_TEXT) ? text.slice(0, max || MAX_TEXT) : text;
  }

  function joinText(first, second) {
    const a = String(first || '').trim();
    const b = String(second || '').trim();
    return a && b ? a + '\n' + b : a || b;
  }

  function blank() {
    return {
      open: null,          // 'ask', 'steer' or null
      draft: '',           // the text box, kept when it closes
      queue: '',           // a follow-up for when the task ends
      spokenQueue: false,  // all of it was spoken in voice mode
      held: '',            // a message for the task that is starting
      returned: null,      // 'unread' or 'queued': the draft holds text a run did not take
      run: null,           // { kind, sessionId, task, startedAt, steerable, conversationId, spoken, open, before }; before: standing(), one per tab it has been in
      starting: null,      // { id, task, agent } between Send and the run's first answer; agent: it takes no messages
      result: null,        // { tone, text, task, steps, ms, sessionId, ... }; quiet: it has no card
      card: null,          // { view, ... }
      locked: null,        // { agentId, label } while an outside agent holds the tab
      home: '',            // the search homepage the icon opened here, until a click elsewhere
      outside: false,      // an agent the bar did not start works in the tab (outside); not stored
      behind: false,       // the user is on another tab of its window (look), while this one glows
      seen: [],            // conversations used in this tab, newest first
      tokens: {},          // role -> token
      docs: {}             // role -> the document that presented it
    };
  }

  // Tabs with nothing to remember are not stored.
  function worthKeeping(st) {
    return !!(st.open || st.draft || st.queue || st.run || st.starting || st.result || st.card || st.seen.length);
  }

  // A start that does not happen gives back all of its text, in the order it was
  // written. The first words of a sentence are not kept: the rest of it is coming.
  function undoStart(st) {
    const text = [st.held, st.queue].reduce(joinText, st.starting.open ? '' : st.starting.task);
    Object.assign(st, { starting: null, held: '', queue: '' });
    return text;
  }

  // "Done" and nothing else: the answer of a spoken task that asked nothing.
  const bareDone = (text) => /^[\s*_"']*done[\s*_"'.!]*$/i.test(text);
  const endsInQuestion = (text) => /[?？؟][\s"'”’»)\]*_]*$/.test(text);

  // The card of the answer that stands in the tab. A quiet one has none: the pill says it all.
  const resultCard = (st) => (st.result && !st.result.quiet ? { view: 'result' } : null);

  // The reasons FSB's server gives for refusing a task on the free trial that
  // a key of the user's own gets around (utils/fsb-trial.js): the trial is
  // used up, paused for a while, or this network began too many trials today.
  // ui/heads-up.js has a line for each.
  const TRIAL_ENDS = ['trial_spent', 'trial_paused', 'new_id_limit'];
  // The one that is for good, which a start knows before it asks the server.
  const TRIAL_OVER = 'trial_spent';

  function addToQueue(st, words, spoken) {
    st.spokenQueue = !!spoken && (!st.queue || st.spokenQueue);
    st.queue = joinText(st.queue, words);
  }

  function createHeadsUp(deps) {
    const chromeApi = deps.chrome;
    const log = deps.log;
    const tabStore = deps.tabStore;
    const now = deps.now || Date.now;
    const sleep = deps.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const canAsk = () => (typeof deps.canAsk === 'function' ? deps.canAsk() !== false : deps.canAsk !== false);
    const voice = () => (canAsk() && deps.voice ? deps.voice() || null : null);
    // Whether voice mode listens in the tab.
    const talking = (tabId) => ['listening', 'hearing'].includes(voice() ? voice().live(tabId) : null);

    const tabs = new Map();      // tabId -> state
    const ports = new Map();     // tabId -> { field, card }
    const typing = new Map();    // tabId -> { openedAt, keyAt }
    const sent = new Map();      // tabId -> { card, text }: the card that stands in it, as it was last sent
    let loading = null;
    let restored = false;        // the worker knows its sessions again
    let writes = Promise.resolve();
    let dirty = false;

    function randomId() {
      const bytes = new Uint8Array(18);
      root.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }

    // ---- state ---------------------------------------------------------------

    function ready() {
      if (!loading) {
        loading = (async () => {
          if (deps.policyReady) await deps.policyReady();
          let stored = null;
          try { stored = (await chromeApi.storage.session.get(KEY))[KEY]; } catch (_error) { /* starts empty */ }
          const entries = stored && stored.v === 1 && stored.tabs && typeof stored.tabs === 'object' ? stored.tabs : {};
          const undone = [];
          for (const id of Object.keys(entries)) {
            const tabId = Number(id);
            if (!Number.isInteger(tabId) || tabs.has(tabId)) continue;
            // A start that was cut off by a restart is over: its text comes back.
            const st = Object.assign(blank(), entries[id]);
            if (st.starting) {
              st.draft = joinText(undoStart(st), st.draft);
              undone.push(tabId);
            }
            tabs.set(tabId, st);
          }
          Promise.resolve(deps.restored && deps.restored()).then(() => { restored = true; });
          if (voice()) await voice().ready();   // a text box shows its mic from the start
          // Their pages still show a task at work, in the tab's icon too.
          for (const tabId of undone) push(tabId).catch(() => { /* no page there */ });
        })();
      }
      return loading;
    }

    function at(tabId) {
      let st = tabs.get(tabId);
      if (!st) {
        st = blank();
        tabs.set(tabId, st);
      }
      return st;
    }

    // One write at a time; changes made during a write go out in the next.
    function save() {
      if (dirty) return writes;
      dirty = true;
      writes = writes.then(async () => {
        dirty = false;
        const out = {};
        for (const [tabId, st] of tabs) if (worthKeeping(st)) out[tabId] = st;
        await chromeApi.storage.session.set({ [KEY]: { v: 1, tabs: out } });
      }).catch(() => { /* the state in memory stands */ });
      return writes;
    }

    function tabOfSession(sessionId) {
      if (!sessionId) return null;
      for (const [tabId, st] of tabs) if (st.run && st.run.sessionId === sessionId) return tabId;
      return null;
    }

    function tabOfDelegation(delegationId) {
      if (!delegationId) return null;
      for (const [tabId, st] of tabs) if (st.run && st.run.delegationId === delegationId) return tabId;
      return null;
    }

    // ---- what the page and the frames see --------------------------------------

    // A card goes with what it belongs to: a run, an answer or the open bar.
    // One with only the bar behind it, such as a conversation or a question,
    // hides when the bar closes and is back when it opens. A request that came
    // on its own (`asks`) stays until it is answered.
    function cardUp(st) {
      return !!st.card && !!(st.open || st.run || st.starting || st.result || st.card.asks);
    }

    // For the content script: which buttons and frames to show. No text the
    // user typed and no answer crosses here.
    function pageState(tabId) {
      const st = at(tabId);
      const running = !!st.run || !!st.starting;
      const card = cardUp(st);
      const steerable = !!st.run && st.run.steerable === true;
      // A task that starts takes messages too. A coding agent's run takes none,
      // but a box with unsent text stays: the next keys would go to the page.
      const takesText = steerable || !!st.starting || (!!st.run && !!st.draft.trim());
      // The mark on the tab (content/tab-glow.js): whoever works here, then, while
      // the user is on another tab, the answer of a task sent from the bar. An
      // outside agent has none to show, and a stop gets no mark.
      const answered = !!st.result && st.result.tone !== 'stopped';
      return {
        canAsk: canAsk(),
        glow: running || st.outside ? 'working' : answered ? 'answer' : null,
        behind: st.behind === true,
        open: st.open,
        field: st.open === 'ask' || (st.open === 'steer' && takesText),
        locked: !!(st.locked && st.open === 'ask'),
        running,
        own: !!st.run || !!st.starting,
        steerable,
        card,
        list: card && st.card.view === 'list',
        waits: card && !!st.card.asks && !st.open && !running && !st.result,   // the pill has nothing else to say
        voice: voice() ? voice().live(tabId) : null,
        unlocked: !!voice() && voice().unlocked(tabId),   // FSB could not tell who spoke
        result: st.result && !running
          ? { tone: st.result.tone, ms: st.result.ms || 0, id: st.result.id || st.result.sessionId || '' }
          : null
      };
    }

    function fieldState(tabId) {
      const st = at(tabId);
      let hint = 'ask';
      if (st.open === 'steer') hint = 'steer';
      else if (st.locked) hint = 'locked';
      else if (st.result || (st.card && st.card.view === 'conversation')) hint = 'follow';
      const mic = voice() && !st.locked ? voice().mic(tabId) : null;
      if (mic && mic.state === 'on') hint = 'listening';
      return {
        type: 'state', open: st.open, hint, agent: st.locked ? st.locked.label : '', mic,
        unlocked: !!mic && voice().unlocked(tabId),
        opens: !!mic && voice().opens(tabId)   // "Listen to everyone" would let more people be heard
      };
    }

    // A run can have a thousand entries, and the card is sent again for each new
    // one: it gets a count and the last few.
    function agentRun(delegationId) {
      const snapshot = deps.delegation(delegationId);
      if (!snapshot) return null;
      const calls = (snapshot.entries || []).filter((entry) => entry.kind === 'tool-call' && entry.tool && entry.tool.status !== 'succeeded');
      return {
        name: (snapshot.provider && snapshot.provider.label) || '',
        state: snapshot.state,
        code: (snapshot.terminal && snapshot.terminal.code) || '',
        calls: calls.length,
        recent: calls.slice(-6).map((entry) => ({ text: entry.title || entry.tool.name, failed: entry.tool.status === 'failed' }))
      };
    }

    async function cardState(tabId) {
      const st = at(tabId);
      const card = st.card;
      if (!card) return { type: 'card', view: null };
      const base = { type: 'card', view: card.view, busy: !!st.run || !!st.starting, returned: st.returned };
      if (card.view === 'list') return Object.assign(base, { rows: await listRows(tabId) });
      if (card.view === 'conversation') return Object.assign(base, await conversationView(tabId, card));
      if (card.view === 'result') return Object.assign(base, { result: st.result });
      if (card.view === 'locked') return Object.assign(base, { agent: st.locked ? st.locked.label : '', failed: card.failed === true });
      if (card.view === 'agent') return Object.assign(base, card, { run: agentRun(card.delegationId) });
      return Object.assign(base, card);
    }

    function post(tabId, role, message) {
      const port = ports.get(tabId) && ports.get(tabId)[role];
      if (!port) return false;
      try {
        port.postMessage(message);
        return true;
      } catch (_error) {
        return false;
      }
    }

    // Sends the tab its state. `inject` puts the content scripts in first when
    // the page has none, which only a click by the user asks for.
    async function push(tabId, options) {
      const st = at(tabId);
      // An answer without a card has no close button: it goes when voice mode does.
      if (st.result && st.result.quiet && !st.open && !talking(tabId)) {
        st.result = null;
        setConversation(tabId, null);
      }
      // No box to ask in while the autopilot is off, however it came to be
      // open. What is written in it stays, for when the autopilot is back.
      if (st.open === 'ask' && !canAsk()) Object.assign(st, { open: null, locked: null });
      save();
      if (!st.open && voice()) voice().closed(tabId);   // dictation goes with the box
      post(tabId, 'field', fieldState(tabId));
      if (!cardUp(st)) sent.delete(tabId);   // the page hides it, and it is drawn when it comes back
      if (st.card) {
        const pending = ++cardSequence;
        cardState(tabId).then((state) => {
          if (pending === cardSequence || state.view === (at(tabId).card && at(tabId).card.view)) postCard(tabId, state);
        }).catch(() => {});
      }
      const inject = !!(options && options.inject);
      const state = pageState(tabId);
      if (state.glow) look(tabId).catch(() => { /* the next push looks again */ });
      return deps.deliver(tabId, { action: 'headsUp', state }, { inject });
    }
    let cardSequence = 0;

    // In voice mode a push comes whenever somebody speaks near the microphone. A card that stands
    // as it was is not sent again: it would be drawn anew, with its charts, and read out once more.
    function postCard(tabId, state) {
      const st = at(tabId);
      const text = JSON.stringify(state);
      const last = sent.get(tabId);
      if (last && last.card === st.card && last.text === text) return;
      if (post(tabId, 'card', state) && cardUp(st)) sent.set(tabId, { card: st.card, text });
    }

    // Sends the tab what its icon is to say, and nothing else: the pill on the
    // page may be an outside agent's, or show how a task ended.
    function mark(tabId) {
      const { glow, behind, result } = pageState(tabId);
      return deps.deliver(tabId, { action: 'headsUp', mark: { glow, behind, id: result ? result.id : '' } }, { inject: false });
    }

    // Whether the user is on another tab than one that glows. The page cannot
    // tell: while an agent works in a tab, Chrome has it act as a visible one
    // (utils/visibility-lease.js). `tell`: the page does not know of the mark yet.
    async function look(tabId, tell) {
      const tab = await tabOf(tabId);
      const st = tabs.get(tabId);
      if (!tab || !st || !pageState(tabId).glow) return;
      const behind = tab.active === false;
      if (st.behind === behind && !tell) return;
      st.behind = behind;
      save();
      await mark(tabId);
    }

    /**
     * An agent the bar did not start works in the tab, or no longer does: a
     * client over MCP, a task it started with run_task, or a coding agent in a
     * tab of its own. It is told by the entry that keeps the agent's pill
     * between its calls (utils/mcp-visual-session-lifecycle.js), so the mark
     * goes with the pill: at the agent's last call, or a minute after it went
     * quiet. The bar knows its own runs better, and they come here too.
     */
    async function outside(tabId, agentId, working) {
      if (agentId === OWN_AGENT) return;
      await ready();
      if (working) {
        const st = at(tabId);
        if (st.outside) return;   // each of its calls comes here
        st.outside = true;
        await look(tabId, true);
        return;
      }
      // A restarted worker has no state for the tab, and its page may still show the mark.
      const st = tabs.get(tabId);
      if (st) st.outside = false;
      if (st) await mark(tabId);
      else await deps.deliver(tabId, { action: 'headsUp', mark: { glow: null, behind: false, id: '' } }, { inject: false });
    }

    /** chrome.tabs.onActivated: the user, or FSB, went to another tab. */
    async function onActivated() {
      await ready();
      await Promise.all(Array.from(tabs.keys()).filter((tabId) => pageState(tabId).glow).map((tabId) => look(tabId)));
    }

    function setDraft(tabId, text) {
      at(tabId).draft = plainText(text);
      post(tabId, 'field', { type: 'draft', text: at(tabId).draft });
    }

    /**
     * What voice input has to say: where the audio goes, or what went wrong.
     * `always`: voice mode, which goes on while the box is closed.
     */
    function voiceCard(tabId, card, { always = false } = {}) {
      const st = at(tabId);
      if (always && !st.open && !st.run && !st.starting) st.open = 'ask';
      if (st.open || always) st.card = Object.assign({ view: 'voice' }, card);
      return push(tabId);
    }

    /** The end of what the user is saying, for the pill's line. */
    function said(tabId, text) {
      const all = Array.from(plainText(text));
      const end = all.slice(-SAID_CHARS).join('');
      deps.deliver(tabId, { action: 'headsUp', said: all.length > SAID_CHARS ? '…' + end.replace(/^\S*\s+/, '') : end }, { inject: false });
    }

    /** A setting changed what the text boxes show. */
    async function refreshFields() {
      await ready();
      for (const [tabId, st] of tabs) if (st.open) post(tabId, 'field', fieldState(tabId));
    }

    // ---- conversations ---------------------------------------------------------

    const withLog = (change) => log.update(chromeApi.storage.local, change);

    async function append(conversationId, role, text, extra) {
      if (!conversationId || !text) return;
      try {
        await withLog((envelope) => {
          if (extra && extra.terminal && log.hasTerminalForSession(envelope, conversationId, extra.sessionId)) return false;
          return log.appendMessage(envelope, conversationId, Object.assign({
            role, content: text, timestamp: now(), kind: 'text'
          }, extra || {}));
        });
      } catch (_error) { /* the run goes on without its transcript */ }
    }

    // A coding agent's run leaves no session to say how it ended. The writes
    // go in turn, so the message of a next task still clears this.
    function noteOutcome(conversationId, outcome) {
      if (conversationId) withLog((envelope) => log.setOutcome(envelope, conversationId, outcome)).catch(() => { /* the row says nothing */ });
    }

    let storeWrites = Promise.resolve();
    function withTabStore(change) {
      const task = storeWrites.then(async () => {
        const bag = await chromeApi.storage.session.get(tabStore.STORAGE_KEY);
        const envelope = tabStore.isValidEnvelope(bag[tabStore.STORAGE_KEY]) ? bag[tabStore.STORAGE_KEY] : tabStore.emptyEnvelope();
        const value = change(envelope);
        await chromeApi.storage.session.set({ [tabStore.STORAGE_KEY]: envelope });
        return value;
      });
      storeWrites = task.catch(() => {});
      return task;
    }

    function noteSeen(st, conversationId) {
      if (!conversationId) return;
      st.seen = [conversationId].concat(st.seen.filter((id) => id !== conversationId)).slice(0, 30);
    }

    // The conversation the tab's next task belongs to, minted on first use.
    async function conversationFor(tabId) {
      try {
        return await withTabStore((envelope) => tabStore.ensureTabConversation(envelope, tabId));
      } catch (_error) {
        return 'conv_' + now() + '_' + randomId().slice(0, 4);
      }
    }

    // `was`: where the conversation it takes the place of is noted.
    async function setConversation(tabId, conversationId, was) {
      try {
        await withTabStore((envelope) => {
          if (was) was.conversationId = tabStore.getTabConversation(envelope, tabId);
          tabStore.dropTabConversation(envelope, tabId);
          return tabStore.ensureTabConversation(envelope, tabId, conversationId ? () => conversationId : undefined);
        });
        if (was) save();
      } catch (_error) { /* the next task mints one */ }
    }

    async function history() {
      const bag = await chromeApi.storage.local.get(['fsbSessionIndex', 'fsbPageRecordingIndex', log.STORAGE_KEY]);
      const recordings = bag.fsbPageRecordingIndex && typeof bag.fsbPageRecordingIndex === 'object' ? bag.fsbPageRecordingIndex : {};
      return {
        sessions: (Array.isArray(bag.fsbSessionIndex) ? bag.fsbSessionIndex : []).filter((s) => s && typeof s.id === 'string'),
        recordings,
        envelope: log.isValidEnvelope(bag[log.STORAGE_KEY]) ? bag[log.STORAGE_KEY] : log.emptyEnvelope()
      };
    }

    // How a finished session reads in a row: done, partial, failed or stopped.
    function toneOf(session) {
      const outcome = String(session.outcome || '').toLowerCase();
      const status = String(session.status || '').toLowerCase();
      if (outcome === 'failure' || status === 'failed' || status === 'error') return 'failed';
      if (outcome === 'partial' || status === 'partial') return 'partial';
      if (outcome === 'stopped' || status === 'stopped' || status === 'expired') return 'stopped';
      return 'done';
    }

    function sessionActions(session, recordings) {
      return {
        watch: Object.prototype.hasOwnProperty.call(recordings, session.id),
        replay: (session.actionCount > 0) || !!session.replayIntegrity
      };
    }

    // One row per conversation, named after its last task; a session without
    // one (another agent's, a replay) has a row of its own. This tab first.
    async function listRows(tabId) {
      const st = at(tabId);
      const { sessions, recordings, envelope } = await history();
      const rows = new Map();
      for (const session of sessions) {
        const id = typeof session.conversationId === 'string' && session.conversationId ? session.conversationId : session.id;
        const time = session.endTime || session.lastCommandAt || session.startTime || 0;
        const known = rows.get(id);
        if (known && known.at >= time) {
          known.steps += session.actionCount || 0;
          continue;
        }
        rows.set(id, Object.assign({
          id,
          kind: id === session.id ? 'session' : 'conversation',
          sessionId: session.id,
          title: plainText(session.lastTask || session.task, 200),
          at: time,
          tone: toneOf(session),
          steps: (session.actionCount || 0) + (known ? known.steps : 0),
          agent: session.mode === 'mcp-agent' ? plainText(session.mcpClient || '', 60) : '',
          here: st.seen.includes(id)
        }, sessionActions(session, recordings)));
      }
      // A conversation handed to a coding agent has messages but no session.
      for (const id of envelope.lru) {
        if (rows.has(id)) continue;
        const messages = log.getMessages(envelope, id);
        const asked = messages.filter((m) => m.role === 'user').pop();
        if (!asked) continue;
        rows.set(id, {
          id, kind: 'conversation', sessionId: null, title: plainText(asked.content, 200),
          at: messages[messages.length - 1].timestamp, tone: log.getOutcome(envelope, id), steps: 0, agent: '',
          here: st.seen.includes(id), watch: false, replay: false
        });
      }
      return Array.from(rows.values())
        .sort((a, b) => (a.here === b.here ? b.at - a.at : a.here ? -1 : 1))
        .slice(0, LIST_LIMIT);
    }

    // The steps of one finished session, in words.
    async function stepsOf(sessionId) {
      let logs = {};
      try { logs = (await chromeApi.storage.local.get('fsbSessionLogs')).fsbSessionLogs || {}; } catch (_error) { return []; }
      const actions = logs[sessionId] && Array.isArray(logs[sessionId].actionHistory) ? logs[sessionId].actionHistory : [];
      return actions.slice(-STEP_LIMIT).map((action) => {
        try { return plainText(deps.describe(action.tool, action.params), 160); } catch (_error) { return ''; }
      }).filter(Boolean);
    }

    async function conversationView(tabId, card) {
      const { sessions, recordings, envelope } = await history();
      const mine = sessions.filter((s) => (card.kind === 'session' ? s.id === card.id : s.conversationId === card.id))
        .sort((a, b) => (a.startTime || 0) - (b.startTime || 0));
      let messages = card.kind === 'session' ? [] : log.getMessages(envelope, card.id)
        .filter((m) => m.kind === 'text' || m.kind === 'error')
        .sort((a, b) => a.timestamp - b.timestamp)
        .map((m) => ({ role: m.role, text: m.content, error: m.kind === 'error', sessionId: m.sessionId || null }));
      if (!messages.length) {
        // A conversation from before messages were kept: its tasks and answers.
        for (const session of mine) {
          const tasks = Array.isArray(session.commands) && session.commands.length ? session.commands : [session.lastTask || session.task];
          for (const task of tasks) if (task) messages.push({ role: 'user', text: String(task), sessionId: null });
          const answer = session.completionMessage || session.result || session.error;
          if (answer) messages.push({ role: 'assistant', text: String(answer), error: toneOf(session) === 'failed', sessionId: session.id });
        }
      }
      const last = mine[mine.length - 1] || null;
      const asked = messages.filter((m) => m.role === 'user').pop();
      return {
        id: card.id,
        kind: card.kind,
        title: plainText(last ? last.lastTask || last.task : asked && asked.text, 200),
        messages: messages.slice(-60),
        steps: last ? await stepsOf(last.id) : [],
        sessionId: last ? last.id : null,
        agent: last && last.mode === 'mcp-agent' ? plainText(last.mcpClient || '', 60) : '',
        watch: !!last && sessionActions(last, recordings).watch,
        replay: !!last && sessionActions(last, recordings).replay,
        notice: card.notice || null
      };
    }

    // ---- opening and closing ---------------------------------------------------

    // A run took its work to another tab: the bar, what was typed in it and
    // the conversation go with it.
    function moveRun(from, to) {
      const old = at(from);
      const st = at(to);
      const run = old.run;
      if (!run || from === to || st.run) return;
      // A task of voice mode may still turn out not to be one (asBefore).
      const was = run.before && !run.before.some((one) => one.tabId === to) ? standing(to) : null;
      if (was) run.before.push(was);
      st.run = run;
      st.draft = joinText(old.draft, st.draft);
      st.spokenQueue = old.spokenQueue && (!st.queue || st.spokenQueue);
      st.queue = joinText(old.queue, st.queue);
      st.returned = old.returned;
      st.result = null;
      st.card = old.card;
      st.open = old.open;
      if (typing.has(from)) typing.set(to, typing.get(from));
      typing.delete(from);
      noteSeen(st, run.conversationId);
      Object.assign(old, { run: null, draft: '', queue: '', returned: null, card: null, open: null });
      if (run.conversationId) setConversation(to, run.conversationId, was);
      if (voice()) voice().moved(from, to);
      deps.status(from, { phase: 'ended', reason: 'tab_switch' });   // its pill goes from the old page
      push(from);
      push(to);
    }

    /** A session reported its status in a tab: its run belongs there. */
    function follow(tabId, sessionId) {
      const from = tabOfSession(sessionId);
      if (from !== null && from !== tabId) moveRun(from, tabId);
    }

    // A run the worker no longer knows (it was restarted, say) is over.
    function dropDead(tabId) {
      const st = at(tabId);
      const run = st.run;
      if (!run || !restored) return;
      if (run.kind === 'agent') {
        const snapshot = deps.delegation(run.delegationId);
        if (!snapshot) lose(tabId);
        else if (AGENT_ENDED[snapshot.state]) onDelegation(snapshot);
      } else if (!deps.sessionInfo(run.sessionId)) {
        lose(tabId);
      }
    }

    function lockFor(st, owner) {
      st.locked = { agentId: plainText(owner.agentId, 200), label: plainText(owner.label, 60) };
      st.card = { view: 'locked' };
    }

    // The steer bar while something works in the tab, the ask bar otherwise.
    async function openBar(tabId, options) {
      const st = at(tabId);
      dropDead(tabId);
      const owner = st.run || st.starting ? null : await deps.foreignOwner(tabId);
      if (owner && owner.delegationId && tabOfDelegation(owner.delegationId) !== null) {
        moveRun(tabOfDelegation(owner.delegationId), tabId);
      }
      const working = st.run || st.starting || deps.liveSession(tabId) || (owner && owner.working);
      st.open = working ? 'steer' : canAsk() ? 'ask' : null;
      st.locked = null;
      if (st.card && st.card.view === 'locked') st.card = null;
      if (working) typing.set(tabId, { openedAt: now(), keyAt: 0 });
      else if (owner && st.open) lockFor(st, owner);
      const shown = await push(tabId, options);
      if (shown && !working && !st.card) waitingReplay(tabId).catch(() => {});
      return shown;
    }

    function closeBar(tabId) {
      const st = at(tabId);
      st.open = null;
      st.locked = null;
      typing.delete(tabId);
      if (st.card && (st.card.view === 'list' || st.card.view === 'locked')) st.card = resultCard(st);
      return push(tabId);
    }

    // Closing an answer or a conversation ends the thread: the box says "Ask
    // a follow-up" while one is up, and only then does a task continue it.
    async function closeCard(tabId) {
      const st = at(tabId);
      const thread = st.card && (st.card.view === 'result' || st.card.view === 'conversation');
      st.card = null;
      st.result = null;
      st.returned = null;
      if (thread && !st.run && !st.starting) await setConversation(tabId, null);
      return push(tabId);
    }

    const addressOf = (tab) => tab.pendingUrl || tab.url || '';

    async function opensSearch() {
      try { return (await chromeApi.storage.local.get(SEARCH_KEY))[SEARCH_KEY] !== false; } catch (_error) { return true; }
    }

    const leaving = new Set();   // tabs whose homepage is on its way

    // The bar cannot be drawn on this tab. It opens on the homepage of the
    // browser's search engine instead: in place of this tab when it is empty,
    // beside it otherwise. The Control Panel opens when the user chose that, and
    // when there is no homepage or it cannot hold the bar either.
    async function elsewhere(tab) {
      if (leaving.has(tab.id)) return true;   // a double click opens one
      leaving.add(tab.id);
      try { return await openElsewhere(tab); } finally { leaving.delete(tab.id); }
    }

    async function openElsewhere(tab) {
      const st = at(tab.id);
      if (st.home || !(deps.searchHome || deps.chosenHome) || !await opensSearch()) return deps.openPanel(tab);
      // Safari gives no address for a site the user keeps FSB off, either, so there
      // only a tab that says it is empty is taken for one: this closes it.
      const empty = (addressOf(tab) || !deps.chosenHome) && EMPTY_TAB.test(addressOf(tab)) && !st.run && !st.starting && !deps.liveSession(tab.id) && !await deps.foreignOwner(tab.id);
      const beside = { windowId: tab.windowId, index: tab.index + (empty ? 0 : 1), openerTabId: tab.id };
      let probe = empty ? tab : null;   // the tab the homepage is asked for through; it closes
      let shown = null;
      try {
        let home = deps.chosenHome ? await deps.chosenHome() : '';
        if (!deps.chosenHome) {
          probe = probe || await chromeApi.tabs.create(Object.assign({ url: 'about:blank', active: false }, beside));
          home = await deps.searchHome(probe.id);
        }
        if (home) {
          // Always a new tab. One that was a new tab page, or blank, keeps the
          // keyboard in the address bar, and what the user types would go there.
          shown = await chromeApi.tabs.create(Object.assign({ url: home, active: true }, beside));
          Object.assign(at(shown.id), { open: 'ask', home });   // the page draws the bar as it begins (restore)
          save();
          if (tab.groupId > -1) await chromeApi.tabs.group({ tabIds: [shown.id], groupId: tab.groupId }).catch(() => { /* outside the group */ });
        }
      } catch (error) {
        if (deps.warn) deps.warn('The search homepage did not open', error);
      }
      if (probe && (shown || !empty)) await chromeApi.tabs.remove(probe.id).catch(() => { /* already closed */ });
      return shown ? true : deps.openPanel(tab);
    }

    // A click on the toolbar icon.
    async function onIcon(tab) {
      if (deps.policyReady) await deps.policyReady();
      if (!tab || typeof tab.id !== 'number') return deps.openPanel(tab);
      if (!canAsk()) {
        // A replay that waits for the user's approval comes first.
        if (deps.held && deps.held() && !deps.restricted(addressOf(tab))) {
          await ready();
          if (await waitingReplay(tab.id)) return true;
        }
        return deps.openPanel(tab);
      }
      await ready();
      const st = at(tab.id);
      // The user has gone on from the homepage the icon opened here.
      if (st.home && !addressOf(tab).startsWith(st.home)) st.home = '';
      if (deps.restricted(addressOf(tab))) return elsewhere(tab);
      // The vault sheet stands where the bar would, and its question comes first.
      if (deps.sheetOpen(tab.id)) return null;
      if (st.open) {
        const closed = await closeBar(tab.id);
        if (closed) return closed;
        st.open = null;   // the page went away under the bar: open it again below
      }
      const shown = await openBar(tab.id, { inject: true });
      if (shown) return shown;
      // A page FSB cannot draw on, such as the Web Store.
      st.open = null;
      save();
      return elsewhere(tab);
    }

    const clicks = new Map();   // tab -> the click on the icon that is still at work

    // Another click before the first has shown anything is the same wish, not a
    // second one that closes the bar again.
    function iconClicked(tab) {
      const id = tab && tab.id;
      if (!clicks.has(id)) clicks.set(id, onIcon(tab).finally(() => clicks.delete(id)));
      return clicks.get(id);
    }

    // ---- runs --------------------------------------------------------------------

    function setRun(tabId, run) {
      const st = at(tabId);
      st.run = run;
      st.starting = null;
      st.result = null;
      noteSeen(st, run.conversationId);
    }

    // What a task of voice mode finds in a tab, for when its words were not meant for FSB.
    function standing(tabId) {
      const { result, card, seen } = at(tabId);
      return { tabId, result, card, seen };
    }

    // Puts it back. The tab the task began in never left its conversation; one
    // the task went to had another (setConversation), or none.
    function putBack(was) {
      Object.assign(at(was.tabId), { result: was.result, card: was.card, seen: was.seen });
      withTabStore((envelope) => {
        if (was.conversationId === undefined) return;
        tabStore.dropTabConversation(envelope, was.tabId);
        if (was.conversationId) tabStore.ensureTabConversation(envelope, was.tabId, () => was.conversationId);
      }).catch(() => { /* the next task mints one */ });
    }

    // As before a task that began on words of voice mode, in each tab it has
    // been in. What was typed for it comes back where the user is now.
    function asBefore(tabId, before, text) {
      const st = at(tabId);
      Object.assign(st, { run: null, starting: null, result: null, card: null });
      for (const was of before) {
        const there = tabs.get(was.tabId);
        // Not in a tab that is closed, or that shows something else by now.
        if (!there || there.run || there.starting || there.result || there.card) continue;
        putBack(was);
        if (was.tabId !== tabId) push(was.tabId);
      }
      if (text) {
        setDraft(tabId, joinText(text, st.draft));
        st.returned = 'unread';
      }
      st.open = st.returned || st.open ? 'ask' : null;   // the user may still be in an open box
      typing.delete(tabId);
      deps.status(tabId, { phase: 'ended', reason: 'not_started' });
      return push(tabId).then(() => false);
    }

    function failStart(tabId, card) {
      const st = at(tabId);
      const { open, before, spoken } = st.starting;
      const task = undoStart(st);
      if (open) return asBefore(tabId, before, task);
      setDraft(tabId, joinText(task, st.draft));
      st.open = 'ask';
      st.card = Object.assign({ task, spoken }, card);   // Try again needs it
      deps.status(tabId, { phase: 'ended', reason: 'not_started' });
      return push(tabId).then(() => false);
    }

    /**
     * Starts a task in a tab. Resolves true once it runs or was handed to a
     * coding agent. Every other end puts the text back in the box.
     * `spoken`: a task of voice mode, { open } while the user is still saying
     * it. One that is open and does not start leaves everything as it was.
     */
    async function start(tabId, task, spoken) {
      const st = at(tabId);
      const text = String(task || '').trim();
      const open = !!spoken && spoken.open === true;
      if (!text) return false;
      if (!canAsk()) {   // Try again on a card from before the autopilot went off
        if (!open) setDraft(tabId, joinText(text, st.draft));
        return false;
      }
      const owner = st.run || st.starting ? null : await deps.foreignOwner(tabId);
      if (st.run || st.starting) return open ? false : spoken ? say(tabId, text) : steer(tabId, text);   // another task got here first
      if (owner) {
        if (open) return false;
        setDraft(tabId, joinText(text, st.draft));
        lockFor(st, owner);
        st.open = 'ask';
        await push(tabId);
        return false;
      }
      const intent = 'intent_' + randomId();
      const before = [standing(tabId)];
      st.starting = Object.assign({ id: intent, task: text }, spoken ? { spoken: true, open, before } : {});
      // Speech may start a task while the user writes: the box stays, or the
      // next keys would go to the page. The run waits for them (hold).
      const writing = !!spoken && !!st.open && !!st.draft.trim();
      st.open = writing ? 'steer' : null;
      if (writing) typing.set(tabId, { openedAt: now(), keyAt: 0 });
      st.card = null;
      st.result = null;
      st.returned = null;
      push(tabId);
      deps.status(tabId, { phase: 'analyzing', taskName: text, statusText: 'Reading the page' });
      const current = () => at(tabId).starting && at(tabId).starting.id === intent;

      // Voice mode has its own engine and key, which its session has checked.
      const checked = spoken ? { ok: true, kind: 'api' }
        : await deps.dispatch({ type: 'FSB_DELEGATION_PREFLIGHT', task: text, intentId: intent }).catch(() => null);
      if (!current()) return false;
      if (checked && checked.ok === true && checked.kind === 'agent') return handOff(tabId, checked, current);
      if (!checked || checked.ok !== true || checked.kind !== 'api') {
        // Only an answer that names a reason (code) is about a coding agent.
        // Any other refusal is told in its own words, not as an agent that is offline.
        if (checked && !checked.code && checked.error) return failStart(tabId, { view: 'error', text: plainText(checked.error, 1000) });
        return failStart(tabId, setupCard(checked));
      }
      const missing = spoken ? '' : await deps.missingKey();
      if (!current()) return false;
      if (missing) return failStart(tabId, { view: 'error', needsKey: plainText(missing, 60) });
      // The free trial is over: the task would only be refused by FSB's server.
      const over = spoken || typeof deps.trialOver !== 'function' ? '' : await deps.trialOver().catch(() => '');
      if (!current()) return false;
      if (over === TRIAL_OVER) return failStart(tabId, { view: 'error', trial: over });

      const conversationId = await conversationFor(tabId);
      const agent = await deps.dispatch({ action: 'ensureLegacyAgent', surface: 'headsup' }).catch(() => null);
      if (!current()) return false;
      const reply = await deps.dispatch({
        action: 'startAutomation', task: text, tabId, conversationId, ...(spoken ? { voice: { open } } : {}),
        agentId: agent && agent.agentId, ownershipToken: agent && agent.ownershipToken
      }).catch((error) => ({ success: false, error: (error && error.message) || String(error) }));
      if (!reply || reply.success !== true) {
        if (!current()) return false;
        return failStart(tabId, { view: 'error', text: plainText((reply && reply.error) || '', 1000) });
      }
      if (!current()) {
        // Stopped while it started.
        await deps.dispatch(Object.assign({ action: 'stopAutomation', sessionId: reply.sessionId }, open ? { quiet: true } : {})).catch(() => null);
        return false;
      }
      setRun(tabId, Object.assign({
        kind: 'api', sessionId: reply.sessionId, task: text, startedAt: now(),
        steerable: true, conversationId
      }, spoken ? { spoken: true } : {}, open ? { open, before } : {}));
      const words = st.held;
      st.held = '';
      push(tabId);
      // Only a task that runs is part of the conversation. The run is known
      // before this write, so one that ends at once still finds its tab.
      const logged = open ? null : append(conversationId, 'user', text);
      if (words) await handOver(tabId, words);
      await logged;
      return true;
    }

    // What was sent while the run started goes to it now. The bar stays as it
    // is: the user may be typing again.
    async function handOver(tabId, words) {
      const run = at(tabId).run;
      if (await tell(run, words)) return;
      // The run ended first: it is the next task, before anything queued behind it.
      const found = tabOfSession(run.sessionId);
      const to = found === null ? tabId : found;
      at(to).spokenQueue = false;
      at(to).queue = joinText(words, at(to).queue);
      if (!runQueued(to)) save();
    }

    // ---- a task the user speaks ------------------------------------------------------

    /**
     * What works in the tab: { running, task, last, end, asked }. last: the task
     * whose answer shows, or showed before this one; end: how that answer ended;
     * asked: with a question.
     */
    function work(tabId) {
      const st = at(tabId);
      const own = st.run || st.starting;
      const answer = st.result || (own && own.before && own.before[0].result) || {};
      const text = String(answer.text || '').trim();
      return { running: !!own || !!deps.liveSession(tabId), task: own ? own.task : '', last: answer.task || '', end: text.slice(-END_CHARS), asked: endsInQuestion(text) };
    }

    /**
     * More of a task that began before the user had finished saying it: `more`,
     * the words that came next, or `final`, the whole sentence. False when the
     * task takes them no more.
     */
    async function heard(tabId, words) {
      const run = at(tabId).run;
      if (!run || !run.open) return false;
      const reply = await deps.dispatch(Object.assign({ action: 'heardAutomation', sessionId: run.sessionId }, words)).catch(() => null);
      if (!reply || reply.success !== true) return false;
      if (typeof words.final === 'string') {
        Object.assign(run, { open: false, before: null, task: words.final });
        save();
        await append(run.conversationId, 'user', words.final);
      }
      return true;
    }

    /** The words it began on were not meant for FSB: it ends as if it had never begun. */
    async function drop(tabId) {
      const run = at(tabId).run;
      if (run && run.open) await deps.dispatch({ action: 'stopAutomation', sessionId: run.sessionId, quiet: true }).catch(() => null);
    }

    /**
     * A whole sentence of voice mode. It goes to the task that works, with
     * `later` it waits for its end, and with nothing at work it is the task.
     * The box and what is typed in it stay. `note`: what the pill says it took.
     */
    async function say(tabId, words, { later = false, note = '' } = {}) {
      const st = at(tabId);
      const run = st.run;
      const working = run || st.starting;
      if (!working) return start(tabId, words, { open: false });
      const line = (what) => deps.status(tabId, Object.assign({ phase: 'planning', taskName: working.task }, what));
      const taken = note ? { statusText: 'Got it. ' + note, whole: true } : TAKEN;
      if (!later && run && run.steerable && await tell(run, words)) {
        line(taken);
        return true;
      }
      if (!later && !run && !working.agent) {
        st.held = joinText(st.held, words);
        save();
        line(taken);
        return true;
      }
      addToQueue(st, words, true);
      save();
      if (st.run || st.starting) line(QUEUED);
      else runQueued(tabId);   // it ended meanwhile
      return true;
    }

    // ---- a task handed to a coding agent -------------------------------------------

    function setupCard(result) {
      return {
        view: 'setup',
        code: plainText(result && result.code, 60) || 'agent_offline',
        detail: plainText(result && result.detail, 60),
        agent: plainText(result && result.providerLabel, 60) === 'Selected provider' ? '' : plainText(result && result.providerLabel, 60)
      };
    }

    async function handOff(tabId, provider, current) {
      const st = at(tabId);
      let consent = null;
      // A coding agent takes no messages once it runs, so what was sent
      // meanwhile joins the task. A consent holds for the exact text it was
      // asked for (utils/delegation-consent.js): more text asks again.
      do {
        st.starting.task = joinText(st.starting.task, st.held);
        st.held = '';
        consent = await deps.dispatch({ type: 'FSB_DELEGATION_CONSENT', task: st.starting.task }).catch(() => null);
        if (!current()) return false;
        if (!consent || consent.ok !== true || consent.providerId !== provider.providerId) return failStart(tabId, setupCard({ code: 'consent_required', providerLabel: provider.providerLabel }));
        // Nothing runs until the user answers, so a follow-up has nothing to wait for either.
        if (consent.trusted !== true && st.queue) {
          st.held = joinText(st.held, st.queue);
          st.queue = '';
        }
      } while (st.held);
      const task = st.starting.task;
      if (consent.trusted === true) return beginAgent(tabId, task, null, provider);
      st.starting = null;
      st.card = {
        view: 'consent', task, agent: plainText(provider.providerLabel, 60),
        providerId: provider.providerId, challengeId: consent.challengeId, failed: null
      };
      st.open = 'ask';
      setDraft(tabId, joinText(task, st.draft));
      deps.status(tabId, { phase: 'ended', reason: 'not_started' });
      push(tabId);
      return false;
    }

    async function beginAgent(tabId, task, challengeId, provider) {
      const st = at(tabId);
      const intent = 'intent_' + randomId();
      st.starting = { id: intent, task, agent: true };
      st.card = null;
      if (!typed(st)) st.open = null;
      st.result = null;
      push(tabId);
      deps.status(tabId, { phase: 'analyzing', taskName: task, statusText: 'Starting agent' });
      const conversationId = await conversationFor(tabId);
      const reply = await deps.dispatch({ type: 'FSB_DELEGATION_START', challengeId, task }).catch(() => null);
      const stillWanted = at(tabId).starting && at(tabId).starting.id === intent;
      if (!reply || reply.ok !== true || !reply.snapshot) {
        if (!stillWanted) return false;
        return failStart(tabId, setupCard({
          code: (reply && reply.code) || 'start_rejected', detail: reply && reply.detail, providerLabel: provider.providerLabel
        }));
      }
      const delegationId = reply.snapshot.delegationId;
      if (!stillWanted) {
        await deps.dispatch({ type: 'FSB_DELEGATION_STOP', delegationId }).catch(() => null);
        return false;
      }
      if (st.draft === task) setDraft(tabId, '');
      // Known before the log is written, so a Stop or an end that comes
      // meanwhile finds the run.
      setRun(tabId, {
        kind: 'agent', delegationId, task, startedAt: now(), steerable: false, conversationId,
        agent: plainText(provider.providerLabel, 60), providerId: provider.providerId, state: reply.snapshot.state
      });
      st.card = { view: 'agent', delegationId };
      push(tabId);
      await append(conversationId, 'user', task);
      return true;
    }

    // The answer to the consent card: { allow, trust }.
    async function onConsent(tabId, answer) {
      const st = at(tabId);
      const card = st.card;
      if (!card || card.view !== 'consent' || card.working) return;
      if (!answer.allow) {
        st.card = null;
        st.open = 'ask';
        push(tabId);
        return;
      }
      const provider = { providerId: card.providerId, providerLabel: card.agent };
      if (st.draft.trim() === card.task) setDraft(tabId, '');
      if (answer.trust === true) {
        card.working = true;
        const trusted = await deps.dispatch({
          type: 'FSB_DELEGATION_SET_TRUST', challengeId: card.challengeId, providerId: card.providerId, trusted: true
        }).catch(() => null);
        if (!trusted || trusted.ok !== true) {
          card.working = false;
          card.failed = (trusted && trusted.code) || 'trust_storage_failed';
          setDraft(tabId, joinText(card.task, st.draft));
          push(tabId);
          return;
        }
        await beginAgent(tabId, card.task, null, provider);
        return;
      }
      await beginAgent(tabId, card.task, card.challengeId, provider);
    }

    const AGENT_ENDED = { completed: true, failed: true, stopped: true, restart_lost: true };

    // What a coding agent's run used, as it reported it.
    function usageOf(snapshot) {
      const summary = snapshot.summary;
      if (!summary) return null;
      const accepted = snapshot.acceptedIdentity;
      const billing = accepted && accepted.authState === 'oauth' ? 'grok'
        : summary.billingKind === 'subscription' ? 'included'
          : summary.billingKind === 'api' && Number.isFinite(summary.usd) ? 'usd' : null;
      return { tokens: Number.isFinite(summary.totalTokens) ? summary.totalTokens : null, billing, usd: billing === 'usd' ? summary.usd : null };
    }

    /** The worker's word on a delegated run: its snapshot after a change. */
    async function onDelegation(snapshot) {
      await ready();
      if (!snapshot) return;
      const tabId = tabOfDelegation(snapshot.delegationId);
      if (tabId === null) return;
      const st = at(tabId);
      const run = st.run;
      const began = run.state !== 'running' && snapshot.state === 'running';
      run.state = snapshot.state;
      if (!AGENT_ENDED[snapshot.state]) {
        // Its steps are in the card. The pill only stops saying that it starts.
        if (began) deps.status(tabId, { phase: 'acting', taskName: run.task, statusText: 'Working' });
        if (st.card && st.card.view === 'agent') post(tabId, 'card', await cardState(tabId));
        save();
        return;
      }
      st.run = null;
      // No one else tells the page: its glow and its track would go on.
      deps.status(tabId, { phase: 'ended', reason: snapshot.state });
      const terminal = snapshot.terminal || {};
      const answer = plainText(terminal.answer, 200000);
      noteOutcome(run.conversationId, { completed: 'done', stopped: 'stopped' }[snapshot.state] || 'failed');
      // Only a finished task is followed by the next one. After a failure that
      // would take away the card that says what went wrong.
      if (snapshot.state !== 'completed') giveBack(tabId, null, true);
      if (snapshot.state === 'stopped') {
        flashStopped(tabId, run);
        return;
      }
      if (snapshot.state === 'completed') {
        await append(run.conversationId, 'assistant', answer || 'Done');
        finish(tabId, { tone: 'done', text: answer, task: run.task, ms: now() - run.startedAt, id: snapshot.delegationId, usage: usageOf(snapshot) });
        return;
      }
      st.result = { tone: 'failed', text: '', task: run.task, ms: now() - run.startedAt, id: snapshot.delegationId };
      st.card = { view: 'agent', delegationId: snapshot.delegationId, task: run.task };
      st.open = openAfter(st);
      typing.delete(tabId);
      push(tabId);
    }

    // The worker is waking the local agent service for a task sent here.
    async function onAgentWake(intentId) {
      await ready();
      for (const [tabId, st] of tabs) {
        if (st.starting && st.starting.id === intentId) {
          deps.status(tabId, { phase: 'analyzing', taskName: st.starting.task, statusText: 'Checking local agent service' });
        }
      }
    }

    // ---- replaying a recorded session ------------------------------------------------

    // What the card says about a verified recording: its steps in words, and
    // which of them change something or are high impact.
    function replayView(prepared) {
      const risks = { 'approval-once': 'write', 'approval-per-step': 'high', unsupported: 'blocked', 'needs-input': 'blocked' };
      const steps = (Array.isArray(prepared.steps) ? prepared.steps : []).map((step) => ({
        id: step.id,
        label: plainText(deps.replayLabel(step), 160),
        risk: risks[step.replay && step.replay.availability] || null
      }));
      return {
        steps,
        tabs: Math.max(1, (prepared.tabs || []).length),
        writes: steps.filter((step) => step.risk === 'write').length,
        high: steps.filter((step) => step.risk === 'high').length,
        executable: (prepared.counts && prepared.counts.executable) || 0,
        truncated: prepared.truncated === true,
        total: prepared.totalSourceSteps || steps.length
      };
    }

    function decisionCard(request) {
      return {
        view: 'replay-decision', asks: true, sessionId: request.sessionId, stepNumber: request.stepNumber,
        label: plainText(deps.replayLabel({ tool: request.tool }), 160), error: plainText(request.error, 500)
      };
    }

    const errorOf = (reply, fallback) => plainText((reply && reply.error) || fallback, 500);

    async function openReplay(tabId, sessionId) {
      const st = at(tabId);
      const prepared = await deps.dispatch({ action: 'prepareSessionReplay', sessionId }).catch(() => null);
      if (!prepared || prepared.success !== true) {
        st.card = { view: 'replay', id: sessionId, failed: errorOf(prepared, 'Replay verification failed') };
      } else if (prepared.pendingDecision) {
        st.card = decisionCard(prepared.pendingDecision);
      } else {
        st.card = { view: 'replay', id: sessionId, manifestHash: prepared.manifestHash, preview: replayView(prepared) };
      }
      return push(tabId);
    }

    // The one approval of the card. The replay runs in its own tab, with the
    // player on it, so this tab's card goes.
    async function approveReplay(tabId) {
      const st = at(tabId);
      const card = st.card;
      if (!card || card.view !== 'replay' || !card.preview || card.working || st.run || st.starting) return;
      card.working = true;
      card.failed = null;
      push(tabId);
      const scopes = card.preview.steps.filter((step) => step.risk === 'high').map((step) => 'step:' + step.id);
      if (card.preview.writes) scopes.unshift('write');
      const reply = await deps.dispatch(card.requestId
        ? { action: 'approveMcpReplay', requestId: card.requestId, manifestHash: card.manifestHash }
        : { action: 'replaySession', sessionId: card.id, manifestHash: card.manifestHash, approvedScopes: scopes }).catch(() => null);
      card.working = false;
      if (reply && reply.success === true) {
        if (st.card === card) st.card = null;
      } else {
        card.failed = errorOf(reply, 'Failed to start replay');
      }
      push(tabId);
    }

    async function cancelReplay(tabId) {
      const st = at(tabId);
      const card = st.card;
      if (!card || card.view !== 'replay' || card.working) return;
      if (card.requestId) await deps.dispatch({ action: 'cancelMcpReplay', requestId: card.requestId }).catch(() => null);
      st.card = card.requestId ? null : { view: 'conversation', id: card.id, kind: 'session' };
      push(tabId);
    }

    async function decideReplay(tabId, decision) {
      const st = at(tabId);
      const card = st.card;
      if (!card || card.view !== 'replay-decision' || card.working || !['retry', 'skip', 'stop'].includes(decision)) return;
      card.working = true;
      card.failed = null;
      push(tabId);
      const reply = await deps.dispatch({ action: 'replayStepDecision', sessionId: card.sessionId, decision }).catch(() => null);
      card.working = false;
      if (reply && reply.success === true) {
        if (st.card === card) st.card = null;
      } else {
        card.failed = errorOf(reply, 'Replay decision failed');
      }
      push(tabId);
    }

    /** An MCP client asks to replay a session: the user answers on the page. */
    async function offerReplay(tabId, approval) {
      await ready();
      const st = at(tabId);
      if (st.run || st.starting || (cardUp(st) && st.card.view !== 'list')) return false;
      const before = st.card;
      st.card = {
        view: 'replay', asks: true, id: approval.sessionId, requestId: approval.requestId,
        manifestHash: approval.manifestHash, preview: replayView(approval.preview || {})
      };
      if (await push(tabId, { inject: true })) return true;
      st.card = before;
      save();
      return false;
    }

    // A request that no page could show when it came waits for the bar. True
    // when this tab shows it now.
    async function waitingReplay(tabId) {
      const reply = await deps.dispatch({ action: 'getPendingMcpReplayApprovals' }).catch(() => null);
      const approval = reply && Array.isArray(reply.approvals) ? reply.approvals[0] : null;
      const shown = Array.from(tabs.values()).some((st) => st.card && approval && st.card.requestId === approval.requestId);
      return approval && !shown ? offerReplay(tabId, approval) : false;
    }

    /** A replay stopped before a write that may already have happened. */
    async function onReplayDecision(request) {
      await ready();
      if (!request || !Number.isInteger(request.tabId)) return;
      at(request.tabId).card = decisionCard(request);
      await push(request.tabId, { inject: true });
    }

    // ---- while a task works --------------------------------------------------------

    // Gives a run a message. False when it no longer takes one.
    async function tell(run, words) {
      const reply = await deps.dispatch({ action: 'steerAutomation', sessionId: run.sessionId, text: words }).catch(() => null);
      if (!reply || reply.success !== true) return false;
      await append(run.conversationId, 'user', words);
      return true;
    }

    async function steer(tabId, text, queue) {
      const st = at(tabId);
      const words = String(text || '').trim();
      const run = st.run;
      if (!words) return false;
      if (!run && !st.starting) return start(tabId, words);
      setDraft(tabId, '');
      st.returned = null;
      if (!run) {
        const later = queue || st.starting.agent;
        if (later) addToQueue(st, words);
        else st.held = joinText(st.held, words);
        const closed = closeBar(tabId);
        deps.status(tabId, Object.assign({ phase: 'planning', taskName: st.starting.task }, later ? QUEUED : TAKEN));
        await closed;
        return true;
      }
      if (!queue && run.steerable && await tell(run, words)) {
        await closeBar(tabId);
        deps.status(tabId, Object.assign({ phase: 'planning', taskName: run.task }, TAKEN));
        return true;
      }
      // Queued, or the run ended before the message reached it: it is the next task.
      addToQueue(st, words);
      if (!st.run) {
        runQueued(tabId);
        return true;
      }
      await closeBar(tabId);
      deps.status(tabId, Object.assign({ phase: 'planning', taskName: run.task }, QUEUED));
      return true;
    }

    // A queued follow-up runs once its task has ended. A draft in the box is
    // never overwritten: the follow-up goes back in front of it instead.
    function runQueued(tabId) {
      const st = at(tabId);
      const text = st.queue;
      if (!text || st.run || st.starting) return false;
      st.queue = '';
      if (st.draft.trim()) {
        setDraft(tabId, joinText(text, st.draft));
        st.returned = 'queued';
        return false;
      }
      start(tabId, text, st.spokenQueue ? { open: false } : undefined);
      return true;
    }

    function giveBack(tabId, unread, stopped) {
      const st = at(tabId);
      const text = (Array.isArray(unread) ? unread : []).filter((t) => typeof t === 'string' && t.trim()).join('\n');
      if (text) {
        setDraft(tabId, joinText(text, st.draft));
        st.returned = 'unread';
      }
      if (st.queue && (stopped || text)) {
        setDraft(tabId, joinText(st.draft, st.queue));
        st.queue = '';
        st.returned = st.returned || 'queued';
      }
      return !!text;
    }

    // A run that is gone and never said how it ended: nothing will follow it.
    function lose(tabId) {
      giveBack(tabId, null, true);
      at(tabId).run = null;
    }

    // Whether the user is in the middle of a message in the steer box.
    const typed = (st) => st.open === 'steer' && !!st.draft.trim();
    // The bar once a task has ended: open for text that came back or is not sent.
    const openAfter = (st) => (st.returned || typed(st) ? 'ask' : null);

    function finish(tabId, result) {
      const st = at(tabId);
      st.run = null;
      st.starting = null;
      st.result = result;
      typing.delete(tabId);
      if (runQueued(tabId)) return;
      st.card = resultCard(st);
      st.open = openAfter(st);
      push(tabId);
    }

    // "Task stopped" shows for a moment and leaves nothing behind but unsent
    // text: the user may say stop while they write, and the next keys would go
    // to the page. `open`: what stays of the bar.
    function flashStopped(tabId, run, open = openAfter(at(tabId))) {
      const st = at(tabId);
      st.run = null;
      st.starting = null;
      st.card = null;
      typing.delete(tabId);
      st.open = open;
      st.result = { tone: 'stopped', task: run && run.task, ms: run ? now() - run.startedAt : 0, id: randomId().slice(0, 8) };
      push(tabId);
      st.result = null;
      save();
    }

    /** The worker's lifecycle bus: automationComplete and automationError. */
    async function onLifecycle(detail) {
      await ready();
      if (!detail || typeof detail.sessionId !== 'string') return;
      for (const [tabId, st] of tabs) {
        if (st.card && st.card.view === 'replay-decision' && st.card.sessionId === detail.sessionId) {
          st.card = null;
          push(tabId);
        }
      }
      if (tabOfSession(detail.sessionId) === null) return;
      if (Number.isInteger(detail.tabId)) follow(detail.tabId, detail.sessionId);
      const tabId = tabOfSession(detail.sessionId);
      const run = at(tabId).run;
      const info = deps.sessionInfo(detail.sessionId) || {};
      const byUser = detail.stopped === true && detail.reason === 'user_stopped';
      const failed = detail.action === 'automationError' || detail.outcome === 'error';
      const partial = !failed && (detail.partial === true || detail.stopped === true);
      if (detail.quiet === true) {
        const st = at(tabId);
        const typedFor = (detail.unread || []).concat(st.queue).reduce(joinText, '');
        st.queue = '';
        await asBefore(tabId, run.before || [], typedFor);
        return;
      }
      // Only a finished task is followed by the next one, which may build on
      // it: "then submit it" must not run on a form left half filled in.
      giveBack(tabId, detail.unread, byUser || failed || partial);
      if (byUser) {
        flashStopped(tabId, run);
        return;
      }
      if (run.open) await append(run.conversationId, 'user', run.task);   // the end of the sentence never came
      const text = plainText(String(detail.result || detail.error || ''), 200000);
      if (run.conversationId && text) {
        await append(run.conversationId, 'assistant', text, { sessionId: detail.sessionId, terminal: true });
      }
      const tone = failed ? 'failed' : partial ? 'partial' : 'done';
      // The card would say no more than the pill. Text that came back needs its line in the card.
      const quiet = run.spoken === true && tone === 'done' && bareDone(text) && talking(tabId) && !at(tabId).returned;
      finish(tabId, {
        tone,
        text, task: run.task, sessionId: detail.sessionId, id: detail.sessionId,
        steps: Number.isFinite(info.steps) ? info.steps : null,
        ms: now() - (run.startedAt || now()),
        spoken: run.spoken === true,
        // The provider's failure, not the task's. The free trial's own refusals
        // are that too, and the card says them in the user's language.
        settings: failed && (detail.reason === 'error' || TRIAL_ENDS.indexOf(detail.reason) !== -1),
        ...(failed && TRIAL_ENDS.indexOf(detail.reason) !== -1 ? { trial: detail.reason } : {}),
        ...(quiet ? { quiet } : {})
      });
    }

    async function stop(tabId) {
      const st = at(tabId);
      if (st.starting) {
        const task = st.starting.task;
        const open = openAfter(st);   // before the text of the task is in the box too
        setDraft(tabId, joinText(undoStart(st), st.draft));
        flashStopped(tabId, { task, startedAt: now() }, open);
        return true;
      }
      const run = st.run;
      if (run && run.kind === 'agent') {
        deps.status(tabId, { phase: 'planning', taskName: run.task, statusText: 'Stopping automation' });
        const reply = await deps.dispatch({ type: 'FSB_DELEGATION_STOP', delegationId: run.delegationId }).catch(() => null);
        if (reply && reply.snapshot) await onDelegation(reply.snapshot);
        const stopped = !!(reply && reply.ok);
        // Still ours, so Stop stays on the page until the agent is known to be gone.
        if (!stopped && at(tabId).run) deps.status(tabId, { phase: 'planning', taskName: run.task, statusText: 'Stop is not confirmed. Press Stop again.', whole: true });
        return stopped;
      }
      const live = run || deps.liveSession(tabId);
      if (live && live.sessionId) {
        const reply = await deps.dispatch({ action: 'stopAutomation', sessionId: live.sessionId }).catch(() => null);
        if (reply && (reply.success === true || reply.alreadyEnded === true)) {
          // The lifecycle bus clears a run of ours. One it never knew, or that
          // had already ended, is cleared here.
          const left = at(tabId);
          if (left.run && left.run.sessionId === live.sessionId && reply.alreadyEnded === true) lose(tabId);
          if (!run || reply.alreadyEnded === true) {
            if (!left.open || !left.draft.trim()) await closeBar(tabId);
            else {   // the user is still writing in it
              if (!left.run && !left.starting) {
                left.open = 'ask';
                typing.delete(tabId);
              }
              await push(tabId);
            }
          }
          return true;
        }
        return false;
      }
      const stopped = await deps.stopOutside(tabId).catch(() => false);
      st.open = null;
      typing.delete(tabId);
      if (stopped) flashStopped(tabId, null);
      else push(tabId);
      return !!stopped;
    }

    // ---- messages ------------------------------------------------------------------

    // From content/heads-up.js: the buttons, which the page cannot press for
    // the user, and requests for a frame's token.
    async function onPage(request, sender) {
      const tabId = sender && sender.tab && sender.tab.id;
      if (!Number.isInteger(tabId) || sender.id !== chromeApi.runtime.id || sender.frameId !== 0) return { ok: false };
      await ready();
      const st = at(tabId);
      switch (request.do) {
        case 'token': {
          if (!ROLES.includes(request.role)) return { ok: false };
          st.tokens[request.role] = randomId();
          delete st.docs[request.role];
          save();
          return { ok: true, token: st.tokens[request.role] };
        }
        case 'open':
          await openBar(tabId);
          return { ok: true };
        case 'close':
          await closeBar(tabId);
          return { ok: true };
        case 'close-card':
          await closeCard(tabId);
          return { ok: true };
        case 'history':
          st.card = st.card && st.card.view === 'list' ? resultCard(st) : { view: 'list' };
          await push(tabId);
          return { ok: true };
        case 'panel':
          deps.openPanel(sender.tab);
          return { ok: true };
        case 'blocked':   // the page keeps the text box from running
          if (st.open !== 'ask') return { ok: false };
          await closeBar(tabId);
          elsewhere(sender.tab);
          return { ok: true };
        case 'stop':
          if (voice()) voice().stopped(tabId);
          return { ok: await stop(tabId) };
        case 'state':
          return { ok: true, state: pageState(tabId) };
        default:
          return { ok: false };
      }
    }

    async function onField(tabId, message) {
      const st = at(tabId);
      if (message.type === 'draft') {
        st.draft = plainText(message.text);
        if (!st.draft) st.returned = null;
        if (voice()) voice().edited(tabId, st.draft);
        save();
      } else if (message.type === 'mic') {
        if (!voice() || !st.open || st.locked) return;
        // What the last press came to no longer stands. This one says anew what is wrong.
        if (st.card && st.card.view === 'voice') st.card = resultCard(st);
        await voice().press(tabId);
      } else if (message.type === 'everyone') {
        // Never where the user chose their own voice: only the Control Panel changes that.
        if (voice() && st.open && !st.locked && voice().opens(tabId)) await voice().everyone(tabId);
      } else if (message.type === 'key') {
        const held = typing.get(tabId);
        if (held) held.keyAt = now();
      } else if (message.type === 'send') {
        const text = plainText(message.text);
        if (!text.trim() || st.locked) return;
        if (voice()) voice().closed(tabId);   // what is sent is what the user saw
        if (st.open === 'steer' || st.run || st.starting) await steer(tabId, text, message.queue === true);
        else {
          setDraft(tabId, '');
          await start(tabId, text);
        }
      } else if (message.type === 'escape') {
        if (st.card && st.card.view === 'list') {
          st.card = resultCard(st);
          await push(tabId);
        } else await closeBar(tabId);
      }
    }

    async function takeControl(tabId) {
      const st = at(tabId);
      const taken = await deps.stopOutside(tabId).catch(() => false);
      if (!taken) {
        st.card = { view: 'locked', failed: true };
        return push(tabId);
      }
      st.locked = null;
      st.card = null;
      return openBar(tabId);
    }

    async function onCard(tabId, message) {
      const st = at(tabId);
      const card = st.card;
      switch (message.type) {
        case 'close':
          if (card && card.view === 'consent') return onConsent(tabId, { allow: false });
          if (card && card.view === 'replay') return cancelReplay(tabId);
          if (card && card.view === 'replay-decision') return undefined;   // the replay waits for an answer
          if (card && card.view === 'voice') {   // it stood in front of the answer, not for it
            st.card = resultCard(st);
            return push(tabId);
          }
          if (card && (card.view === 'list' || card.view === 'conversation') && st.result) {
            st.card = resultCard(st);
            return push(tabId);
          }
          return closeCard(tabId);
        case 'escape':
          return onCard(tabId, { type: 'close' });
        case 'list':
          st.card = { view: 'list' };
          return push(tabId);
        case 'open': {
          const id = plainText(message.id, 300);
          if (!id) return undefined;
          const kind = message.kind === 'session' ? 'session' : 'conversation';
          st.card = { view: 'conversation', id, kind };
          // Picking a conversation continues it: the next task in this tab
          // belongs to it. A session of another agent can only be read, and so
          // can any while a task runs or starts: that task has its own.
          if (kind === 'conversation' && !st.run && !st.starting) {
            await setConversation(tabId, id);
            noteSeen(st, id);
            st.result = null;
            st.open = 'ask';
          }
          return push(tabId);
        }
        case 'new':
          if (st.run || st.starting) return undefined;
          await setConversation(tabId, null);
          st.card = null;
          st.result = null;
          st.open = 'ask';
          return push(tabId);
        case 'retry': {
          const { task, spoken } = st.result && st.result.task ? st.result : card || {};
          if (!task || st.run || st.starting) return undefined;
          if (st.draft.trim() === task) setDraft(tabId, '');
          return start(tabId, task, spoken ? { open: false } : undefined);
        }
        case 'voice-go':
          if (!card || card.view !== 'voice' || card.why !== 'first' || !voice()) return undefined;
          st.card = resultCard(st);
          await push(tabId);
          return voice().accept(tabId, card.engine);
        case 'settings':
          return deps.openPanel(await tabOf(tabId), plainText(message.section, 40) || 'api-config');
        case 'mic-settings':
          // Only the card that says the Mac's microphone is off has this button.
          if (!card || card.view !== 'voice' || card.why !== 'mac_mic_off' || !deps.micSettings) return undefined;
          return deps.micSettings();
        case 'watch':
          return deps.openTab(chromeApi.runtime.getURL('ui/recording-player.html?session=' + encodeURIComponent(plainText(message.id, 300))));
        case 'delete':
          await forget(tabId, plainText(message.id, 300), message.kind === 'session' ? 'session' : 'conversation');
          st.card = { view: 'list' };
          return push(tabId);
        case 'replay':
          return openReplay(tabId, plainText(message.id, 300));
        case 'replay-go':
          return approveReplay(tabId);
        case 'replay-cancel':
          return cancelReplay(tabId);
        case 'replay-decide':
          return decideReplay(tabId, message.decision);
        case 'take':
          return takeControl(tabId);
        case 'consent':
          return onConsent(tabId, { allow: message.allow === true, trust: message.trust === true });
        case 'stop':
          if (voice()) voice().stopped(tabId);
          return stop(tabId);
        default:
          return undefined;
      }
    }

    async function tabOf(tabId) {
      try { return await chromeApi.tabs.get(tabId); } catch (_error) { return null; }
    }

    // Deletes a conversation: its sessions, its messages and its place in the tab.
    async function forget(tabId, id, kind) {
      const { sessions } = await history();
      const mine = sessions.filter((s) => (kind === 'session' ? s.id === id : s.conversationId === id));
      for (const session of mine) await deps.dispatch({ action: 'deleteSessionHistory', sessionId: session.id }).catch(() => null);
      if (kind === 'session') return;
      await withLog((envelope) => { log.dropConversationMessages(envelope, id); }).catch(() => {});
      if (deps.forgetHistory) await Promise.resolve(deps.forgetHistory(id)).catch(() => {});
      for (const [other, st] of tabs) {
        if (!st.seen.includes(id)) continue;
        st.seen = st.seen.filter((c) => c !== id);
        if (other === tabId || !st.run) await setConversation(other, null);
      }
    }

    /** One port of ui/heads-up.html. Nothing passes before its token is right. */
    function servePort(port) {
      const sender = port.sender || {};
      const tabId = sender.tab && sender.tab.id;
      const page = chromeApi.runtime.getURL(PAGE);
      if (sender.id !== chromeApi.runtime.id || !Number.isInteger(tabId) || sender.frameId === 0
          || pageAddress(sender.url) !== pageAddress(page)) {
        try { port.disconnect(); } catch (_error) { /* already gone */ }
        return;
      }
      let role = null;
      port.onMessage.addListener(async (message) => {
        await ready();
        if (!message || typeof message !== 'object') return;
        const st = at(tabId);
        if (role) {
          if (ports.get(tabId) && ports.get(tabId)[role] !== port) return;
          try {
            await (role === 'field' ? onField(tabId, message) : onCard(tabId, message));
          } catch (error) {
            if (deps.warn) deps.warn('A message from the Heads up frame failed', error);
          }
          return;
        }
        const asked = message.type === 'hello' && ROLES.includes(message.role) ? message.role : null;
        const known = asked && st.tokens[asked];
        const doc = typeof sender.documentId === 'string' ? sender.documentId : '';
        if (!known || message.token !== known || (st.docs[asked] && doc && st.docs[asked] !== doc)) {
          try { port.postMessage({ type: REFUSED }); } catch (_error) { /* gone */ }
          return;
        }
        if (doc) st.docs[asked] = doc;
        role = asked;
        const mine = ports.get(tabId) || {};
        if (mine[role] && mine[role] !== port) { try { mine[role].disconnect(); } catch (_error) { /* gone */ } }
        mine[role] = port;
        ports.set(tabId, mine);
        save();
        port.postMessage({ type: 'ready', role });
        if (role === 'field') {
          port.postMessage({ type: 'draft', text: st.draft });
          port.postMessage(fieldState(tabId));
        } else {
          sent.delete(tabId);
          postCard(tabId, await cardState(tabId));
        }
      });
      port.onDisconnect.addListener(() => {
        const mine = ports.get(tabId);
        if (role && mine && mine[role] === port) delete mine[role];
      });
    }

    /**
     * The page is back after a navigation, or its content scripts are new.
     * `inject`: a new document, which has none yet.
     */
    async function restore(tabId, { inject = false } = {}) {
      await ready();
      const st = tabs.get(tabId);
      if (!(st && (st.open || cardUp(st) || st.run || st.starting || st.result)) && !(voice() && voice().live(tabId))) {
        if (st && st.outside) await look(tabId, true);   // the agent's pill comes by itself
        return;
      }
      await push(tabId, { inject });
    }

    /**
     * Enterprise mode has turned the autopilot off. The ask boxes close and a
     * task that is starting does not start; what was written stays. The runs are
     * the worker's to stop, and an answer stays until the user closes it.
     */
    async function autopilotOff() {
      await ready();
      for (const [tabId, st] of Array.from(tabs)) {
        if (st.starting) await stop(tabId);
        else if (st.open === 'ask') await closeBar(tabId);
      }
    }

    async function onTabRemoved(tabId) {
      await ready();
      tabs.delete(tabId);
      ports.delete(tabId);
      typing.delete(tabId);
      sent.delete(tabId);
      save();
      await withTabStore((envelope) => { tabStore.dropTabConversation(envelope, tabId); }).catch(() => {});
    }

    /** Whether the tab shows a run other than that session, or one that starts. */
    function holds(tabId, sessionId) {
      const st = tabs.get(tabId);
      return !!st && !!(st.starting || (st.run && st.run.sessionId !== sessionId));
    }

    /** Whether a run of ours works in the tab and the user may steer it. */
    function steeringIn(tabId) {
      const st = tabs.get(tabId);
      return !!(st && st.open === 'steer' && st.run && st.run.steerable && typing.has(tabId));
    }

    /**
     * Before a run's call: waits while the user types in the steer box. Resolves
     * the ms it waited, which do not count against the run's time.
     * options: tabId, keyboard (the call types), acts (it changes the page),
     * stopped() (the run is over).
     */
    async function hold(options) {
      const from = now();
      let told = false;
      while (steeringIn(options.tabId) && !options.stopped()) {
        const held = typing.get(options.tabId);
        const quiet = now() - Math.max(held.keyAt, options.keyboard ? held.openedAt : 0);
        if (options.keyboard ? quiet >= TYPING_IDLE_MS : quiet >= TYPING_PAUSE_MS || now() - from >= TYPING_PAUSE_MAX_MS) break;
        if (options.keyboard && !told) {
          told = true;
          deps.status(options.tabId, { phase: 'planning', statusText: 'Waiting while you type' });
        }
        await sleep(POLL_MS);
      }
      return now() - from;
    }

    /** After a run's click: the steer box takes the focus back. */
    function settled(tabId) {
      if (steeringIn(tabId)) deps.deliver(tabId, { action: 'headsUp', focus: true }, { inject: false });
    }

    const api = {
      onIcon: iconClicked, onPage, servePort, onLifecycle, onDelegation, onAgentWake, onActivated, onTabRemoved, autopilotOff, outside, restore, hold, holds, settled,
      offerReplay, onReplayDecision, refreshFields,
      // For voice input.
      push, setDraft, voiceCard, draft: (tabId) => at(tabId).draft, said, work, heard, drop, say,
      // For tests.
      ready, at, start, stop, steer, follow, openBar, closeBar, closeCard, setRun, pageState, fieldState, cardState, tabOfSession,
      idle: () => writes.then(() => withLog(() => false)).then(() => storeWrites)
    };
    return api;
  }

  const exported = { createHeadsUp, PORT, PAGE, KEY, SEARCH_KEY, TYPING_IDLE_MS, TYPING_PAUSE_MS, TYPING_PAUSE_MAX_MS };
  root.FsbHeadsUp = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
