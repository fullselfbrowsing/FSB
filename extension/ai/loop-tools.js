/**
 * Loop tools for the autopilot's agent loop (ai/agent-loop-pi.js).
 *
 * The tool list the model is given, one bounded dispatch per call through the
 * shared executor (ai/tool-executor.js), and the classification of what came
 * back into the outcome vocabulary the system prompt describes.
 * One global: FsbLoopTools.
 */
(function initLoopTools(root) {
  'use strict';

  const cjs = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require : null;
  const defs = cjs ? cjs('./tool-definitions.js') : null;
  const executor = cjs ? cjs('./tool-executor.js') : root;
  const Context = cjs ? cjs('./loop-context.js') : root.FsbLoopContext;
  const Provider = cjs ? cjs('./loop-provider.js') : root.FsbLoopProvider;
  const registry = () => (typeof TOOL_REGISTRY !== 'undefined' ? TOOL_REGISTRY : (defs ? defs.TOOL_REGISTRY : []));
  // Autopilot's vault tools: list_credentials and fill_credential, offered while
  // Enable Auto-Login is on, and list_payment_methods and fill_payment_method.
  // They stay out of the shared registry so the MCP server never offers them;
  // the executor routes the names to the vault.
  const vaultTools = () => (typeof AUTOPILOT_VAULT_TOOLS !== 'undefined' ? AUTOPILOT_VAULT_TOOLS : ((defs && defs.AUTOPILOT_VAULT_TOOLS) || []));
  const screenshots = () => root.FsbScreenshotAttachments || (cjs ? cjs('./screenshot-attachments.js') : null);

  const LIMITS = {
    callMs: 150000,      // one tool call; longer than the page's own 120 s sheet deadline
    boxMs: 600000,       // waiting for the user to answer a box of the browser's (watchBoxes)
    boxLines: 5,         // boxes one result tells of, the newest
    settles: 3,          // how often one step makes the page ready again after a box
    settleMs: 8000,      // waiting for a navigation to finish loading
    followMs: 5000,      // binding and preparing a tab the run moved to
    settlePollMs: 100,
    readyMs: 10000,      // injecting the page script after a navigation and waiting for it
    recordingEndMs: 5000, // how long the end of a run waits for its page recording to close
    closeMs: 2000,       // waiting for closed tabs to go; one whose page asks "Leave site?" stays
    closeTabs: 50,       // tabs one close_tab call takes
    snapshotChars: 12000, // the list of a page's elements
    resultChars: 1500,   // generic result detail
    dataChars: 6000      // capability and sheet payloads
  };

  // ---- the tool list -----------------------------------------------------
  // Registry tools the loop does not offer: the raw DOM dump, narration (the
  // overlay shows each action's visual_reason), memory, site guides (FSB no
  // longer ships any, so the tool answers "no guide" for every site), and the
  // four trigger tools, which only suit a caller that waits for a fire.
  const NOT_DECLARED = ['get_dom_snapshot', 'report_progress', 'search_memory', 'get_site_guide', 'trigger', 'stop_trigger', 'get_trigger_status', 'list_triggers'];
  // The tool that answers with a picture. A model that reads text only could
  // not see it, so it is not offered the tool (project, options.images).
  const IMAGE_TOOLS = ['capture_screenshot'];
  // Fields that exist for MCP callers. The loop owns the tab and the visual
  // session; the model gives visual_reason with each action, as they do.
  const HIDDEN_FIELDS = ['client', 'is_final', 'session_token', 'tab_id'];
  // Arguments of the shared tools that only the MCP path carries out
  // (ws/mcp-tool-dispatcher.js). This loop waits for its navigations itself
  // (settle) and always takes the page's elements as an outline (dispatch), so
  // its model is not offered them. LOOP_TEXT and WATCHED_TEXT keep the texts
  // that speak of them from it.
  const MCP_ONLY = {
    navigate: ['wait_until'],
    open_tab: ['wait_until'],
    execute_js: ['report'],
    get_page_snapshot: ['format']
  };
  const TERMINAL = { complete_task: 1, partial_task: 1, fail_task: 1 };
  // Calls that type or move the page's focus: they wait while the user types in FSB's own box.
  const KEYBOARD = { type_text: 1, insert_text: 1, press_enter: 1, press_key: 1, clear_input: 1, fill_sheet: 1, focus: 1, select_text_range: 1 };
  // Besides reads, what a run may do while the user is still saying the task: open a page and look around it.
  const EARLY = { navigate: 1, search: 1, open_tab: 1, switch_tab: 1, go_back: 1, go_forward: 1, scroll: 1, scroll_to_top: 1, scroll_to_bottom: 1, scroll_to_element: 1 };
  const NAVIGATION = { navigate: 1, go_back: 1, go_forward: 1, refresh: 1, search: 1, open_tab: 1, switch_tab: 1 };
  // These work while the run's page stands still behind a box of the browser's.
  const PAGELESS = { open_tab: 1, switch_tab: 1, list_tabs: 1, close_tab: 1, settings: 1, search_capabilities: 1 };
  const VALUE_TOOLS = { type_text: 1, select_option: 1, check_box: 1 };
  const TYPED_FALLBACKS = { RECIPE_DOM_FALLBACK_PENDING: 1, RECIPE_LEARN_PENDING: 1, RECIPE_EXPIRED: 1 };
  // Why the site or the network turned a capability call down, one entry for each
  // code of utils/capability-rot-detector.js. `unsure` marks the ones after which
  // the site may still have done what was asked. MCP clients get these codes
  // explained in mcp/src/errors.ts (CAPABILITY_ERROR_GUIDANCE).
  const CAPABILITY_FAILURES = {
    RECIPE_BAD_INPUT: { why: 'The site did not accept the params.', next: 'Check them against the params schema of the search hit. If they match it, do the same task with the page tools.' },
    RECIPE_LOGGED_OUT: { why: 'The site did not treat the request as signed in.', next: 'Read the page. If it asks for a sign-in, that comes first. If not, do the same task with the page tools.' },
    RECIPE_FORBIDDEN: { why: 'The site refused access. The signed-in account may not have it.' },
    RECIPE_HTTP_NOT_FOUND: { why: 'The site found nothing for these params.', next: 'Check any id in them. If they are right, do the same task with the page tools.' },
    RECIPE_HTTP_4XX: { why: 'The site refused the request.' },
    RECIPE_HTTP_5XX: { why: 'The site had an error of its own.', unsure: true },
    RECIPE_ENDPOINT_RETIRED: { why: 'The site no longer offers this request. Do not call this capability again.' },
    RECIPE_RATE_LIMITED: { why: 'The site is limiting requests.' },
    RECIPE_TIMEOUT: { why: 'The site did not answer in time.', unsure: true },
    RECIPE_NETWORK_ERROR: { why: 'The request got no usable answer.', unsure: true },
    RECIPE_RESPONSE_TOO_LARGE: { why: 'The answer was too large.', unsure: true, next: 'Ask for less if the params allow it. If not, do the same task with the page tools.' },
    RECIPE_RESPONSE_SHAPE_INVALID: { why: 'The site answered without the data FSB expects. An id in the params may be wrong.', unsure: true }
  };
  const TARGET_FLAGS = ['valueChanged', 'textContentChanged', 'checkedChanged', 'selectedIndexChanged', 'classChanged', 'ariaExpandedChanged',
    'ariaSelectedChanged', 'ariaCheckedChanged', 'ariaPressedChanged', 'dataStateChanged', 'openChanged', 'elementLost', 'relatedVisibilityChanged'];

  // Declared here and nowhere else: they stay out of the shared registry and
  // the MCP surface. The executor already routes both names to the router.
  const CAPABILITY_TOOLS = [
    {
      name: 'search_capabilities',
      description: 'Search the FSB capability catalog by intent. Use it before page tools for first-party actions on the current site. Returns up to five ranked capabilities, each with its slug, service, side-effect class (read, mutate or destructive), readinessStatus, a description and the JSON Schema of its params. Results are biased toward the current tab\'s site. Only t1-ready hits can be run directly.',
      inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What you want to do, in plain words. Example: "show my github notifications".' } }, required: ['query'] }
    },
    {
      name: 'invoke_capability',
      description: 'Run a capability by slug, taken from a search_capabilities hit, with params that match the hit\'s schema. A t1-ready capability calls the site\'s own web API in the user\'s signed-in session and returns a structured result. A mutating capability has real side effects, so check its side-effect class first. If the result is RECIPE_DOM_FALLBACK_PENDING, RECIPE_LEARN_PENDING or RECIPE_EXPIRED, the capability is not available right now: do the same task with the page tools.',
      inputSchema: { type: 'object', properties: { slug: { type: 'string', description: 'Capability slug from a search_capabilities hit.' }, params: { type: 'object', description: 'Parameters that match the hit\'s params schema.' } }, required: ['slug'] }
    }
  ];

  // FSB's own settings, by the same routes MCP clients use (settingsCall): the
  // schema in config/config.js says what can be read and changed. An outside
  // agent may not write settings through an agent it starts, so a run it
  // started with run_task reads them only.
  const SETTINGS_TOOL = {
    name: 'settings',
    description: 'Read or change FSB\'s own settings, not those of the web page. No arguments returns every setting; key returns one with its allowed values; key and value changes it. Change a setting only when the user\'s task asks for it. API keys, endpoints and other protected settings cannot be changed here: the user does that in the FSB Control Panel. When to use: the task is about FSB itself, such as "turn on debug mode" or "which model do you use?".',
    readOnlyDescription: 'Read FSB\'s own settings, not those of the web page. No arguments returns every setting; key returns one with its allowed values. This task cannot change them.',
    properties: {
      key: { type: 'string', description: 'The setting to read or change, for example "debugMode". Read all of them first if you do not know the key.' },
      value: { type: 'string', description: 'The new value, as text: "true", "50" or "bottom-center". Leave it out to read the setting.' }
    }
  };
  const settingsTool = (watched, reason) => (watched
    ? { name: SETTINGS_TOOL.name, description: SETTINGS_TOOL.description, inputSchema: { type: 'object', properties: Object.assign({}, SETTINGS_TOOL.properties, { visual_reason: reason }), required: ['visual_reason'] } }
    : { name: SETTINGS_TOOL.name, description: SETTINGS_TOOL.readOnlyDescription, inputSchema: { type: 'object', properties: { key: Object.assign({}, SETTINGS_TOOL.properties.key, { description: 'The setting to read. Leave it out to read them all.' }) }, required: [] } });

  // A sentence added for this loop's model. On real pages a model that read the
  // page's refusal correctly still closed with complete_task and quoted it.
  const LOOP_NOTES = {
    complete_task: 'Not when the page refused any part of the task (an invalid code, an option it does not offer, an error message): end with partial_task or fail_task then, even if your summary reports the refusal.'
  };

  // Text this loop's model reads in place of the shared text, and `properties`
  // in place of the shared fields (visual_reason stays).
  // The shared execute_js text is for MCP clients and used to say "try
  // execute_js FIRST". Found live: this loop's model did, passed snapshot refs
  // such as e25 to querySelector and re-enabled a disabled button. The shared
  // text now sends actions to the native tools, but still shows querySelector
  // patterns and a JS click. For this loop it is a fallback, listed after the
  // page tools (project).
  // close_tab and list_tabs speak of agents and their tabs over MCP. This loop
  // closes several tabs at once, by the ids list_tabs gives (closeTabs).
  const FALLBACK = 'execute_js';
  const LOOP_TEXT = {
    close_tab: {
      description: 'Close one or more of this task\'s tabs, by tab ID. The tab you are working in stays open: use switch_tab first to close it. A page with unsaved changes may ask the user before it closes. When to use: to clean up tabs this task opened. Related: list_tabs (get the tab IDs first).',
      properties: {
        tabIds: { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: LIMITS.closeTabs, description: 'IDs of the tabs to close, from list_tabs. For example [12] or [12, 15].' }
      },
      required: ['tabIds']
    },
    list_tabs: {
      description: 'List this task\'s tabs with their ID, title and address; the one you are working in is marked. When to use: before switch_tab or close_tab. Related: switch_tab (work in another tab), open_tab (open a new tab), close_tab (close tabs).'
    },
    execute_js: {
      description: 'Run JavaScript in the page. A fallback: use it only when a page tool cannot do the job (read_page or get_page_snapshot to read, click, type_text, select_option or check_box to act). Refs such as e12 come from get_page_snapshot and are not CSS selectors, so querySelector cannot find them. The code runs as a function body: use return to send a value back. Promises are not awaited. Its effect is not checked, so read the page afterwards. Never use it to submit a form or to force a disabled control: meet the page\'s precondition, or report the block.',
      fields: { code: 'JavaScript to run as a function body, for example "return location.href;".' }
    },
    read_page: {
      description: 'Read the text of the current page, with its links. When to use: as the FIRST step on a new page, and to confirm results. Reads the main content on the screen and says when it left something out. Waits for a page that is still loading. Related: get_page_snapshot (the elements to act on), scroll (load more content before reading).',
      fields: {
        full: 'true reads the whole page, not only the screen.',
        // Some models fill in every argument they are offered. Told only what
        // "all" adds, one asked for it in half of its reads.
        scope: 'Default main. all adds navigation, header, footer and sidebars; use it only when a note says that a part you need was left out.'
      }
    },
    // The shared text is about the markdown snapshot, which MCP clients get
    // unless they ask for the outline.
    get_page_snapshot: {
      description: 'List what you can act on in the current page, one line each, with a ref such as e12 to pass as the selector, what a field holds, whether a box is checked and which options a dropdown has. A "text" line holds the words beside the elements under it, such as their row or card. Says what it leaves out. When to use: BEFORE any click/type/interaction, and on each new page. Related: read_page (the text of the page), get_text (single element text).',
      fields: {
        find: 'Only elements whose role, name, value or row holds these words, anywhere on the page.',
        within: 'Only what is inside this selector or ref.',
        diff: 'Only what changed since the last snapshot.',
        max_items: 'Default 80, at most 200.',
        links: 'Add where links go.',
        scope: 'Default main. all adds navigation, footer and sidebars, and the page behind a dialog; use it only when a note says that a part you need is not listed.'
      }
    }
  };

  // A run the user watches (one started from the bar): which of its tabs is in
  // front of them is the harness's to decide, not the model's
  // (utils/run-attention.js). So open_tab and switch_tab lose `active` there,
  // the shared switch_tab text, which is about that choice, gives way, and
  // open_tab's goes without its sentence on it.
  // A run an MCP client started keeps both tools as they are.
  // Its window is the user's, too: there list_tabs shows every tab of the
  // window, and close_tab may close the user's when the task asks for that.
  const WATCHED_TEXT = {
    close_tab: {
      description: 'Close one or more tabs in this window, by tab ID. Tabs this task opened may be closed once they are no longer needed. Close the user\'s own tabs only when the task asks for that, and leave pinned tabs open unless the task names them. These stay open whatever you ask: the tab you are working in, the tab the user is looking at, and a tab another task or agent is using. A page with unsaved changes may ask the user before it closes. When to use: the task asks to close tabs, or to clean up tabs this task opened. Related: list_tabs (get the tab IDs first).'
    },
    list_tabs: {
      description: 'List the tabs in this window with their ID, title and address. Marked are the one you are working in, pinned tabs, tabs this task opened, and tabs you can only close, not work in. When to use: before switch_tab or close_tab. Related: switch_tab (work in another tab), open_tab (open a new tab), close_tab (close tabs).'
    },
    open_tab: {
      drop: ['active'],
      description: 'Open a new browser tab with the given URL. Returns the new tab ID. When to use: when you need to work on a different site without losing the current page. Related: switch_tab (switch between open tabs), list_tabs (see all open tabs), navigate (change URL in current tab instead).'
    },
    switch_tab: {
      drop: ['active'],
      description: 'Move this task to another of its tabs, by tab ID. Your next calls act in that tab. When to use: to work in a tab one of your actions opened, or to go back to an earlier one. Related: list_tabs (get the tab IDs first), open_tab (open a new tab).'
    }
  };

  // A task the user speaks: its closing call is a few words on a small card
  // (loop-context.js VOICE_RULES). The shared text asks for a summary of what
  // was accomplished, and found live that is what came: 58 words on a page
  // the user had asked to open and was looking at.
  const SPOKEN_TEXT = {
    complete_task: {
      description: 'Signal that the task is fully complete. ONLY call this when the user\'s requested task has been fully achieved. The user sees the summary and nothing else, so it holds the answer to what they asked, or "Done". Never include passwords, tokens, API keys, or sensitive form values.',
      fields: { summary: 'What the user asked to know, in one or two short sentences, or one short line for each thing they asked for. "Done" when they only asked you to do something.' }
    },
    partial_task: {
      fields: {
        summary: 'What is done, in one short sentence.',
        blocker: 'What stopped you, in one short sentence (e.g. "The site asks you to sign in").',
        next_step: 'What the user should do now, in one short sentence.'
      }
    },
    fail_task: { fields: { reason: 'Why it cannot be done, in one short sentence (e.g. "The shop does not sell this mug").' } }
  };

  // Tool text as this loop's model should read it: no multi-agent tail, no
  // sentence about a field or tool the loop does not offer.
  const plainText = (text) => String(text || '')
    .replace(/\s*Multi-agent:[\s\S]*$/, '')
    .replace(/[^.]*\b(?:session_token|tab_id|visual_reason|is_final|start_visual_session)\b[^.]*\.\s*/g, ' ')
    .replace(/,\s*get_dom_snapshot \(raw DOM\)/g, '')
    .replace(/get_dom_snapshot/g, 'get_page_snapshot')
    .replace(/\s{2,}/g, ' ').trim();

  /**
   * The tools declared to the model: the registry minus NOT_DECLARED, without
   * the MCP-only fields, with execute_js moved after the other registry tools,
   * then settings, then the vault tools (two for cards, and two for logins with
   * options.logins), then the two capability tools unless switched off. With
   * options.spoken the closing tools ask for less text.
   * 57 - 8 + 1 + 2 + 2 = 54, and 56 with the logins. With options.images false
   * the model reads text only, and capture_screenshot is left out as well.
   */
  function project(options) {
    const shared = registry();
    const watched = !(options && options.watched === false);
    const leftOut = options && options.images === false ? NOT_DECLARED.concat(IMAGE_TOOLS) : NOT_DECLARED;
    const reasonField = (shared.find((t) => t.name === FALLBACK).inputSchema.properties || {}).visual_reason;
    const ordered = shared.filter((t) => t.name !== FALLBACK).concat(shared.filter((t) => t.name === FALLBACK), settingsTool(watched, reasonField), vaultTools().filter((t) => t._setting !== 'enableLogin' || !!(options && options.logins)));
    const tools = ordered.filter((t) => leftOut.indexOf(t.name) < 0).map((t) => {
      const own = Object.assign({}, LOOP_TEXT[t.name], watched ? WATCHED_TEXT[t.name] : null, options && options.spoken ? SPOKEN_TEXT[t.name] : null);
      const dropped = (MCP_ONLY[t.name] || []).concat(own.drop || []);
      const shape = t.inputSchema || { type: 'object', properties: {} };
      const reason = (shape.properties || {}).visual_reason;
      const schema = own.properties
        ? Object.assign({}, shape, { properties: Object.assign({}, own.properties, reason ? { visual_reason: reason } : {}), required: own.required.concat(reason ? ['visual_reason'] : []) })
        : shape;
      const properties = {};
      for (const key of Object.keys(schema.properties || {})) {
        if (HIDDEN_FIELDS.indexOf(key) >= 0 || dropped.indexOf(key) >= 0) continue;
        const field = schema.properties[key];
        const text = own.fields && own.fields[key] ? own.fields[key] : (field && typeof field.description === 'string' ? plainText(field.description) : null);
        properties[key] = text === null ? field : Object.assign({}, field, { description: text });
      }
      const required = (schema.required || []).filter((key) => HIDDEN_FIELDS.indexOf(key) < 0);
      const description = (own.description || plainText(t.description)) + (LOOP_NOTES[t.name] ? ' ' + LOOP_NOTES[t.name] : '');
      return { name: t.name, description, inputSchema: Object.assign({}, schema, { properties, required }) };
    });
    return (options && options.capabilities === false) ? tools : tools.concat(CAPABILITY_TOOLS);
  }

  const definition = (name) => registry().find((t) => t.name === name) || vaultTools().find((t) => t.name === name) || null;
  const isTerminal = (name) => TERMINAL[name] === 1;
  const usesKeyboard = (name) => KEYBOARD[name] === 1;
  const isRead = (name) => { const def = definition(name); return name === 'search_capabilities' || !!(def && def._readOnly === true); };
  const isEarly = (name) => EARLY[name] === 1 || (isRead(name) && !isTerminal(name));

  // ---- bounded waits -----------------------------------------------------
  // Time the user takes, typing in the bar or answering FSB's vault sheet or a
  // box of the browser's, is given back to the run. Not to one an MCP client
  // waits for: it cannot answer later than its client listens.
  const waitedFor = (run) => !!(run.options && run.options.source === 'mcp');
  function giveBack(run, ms) {
    if (!(ms > 0) || waitedFor(run)) return;
    run.deadline += ms;
    run.hardDeadline += ms;
  }

  // Notes on the run that a vault sheet or a box of the browser's asks the
  // user something, and gives the time back once neither does any more. Both
  // can be open together, so they are counted.
  function asking(run, open) {
    run.asks = Math.max(0, (run.asks || 0) + (open ? 1 : -1));
    if (open && run.asks === 1) {
      run.askedAt = Date.now();
    } else if (!run.asks && run.askedAt) {
      giveBack(run, Date.now() - run.askedAt);
      run.askedAt = 0;
    }
  }

  // Whether the run's clock stands still because the user is asked something.
  function standsStill(run) {
    boxHere(run);   // a box nobody answered in time no longer stops it
    return !!run.askedAt && !waitedFor(run);
  }

  /**
   * Runs `work` and settles with the first of: its result, a user stop, the
   * run's time budget, or `capMs`. Neither limit runs while FSB's vault sheet
   * or a box of the browser's asks the user something. Every wait the loop
   * makes inside a tool call goes through here. The work itself cannot be
   * cancelled, only left.
   * @returns {Promise<{value?: *, error?: Error, stopped?: boolean, expired?: boolean, late?: boolean}>}
   */
  function bounded(run, work, capMs) {
    return new Promise((resolve) => {
      const cap = typeof capMs === 'number' ? capMs : Infinity;
      const givenAt = run.deadline;
      const end = Date.now() + cap;
      let timer = null;
      let settled = false;
      const finish = (out) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        run.signal.removeEventListener('abort', onStop);
        resolve(out);
      };
      const onStop = () => finish({ stopped: true });
      if (run.signal.aborted) { finish({ stopped: true }); return; }
      run.signal.addEventListener('abort', onStop, { once: true });
      const left = () => run.deadline - Date.now();
      const capped = () => end + (run.deadline - givenAt) - Date.now();
      const arm = (ms) => { timer = setTimeout(watch, Math.max(0, ms)); };
      const watch = () => {
        const next = Math.min(left(), capped());
        if (next > 0) arm(next);
        else if (standsStill(run)) arm(1000);
        else finish(left() <= capped() && !boxHere(run) ? { expired: true } : { late: true });
      };
      arm(Math.min(left(), capped()));
      Promise.resolve().then(work).then((value) => finish({ value }), (error) => finish({ error }));
    });
  }

  const pause = (run, ms) => bounded(run, () => new Promise(() => {}), ms);

  async function tabInfo(tabId) {
    try { return await chrome.tabs.get(tabId); } catch (_error) { return null; }
  }

  // After a navigation: wait for the load to finish, then put the page script
  // back. A new document has none until it is injected, so without this the
  // next call in the reply would be sent into a page that cannot hear it.
  async function settle(run, tabId) {
    let waiting = true;
    await bounded(run, async () => {
      while (waiting) {
        const tab = await tabInfo(tabId);
        if (!tab || tab.status !== 'loading') return;
        await new Promise((resolve) => setTimeout(resolve, LIMITS.settlePollMs));
      }
    }, LIMITS.settleMs);
    waiting = false;   // the wait was left; stop polling
    if (typeof root.ensureContentScriptInjected === 'function') await bounded(run, () => Promise.resolve(root.ensureContentScriptInjected(tabId, 1)).catch(() => false), LIMITS.readyMs);
  }

  // ---- the browser's own boxes ---------------------------------------------
  // alert(), confirm(), prompt() and "Leave site?" stop their page until
  // somebody answers. The answer is the user's: the run waits for it and the
  // model is told what it was (design-system/decisions/0062). Chrome reports
  // them to the debugger FSB holds on the run's tabs (utils/dialog-watch.js).
  // Without that debugger a page only falls silent, and `pending` in execute()
  // is all there is to say.

  /**
   * Watches for boxes while a run works. Returns how to stop.
   * run.boxes: `met`, the open ones the run came upon in the tab it was in, by
   * tab; `told`, the ones that are gone since, for the next result; `count`,
   * how many there were; `asks`, whether one stops the run's clock now.
   */
  function watchBoxes(run) {
    const watch = root.FsbDialogWatch;
    if (!watch || !watch.onClosed) return () => {};
    const boxes = run.boxes = { met: new Map(), told: [], count: 0, asks: false };
    const opened = () => { boxHere(run); };
    const closed = (tabId, dialog, accepted) => {
      if (!boxes.met.delete(tabId)) return;
      boxes.told = boxes.told.concat({ tabId, dialog, accepted }).slice(-LIMITS.boxLines);
      boxHere(run);
    };
    watch.onOpened.addListener(opened);
    watch.onClosed.addListener(closed);
    return () => { watch.onOpened.removeListener(opened); watch.onClosed.removeListener(closed); };
  }

  /**
   * The box that is open in the tab the run works in, or null. `late` once the
   * user has not answered for as long as a run waits. The run's clock is kept
   * in step here: it stands still while a box is open there and not late.
   */
  function boxHere(run) {
    const boxes = run.boxes;
    if (!boxes) return null;
    const tabId = run.session.tabId;
    const dialog = root.FsbDialogWatch.current(tabId);
    let box = dialog ? boxes.met.get(tabId) : null;
    if (dialog && !box) {
      box = { dialog, since: Date.now() };
      boxes.met.set(tabId, box);
      boxes.count += 1;
    }
    if (box) box.late = Date.now() - box.since >= (waitedFor(run) ? LIMITS.callMs : LIMITS.boxMs);
    const asks = !!box && !box.late;
    if (asks !== boxes.asks) { boxes.asks = asks; asking(run, asks); }
    return box || null;
  }

  // Waits for the user's answer, for as long as a run may.
  async function boxAnswered(run) {
    let waiting = true;
    await bounded(run, async () => {
      while (waiting) {
        const box = boxHere(run);
        if (!box || box.late) return;
        await new Promise((resolve) => setTimeout(resolve, LIMITS.settlePollMs));
      }
    }, LIMITS.callMs);
    waiting = false;
  }

  // settle(), once the user has answered the box in the way, and again when
  // one came up meanwhile: a page behind a box neither loads nor takes its
  // script. A box is still there afterwards when no answer came, or the run
  // was stopped.
  async function arrive(run, tabId) {
    for (let i = 0; i < LIMITS.settles; i += 1) {
      if (boxHere(run)) await boxAnswered(run);
      if (boxHere(run) || run.signal.aborted) return;
      const met = run.boxes ? run.boxes.count : 0;
      await settle(run, tabId);
      if (!run.boxes || run.boxes.count === met) return;
    }
  }

  // The words for the model. The text of a box is the page's, so filled
  // secrets in it are hidden as in any result.
  const STAYED = 'Do not leave this page again. For another address use open_tab. Otherwise go on here, or end with partial_task and say what is left.';
  const WENT_OUT = 'This call had already gone out to the page, so do not send it again once they have answered.';
  const ELSEWHERE = 'Do not wait for it. Work in another tab (open_tab or switch_tab), or end with partial_task and say that this page waits for their answer.';
  const boxText = (dialog) => (dialog.type === 'beforeunload' ? '"Leave site?"' : (dialog.message ? JSON.stringify(dialog.message) : ''));

  // A box nobody has answered.
  function boxWaits(run, { dialog }) {
    const text = boxText(dialog);
    return scrub(run.session.tabId, 'The page waits for the user, and nothing works in it until they answer. '
      + (dialog.type === 'alert' ? 'It shows them a message' + (text ? ': ' + text : ' without text.') : 'It asks them' + (text ? ': ' + text : ' a question without text.')));
  }

  // A box that is gone, and what the user answered.
  function boxLine(run, { tabId, dialog, accepted }) {
    const page = tabId === run.session.tabId ? 'The page' : 'The page in tab ' + tabId;
    const text = boxText(dialog);
    let line;
    // One button: there is no answer to tell.
    if (dialog.type === 'alert') line = page + ' showed a message' + (text ? ': ' + text : ' without text.');
    else {
      line = page + ' asked the user ' + (dialog.type === 'prompt' ? 'to type an answer to ' : '') + (text || 'a question without text');
      const [yes, no] = dialog.type === 'beforeunload' ? ['chose to leave', 'chose to stay'] : ['pressed OK', 'pressed Cancel'];
      line += accepted === null ? '. The question is gone, and their answer is not known.' : ', and they ' + (accepted ? yes : no) + '.';
      if (accepted && dialog.type === 'prompt') line += ' What they typed is not shown to you.';
    }
    return scrub(tabId, line);
  }

  // ---- tab scope ---------------------------------------------------------
  // The tabs this run may act in: the ones it started with, the one it is on,
  // the ones it opened (followTab) and the ones its own calls spawned, once the
  // registry has given those to its agent. What else the agent owns is not this
  // run's: every task started from the bar shares one agent, which keeps their
  // tabs until they close.
  function scope(run) {
    const ids = new Set(Array.isArray(run.session.allowedTabs) ? run.session.allowedTabs : []);
    ids.add(run.session.tabId);
    const reg = root.fsbAgentRegistryInstance;
    if (run.session.agentId && reg && typeof reg.getAgentTabs === 'function') {
      try { for (const id of reg.getAgentTabs(run.session.agentId) || []) if (run.spawned.has(id)) ids.add(id); } catch (_error) { /* registry is advisory here */ }
    }
    return ids;
  }

  // Tabs that joined the scope since the last look, for a note to the model.
  async function newTabs(run) {
    const found = [];
    for (const id of scope(run)) {
      if (run.knownTabs.has(id)) continue;
      run.knownTabs.add(id);
      const tab = await tabInfo(id);
      if (tab) found.push({ id, url: tab.url || '' });
    }
    return found;
  }

  // ---- classification ----------------------------------------------------
  const OUTCOME = {
    read: { kind: 'ok', label: 'ok' },
    changed: { kind: 'ok', label: 'ok · page changed' },
    value: { kind: 'ok', label: 'ok · value set' },
    unchecked: { kind: 'ok', label: 'ok · not checked' },
    done: { kind: 'ok', label: 'ok · done' },
    sent: { kind: 'sent', label: 'sent · no change seen' },
    unknown: { kind: 'unknown', label: 'error: delivery unknown' },
    undelivered: { kind: 'undelivered', label: 'error: not delivered' }
  };
  const failed = (text) => ({ kind: 'failed', label: 'error: ' + Context.clip(String(text || 'the action failed').replace(/\s+/g, ' '), 400) });

  /**
   * What one dispatch amounted to.
   * @param {string} name - Tool name
   * @param {Object|null} raw - The executor's { success, hadEffect, error, navigationTriggered, result }
   * @param {{left?: Object, urlBefore?: string, urlAfter?: string, asked?: string, pending?: string}} facts - How the wait ended, the tab address around the call, the address a navigate or open_tab asked for, and the one a page that is still at its old address is on its way to
   */
  function classify(name, raw, facts) {
    const f = facts || {};
    const moved = !!(f.urlBefore && f.urlAfter && f.urlBefore !== f.urlAfter);
    if (f.left && (f.left.expired || f.left.late)) return moved ? OUTCOME.changed : OUTCOME.unknown;
    if (!raw) return failed(f.left && f.left.error ? f.left.error.message : 'no result');
    const r = (raw.result && typeof raw.result === 'object') ? raw.result : {};
    // What the loop did itself and looked at. No text in it, a tab's title for
    // example, is read as a sign of anything else.
    if (raw.seen) return raw.success ? (raw.read ? OUTCOME.read : OUTCOME.done) : failed(raw.error);
    const def = definition(name);
    const errorText = String(raw.error || r.error || '');
    // The executor reports a missing receiver as a successful navigation.
    if (r.bfCacheDetected === true || /Receiving end does not exist|Could not establish connection|No tab with id|Tab was closed/i.test(errorText)) return OUTCOME.undelivered;
    if (raw.success) {
      if (isRead(name)) return OUTCOME.read;
      if (f.pending && NAVIGATION[name]) return OUTCOME.sent;
      if (name === 'invoke_capability' || name === 'execute_js' || (def && def._route === 'cdp')) return OUTCOME.unchecked;
      const changes = (r.verification && r.verification.changes) || {};
      if (moved || raw.navigationTriggered || r.navigationTriggered || changes.urlChanged) return OUTCOME.changed;
      if (NAVIGATION[name]) return OUTCOME.unchecked;
      if (r.hadEffect === false) return OUTCOME.sent;
      if (VALUE_TOOLS[name] && (typeof r.actualValue === 'string' || typeof r.checked === 'boolean' || r.alreadyInState === true
        || changes.valueChanged || changes.checkedChanged || changes.selectedIndexChanged)) return OUTCOME.value;
      if (TARGET_FLAGS.some((flag) => changes[flag] === true)) return OUTCOME.changed;
      return OUTCOME.unchecked;
    }
    if (r.mayHaveExecuted === true || r.outcome === 'unknown') return moved ? OUTCOME.changed : OUTCOME.sent;
    if (/message (port|channel) closed|back\/forward cache|context invalidated/i.test(errorText)) return moved ? OUTCOME.changed : OUTCOME.unknown;
    if (TYPED_FALLBACKS[r.code] || TYPED_FALLBACKS[r.reason] || TYPED_FALLBACKS[r.errorCode]) return OUTCOME.undelivered;
    if (def && def._route === 'cdp' && (r.retryable === true || r.code === 'TAB_NOT_FOREGROUND' || r.code === 'SCREENSHOT_DEBUGGER_BUSY')) return OUTCOME.undelivered;
    return failed(errorText || r.reason || r.code || (r.found === false ? 'the element did not appear in time' : ''));
  }

  // What a call that did not work adds to FSB's failure diagnostics: fixed
  // labels only, never page text or arguments (utils/failure-classifier.js).
  // `refused` says why a call never ran.
  function noteFailure(call, raw, outcome, left, refused) {
    const classifier = root.FsbFailureClassifier;
    if (!classifier || outcome.kind === 'ok' || (left && left.expired)) return;   // expired: the run's time was up, not the tool's
    if (raw && raw.loopRule) return;   // the loop's own rule turned the call away (ruledOut): no part of FSB failed
    const late = left && left.late ? (isRead(call.name) ? { success: false, code: 'ACTION_RESPONSE_TIMEOUT' } : { success: false, outcome: 'unknown' }) : null;
    try { classifier.action(call.name, call.args, late || raw || { success: false }, false, refused || null); } catch (_error) { /* diagnostics never break a run */ }
  }

  // The same for a call pi refused before it reached execute: a name that is
  // not declared, or arguments that do not fit the tool.
  function noteRefusal(run, name) {
    const known = run.declared.has(name);
    noteFailure({ name, args: null }, known ? null : local(false, null, 'Unknown tool: '), failed(''), null, known ? 'invalid_arguments' : null);
  }

  // ---- result text -------------------------------------------------------
  const DROP_KEYS = { success: 1, tool: 1, executionTime: 1, verification: 1, elementInfo: 1, elementSnapshot: 1, diagnostic: 1, stack: 1, hadEffect: 1, error: 1, reason: 1, action: 1 };

  /**
   * Whether a navigation landed where it was sent: the same host (with or
   * without www.) and path. A query or fragment the site adds does not count.
   * An address that cannot be read is taken as reached, so nothing is claimed.
   */
  function sameAddress(asked, landed) {
    const text = String(asked || '').trim();
    if (!text || text.charAt(0) === '/') return true;
    const parse = (u) => { try { return new URL(/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u); } catch (e) { return null; } };
    const a = parse(text);
    const b = parse(String(landed || ''));
    if (!a || !b) return true;
    const host = (u) => u.hostname.toLowerCase().replace(/^www\./, '');
    const path = (u) => u.pathname.replace(/\/+$/, '');
    return host(a) === host(b) && path(a) === path(b);
  }

  // A model that fills in every argument writes "None" for one it leaves out.
  const unlessNone = (value) => (/^(none|null|undefined)$/i.test(String(value).trim()) ? undefined : value);

  // What the page script says about its answer (a part it left out, a frame it
  // cannot read) goes before it, in the harness's voice.
  const noted = (r, text) => (typeof r.note === 'string' && r.note ? 'Note: ' + r.note + '\n' : '') + text;

  // What the model reads after a capability call that the site or the network
  // turned down: fixed sentences, the HTTP status and the wait the site asks for.
  function capabilityFailure(r) {
    const failure = CAPABILITY_FAILURES[r.code || r.errorCode];
    if (!failure) return '';
    const parts = [failure.why];
    if (Number.isInteger(r.status)) parts.unshift('HTTP ' + r.status + '.');
    if (r.retryAfterMs > 0) parts.push('It asks to wait ' + Math.ceil(r.retryAfterMs / 1000) + ' seconds before the next one.');
    if (failure.unsure) parts.push('If this capability changes something, look on the page first: the change may have gone through.');
    parts.push(failure.next || 'Do the same task with the page tools.');
    return parts.join(' ');
  }

  function detail(name, raw, outcome, facts) {
    const r = (raw && raw.result && typeof raw.result === 'object') ? raw.result : {};
    const lines = [];
    if (raw && raw.seen && r.report) return r.report;
    if (outcome.kind === 'ok') {
      if (name === 'read_page') return noted(r, typeof r.text === 'string' ? r.text : '');
      if (name === 'get_page_snapshot') return noted(r, r.snapshot || '');
      if (name === 'get_text') return String(r.text || r.value || '');
      // An unset attribute reads as null. What a field holds after typing, and
      // whether a box is ticked, live on the element, not in its attributes.
      if (name === 'get_attribute') {
        if (r.value !== null && r.value !== undefined) return 'value: ' + Context.clip(String(r.value), LIMITS.resultChars);
        return 'The element has no "' + r.attribute + '" attribute.' + (/^(value|checked|selected)$/i.test(String(r.attribute)) ? ' What a field holds now, and whether a box is ticked, is not an attribute: get_page_snapshot shows it.' : '');
      }
      if (name === 'list_tabs') return tabLines(r.tabs || []);
      if (name === 'capture_screenshot') return 'The screenshot is attached to this result.';
      if (name === 'type_text' && typeof r.actualValue === 'string') lines.push('field now holds: ' + JSON.stringify(Context.clip(r.actualValue, 200)));
      if (name === 'check_box' && typeof r.checked === 'boolean') lines.push('checked: ' + r.checked);
      if (name === 'execute_js') lines.push('returned: ' + Context.clip(String(r.result), LIMITS.dataChars));
    } else if (outcome.kind === 'undelivered' && (TYPED_FALLBACKS[r.code] || TYPED_FALLBACKS[r.reason] || TYPED_FALLBACKS[r.errorCode])) {
      lines.push('This capability is not available right now (' + (r.code || r.reason || r.errorCode) + '). Do the same task with the page tools.');
    } else if (outcome.kind === 'failed') {
      const why = name === 'invoke_capability' ? capabilityFailure(r) : '';
      if (why) lines.push(why);
    } else {
      const said = (raw && raw.error) || r.error || (facts.left && facts.left.expired ? 'The run\'s time budget ended while this call was in flight.' : (facts.left && facts.left.late ? 'No answer came back in time.' : ''));
      if (said) lines.push(Context.clip(String(said), 300));
    }
    // Found live: a size the list did not offer came back with "the element may have been
    // removed", and the model went looking for a select that was there all along.
    const noOption = /^No option matches/.test(String((raw && raw.error) || r.error || ''));
    if (outcome.kind === 'failed' && Array.isArray(r.suggestions)) {
      for (const s of r.suggestions.slice(0, 2)) if (typeof s === 'string' && !(noOption && /may have been removed/i.test(s))) lines.push('hint: ' + Context.clip(s, 200));
    }
    // Found live: a navigation bounced back to the sign-in page it started on read as
    // "ok · page changed" with no address, and the model took itself to be signed in.
    if (facts.pending) {
      // This used to read "the site sent the page elsewhere" while the browser asked the user whether to leave.
      if (NAVIGATION[name] || outcome.kind !== 'ok') {
        lines.push((facts.pending === facts.urlAfter ? 'The page has not loaded again yet.' : 'The page has not left ' + facts.urlAfter + ': ' + Context.clip(facts.pending, 300) + ' has not opened.')
          + ' The site may be slow, or the browser may be asking the user whether to leave this page. '
          + (NAVIGATION[name] ? 'Read the page before going on.' : 'If the page stays silent, work in another tab, or end with partial_task and say so.'));
      }
    } else if (facts.urlAfter && (NAVIGATION[name] || facts.urlAfter !== facts.urlBefore)) lines.push('address: ' + facts.urlAfter);
    // FSB's own pages are refused, and then no site sent the page anywhere.
    if (!facts.pending && facts.asked && facts.urlAfter && r.errorCode !== 'restricted_active_tab' && !sameAddress(facts.asked, facts.urlAfter)) {
      lines.push('This is not the address asked for (' + Context.clip(String(facts.asked), 300) + '): the site sent the page elsewhere. Read the page before going on.');
    }
    if (lines.length === 0 && outcome.kind === 'ok') {
      const rest = {};
      for (const key of Object.keys(r)) if (!DROP_KEYS[key] && r[key] !== null && r[key] !== undefined) rest[key] = r[key];
      const big = name === 'invoke_capability' || name === 'search_capabilities' || name === 'read_sheet';
      if (Object.keys(rest).length) lines.push(Context.clip(JSON.stringify(rest), big ? LIMITS.dataChars : LIMITS.resultChars));
    }
    return lines.join('\n');
  }

  // ---- secrets and page recording ------------------------------------------
  /**
   * A result with every secret FSB filled hidden (vault/secret-registry.js):
   * a password, a one-time code, a card number. The executor already scrubs
   * what it returns for its tab; this runs once more on what the loop is
   * about to send, so results the loop answers itself (get_page_snapshot)
   * are covered too.
   */
  function scrub(tabId, value) {
    const secrets = root.fsbSecretRegistry;
    // A scrub that throws ends the run on an error: the result is never sent unchecked.
    return secrets && typeof secrets.scrub === 'function' ? secrets.scrub(typeof tabId === 'number' ? tabId : null, value) : value;
  }

  // Page recording marks each action on the tab it targets. The first action
  // on a tab starts that tab's recording. Recording never blocks or fails a call.
  function recordStart(run, call, tabId) {
    const recorder = root.FsbPageRecorderHost;
    if (!recorder || typeof recorder.noteActionStart !== 'function') return Promise.resolve(false);
    return Promise.resolve().then(() => recorder.noteActionStart({
      driver: 'autopilot', sessionId: run.sessionId, agentId: run.session.agentId || null, tabId,
      actionId: call.id || null, tool: call.name,
      reason: scrub(tabId, Context.reasonOf(call) || Context.toolLabel(call.name, call.args))
    })).then(() => true, () => true);
  }

  function recordEnd(run, call, tabId, raw) {
    const recorder = root.FsbPageRecorderHost;
    if (!recorder || typeof recorder.noteActionEnd !== 'function') return;
    try {
      Promise.resolve(recorder.noteActionEnd({
        tabId, driver: 'autopilot', sessionId: run.sessionId, actionId: call.id || null, tool: call.name,
        success: !(raw && raw.success === false)
      })).catch(() => {});
    } catch (_error) { /* best effort */ }
  }

  // The run's page recording ends when the run does.
  async function endRecording(sessionId) {
    const recorder = root.FsbPageRecorderHost;
    if (!recorder || typeof recorder.finalizeAutopilotSession !== 'function') return;
    let timer = null;
    try {
      await Promise.race([recorder.finalizeAutopilotSession(sessionId), new Promise((resolve) => { timer = setTimeout(resolve, LIMITS.recordingEndMs); })]);
    } catch (_error) { /* best effort */ } finally { clearTimeout(timer); }
  }

  // ---- sign-in -----------------------------------------------------------
  /**
   * With Enable Auto-Login on, a login page is signed in to before the model
   * is asked (background.js fsbAutopilotSignIn): a login saved in the FSB vault
   * fills, or FSB asks the user on the page. The model gets a note when FSB
   * filled the form, never a secret. Resolves to false when the run stopped
   * meanwhile.
   */
  async function signIn(run) {
    const hook = run.options.signInOnLoginPage;
    if (typeof hook !== 'function' || boxHere(run)) return true;   // a page behind a box cannot be looked at; there is a next time
    const open = new AbortController();   // the prompt goes when the loop stops waiting for it
    const left = await bounded(run, () => hook(run.sessionId, run.session, { signal: open.signal, asking: (on) => asking(run, on) }), LIMITS.callMs);
    open.abort();
    if (left.stopped || run.stopped()) return false;
    if (left.error) {
      try { automationLogger.warn('Sign-in step failed', { sessionId: run.sessionId, error: left.error.message || String(left.error) }); } catch (_error) { /* logging only */ }
    }
    if (typeof left.value === 'string' && left.value) run.history.push(Provider.userMessage(left.value));
    return true;
  }

  // ---- dispatch ----------------------------------------------------------
  // Session history and metrics get the classified outcome, so a call that
  // never reached the page is not recorded as a success.
  function noteSideEffects(run, call, outcome) {
    const session = run.session;
    const success = outcome.kind === 'ok';
    try {
      if (!Array.isArray(session.actionHistory)) session.actionHistory = [];
      session.actionHistory.push({ tool: call.name, params: Context.bare(call.args), result: { success, hadEffect: outcome === OUTCOME.changed || outcome === OUTCOME.value, error: success ? null : outcome.label }, timestamp: Date.now(), iteration: run.step });
      const recorder = root.fsbMcpMetricsRecorder;
      if (recorder && typeof recorder.recordDispatch === 'function') {
        recorder.recordDispatch({
          client: 'Autopilot', tool: call.name, success, dispatcher_route: 'autopilot',
          requestMetadata: { textLength: call.args && typeof call.args.text === 'string' ? call.args.text.length : 0 },
          drivingModel: { provider: run.settings.providerKey, model_id: run.settings.model, reasoning_tokens: undefined }
        });
      }
    } catch (_error) { /* bookkeeping never fails a call */ }
  }

  // The status line for a reply, or for one of its calls (Context.overlayLine),
  // with filled secrets hidden as in a result. Kept on run.lastLine.
  function statusLine(run, text, calls) {
    run.lastLine = scrub(run.session.tabId, Context.overlayLine(text, calls, run.reason));
    return run.lastLine;
  }

  // Keeps the tab's visual session alive. The loop sends the pill its status
  // itself, so the tick does not (broadcast: false).
  function signalActivity(run, call) {
    try {
      const utils = (typeof MCPVisualSessionLifecycleUtils !== 'undefined') ? MCPVisualSessionLifecycleUtils : null;
      if (utils && typeof utils.recordVisualSessionTick === 'function') {
        utils.recordVisualSessionTick(run.session.tabId, run.session.agentId, { client: 'Autopilot', visualReason: run.reason || Context.toolLabel(call.name, call.args), driver: 'autopilot', isFinal: false, broadcast: false });
      }
      const icon = root.fsbActionIcon;
      const classifyIcon = defs ? defs.resolveIconActivity : root.resolveIconActivity;
      if (run.session.animatedActionHighlights !== false && icon && typeof icon.noteActivity === 'function' && typeof classifyIcon === 'function') {
        const activity = classifyIcon(call.name);
        if (activity) icon.noteActivity(run.session.tabId, activity, run.sessionId);
      }
    } catch (_error) { /* presentation only */ }
  }

  // The icon rests when the run is over, and not a minute after its last step.
  function restIcon(run) {
    try {
      const icon = root.fsbActionIcon;
      if (icon && typeof icon.endActivity === 'function') icon.endActivity(run.sessionId);
    } catch (_error) { /* presentation only */ }
  }

  // The executor's own result shape, for calls the loop answers itself.
  const local = (success, result, error) => ({ success, hadEffect: false, error: error || null, navigationTriggered: false, result: result || null });
  // A call that one of the loop's own rules turns away before it reaches the
  // browser. `loopRule` names the rule. The model reads the text as it reads
  // any failed call, and the failure diagnostics get nothing (noteFailure).
  const ruledOut = (loopRule, text) => Object.assign(local(false, null, text), { loopRule });

  async function dispatch(run, call, tabId, wanted, signal) {
    const session = run.session;
    const args = Context.bare(call.args);   // visual_reason is for the user, not for the page
    if (call.name === 'get_page_snapshot') {
      // The outline MCP clients can ask for (content/dom-analysis.js
      // buildOutline). details and fill put into it what they would find out
      // with a second call, and texts lets a later diff name new messages.
      const ask = {
        action: 'getOutline',
        options: { details: true, fill: true, texts: true, maxChars: LIMITS.snapshotChars, find: unlessNone(args.find), within: unlessNone(args.within), diff: args.diff === true, maxItems: args.max_items, links: args.links === true, scope: args.scope }
      };
      // Safari can answer a message with nothing; background.js asks again then.
      const reply = typeof root.fsbSendToMainFrame === 'function'
        ? await root.fsbSendToMainFrame(tabId, ask)
        : await chrome.tabs.sendMessage(tabId, ask, { frameId: 0 });
      return reply && reply.success && reply.outline
        ? local(true, { snapshot: reply.outline, elementCount: reply.elementCount || 0, note: reply.note || null })
        : local(false, null, (reply && reply.error) || 'Snapshot unavailable');
    }
    if (call.name === 'switch_tab' && !scope(run).has(Number(args.tabId))) {
      return ruledOut('tab_outside_task', 'Tab ' + args.tabId + ' is not one of this task\'s tabs. Use list_tabs to see them.');
    }
    // A run starts with every tab of its window, so another run can be in one.
    if (call.name === 'switch_tab' && run.tabBusy(Number(args.tabId))) {
      return local(false, null, 'Another task is working in tab ' + args.tabId + ' right now, so this task cannot use it.');
    }
    // A model that reads text only is not offered this tool (project). One that
    // refused an image in the middle of a run still has it declared.
    if (call.name === 'capture_screenshot' && run.noImages) return ruledOut('no_images', 'This model does not accept images. Use read_page or get_page_snapshot instead.');
    if (call.name === 'capture_screenshot' && run.shots.length >= Provider.LIMITS.screenshotsPerRun) {
      return ruledOut('screenshot_limit', 'This run has reached its limit of ' + Provider.LIMITS.screenshotsPerRun + ' screenshots. Use read_page or get_page_snapshot instead.');
    }
    // Found in stage 3: stuck at a sign-in, the model typed made-up passwords.
    // Text the user did not give goes out marked, and a password field then
    // refuses it (content/actions.js type, background/cdp-tools.js prepareCdpTextTarget).
    // The user gives text in the task, in a message sent while the task works,
    // or in an earlier task of the conversation (run.given). Saved sign-ins are
    // FSB's to fill.
    const typed = String(args.text || '');
    const given = [session.task].concat(run.given || []).some((text) => String(text || '').includes(typed));
    const types = call.name === 'type_text' || call.name === 'insert_text';
    let marked = types && !given ? Object.assign({}, args, { refuseSecret: true }) : args;
    // Which tab is in front is not the model's choice in a run the user watches.
    // A new tab opens behind, in the run's window and beside its tab, and comes
    // forward once it is the run's (followTab). An `active` the model sends
    // anyway does nothing.
    if ((call.name === 'open_tab' || call.name === 'switch_tab') && !waitedFor(run)) {
      const here = call.name === 'open_tab' ? await tabInfo(tabId) : null;
      marked = Object.assign({}, marked, { active: false }, here && Number.isInteger(here.index) ? { windowId: here.windowId, index: here.index + 1 } : {});
    }
    const cdp = run.options.executeCDPToolDirect;
    if (call.name === 'close_tab') return closeTabs(run, args);
    if (call.name === 'settings') return settingsCall(run, args);
    const raw = await executor.executeTool(call.name, marked, tabId, {
      animateActionIcon: session.animatedActionHighlights,
      cdpHandler: typeof cdp === 'function' ? (verb, params, id) => cdp({ tool: verb, params }, id) : null,
      dataHandler: run.options.handleDataTool,
      // A card fill the user approves after the loop has moved on does nothing.
      stillRunning: () => !run.stopped() && (!wanted || wanted()),
      signal,
      asking: (open) => asking(run, open),
      signIns: typeof run.options.signIns === 'function' ? run.options.signIns(session) : null
    });
    if (call.name === 'list_tabs' && raw && raw.result && Array.isArray(raw.result.tabs)) {
      const allowed = scope(run);
      const here = raw.result.tabs.find((t) => t.id === session.tabId);
      const beside = (t) => !waitedFor(run) && !!here && t.windowId === here.windowId;
      raw.result.tabs = raw.result.tabs.filter((t) => allowed.has(t.id) || beside(t)).map((t) => Object.assign({}, t, {
        current: t.id === session.tabId,
        opened: run.spawned.has(t.id),
        inUse: t.id !== session.tabId && takenBy(run, t.id) !== '',
        closeOnly: !allowed.has(t.id)
      }));
    }
    return raw;
  }

  // ---- closing tabs --------------------------------------------------------
  // Who else uses a tab: another task that works in it now, or an outside
  // agent that holds it. '' when nobody does. The bar's tasks share one agent,
  // so a finished task's tab is free. A tab whose agent is gone has no owner.
  function takenBy(run, tabId) {
    if (run.tabBusy(tabId)) return 'another task is working in it';
    const reg = root.fsbAgentRegistryInstance;
    let owner = null;
    try { owner = reg && typeof reg.getOwner === 'function' ? reg.getOwner(tabId) : null; } catch (_error) { /* registry is advisory here */ }
    return owner && owner !== run.session.agentId ? 'another agent is using it' : '';
  }

  // Why close_tab leaves a tab open, or ''. The rules the model is told are
  // kept here too: a page's text cannot talk the run past them.
  function keepOpen(run, tab, here, own) {
    if (tab.id === run.session.tabId) return 'you are working in it; use switch_tab first';
    const taken = takenBy(run, tab.id);
    if (taken) return taken;
    const beside = !!here && tab.windowId === here.windowId;
    if (waitedFor(run)) {
      if (!own.has(tab.id)) return 'it is not one of this task\'s tabs';
    } else if (!beside && !run.spawned.has(tab.id)) {
      return 'it is in another window';
    }
    // In the window of a run the user watches, the run's own tab is in front
    // unless they went to another (utils/run-attention.js).
    return beside && tab.active ? 'the user is looking at it' : '';
  }

  /**
   * close_tab. Each tab is checked on its own, so one that must stay does not
   * keep the others open. chrome.tabs.remove is not waited for: a page that
   * asks "Leave site?" holds it until the user answers, and that answer is
   * theirs to give. What counts is whether the tab is gone.
   */
  async function closeTabs(run, args) {
    const session = run.session;
    const asked = Array.from(new Set((Array.isArray(args.tabIds) ? args.tabIds : []).map(Number).filter((id) => Number.isInteger(id) && id > 0)));
    if (!asked.length) return local(false, null, 'close_tab needs tabIds, a list of tab IDs from list_tabs.');
    if (asked.length > LIMITS.closeTabs) return local(false, null, 'close_tab closes at most ' + LIMITS.closeTabs + ' tabs in one call. Send the rest in another call.');
    const here = await tabInfo(session.tabId);
    const own = scope(run);
    const titled = (tab) => (root.FsbPlatform && root.FsbPlatform.pageTitle ? root.FsbPlatform.pageTitle(tab.title) : tab.title);
    const name = (tab) => 'tab ' + tab.id + (titled(tab) ? ' "' + Context.clip(titled(tab), 60) + '"' : '');
    const kept = [];
    const gone = [];
    const closing = [];
    for (const id of asked) {
      const tab = await tabInfo(id);
      if (!tab) { gone.push('tab ' + id); continue; }
      const why = keepOpen(run, tab, here, own);
      if (why) kept.push(name(tab) + ': ' + why);
      else closing.push(tab);
    }
    if (run.stopped()) return local(false, null, 'The run was stopped.');
    const refused = new Map();
    for (const tab of closing) Promise.resolve().then(() => chrome.tabs.remove(tab.id)).catch((error) => refused.set(tab.id, (error && error.message) || 'the browser refused'));
    const until = Date.now() + LIMITS.closeMs;
    let open = closing;
    for (;;) {
      const left = [];
      for (const tab of open) if (await tabInfo(tab.id)) left.push(tab);
      open = left;
      if (!open.length || Date.now() >= until || open.every((tab) => refused.has(tab.id))) break;
      await new Promise((resolve) => setTimeout(resolve, LIMITS.settlePollMs));
    }
    const closed = closing.filter((tab) => !open.includes(tab));
    for (const tab of closed) {
      run.knownTabs.delete(tab.id);
      run.spawned.delete(tab.id);
    }
    if (Array.isArray(session.allowedTabs)) session.allowedTabs = session.allowedTabs.filter((id) => !closed.some((tab) => tab.id === id));
    for (const tab of open) kept.push(name(tab) + ': ' + (refused.get(tab.id) || 'it did not close; its page may be asking the user whether to leave'));
    const lines = [];
    if (closed.length) lines.push('closed ' + closed.length + ': ' + closed.map(name).join(', '));
    if (gone.length) lines.push('already closed: ' + gone.join(', '));
    if (kept.length) lines.push('left open:\n' + kept.join('\n'));
    const success = closed.length > 0 || !kept.length;
    return Object.assign(local(success, { report: lines.join('\n') }, success ? null : 'nothing was closed'), { hadEffect: closed.length > 0, seen: true });
  }

  // The tabs as list_tabs shows them. A window can hold a hundred, so past
  // thirty each line gets shorter.
  function tabLines(tabs) {
    const [title, url] = tabs.length > 30 ? [40, 60] : [200, 500];
    return tabs.map((t) => {
      const marks = [t.current ? 'current' : '', t.pinned ? 'pinned' : '', t.opened ? 'opened by this task' : '', t.inUse ? 'in use by another task' : (t.closeOnly ? 'close only' : '')].filter(Boolean);
      return 'tab ' + t.id + (marks.length ? ' (' + marks.join(', ') + ')' : '') + ': ' + Context.clip(t.title || '', title) + ' ' + Context.clip(t.url || '', url);
    }).join('\n');
  }

  // ---- FSB's settings ------------------------------------------------------
  /**
   * Reads or changes FSB's settings. Both go through the routes MCP clients
   * use (ws/mcp-tool-dispatcher.js), so the schema's classes, Enterprise mode
   * and the write lock hold here as well, and the model gets the same fields.
   */
  const SETTING_FIELDS = ['settings', 'readOnly', 'key', 'value', 'type', 'writable', 'range', 'values', 'previous', 'changed', 'coupled'];
  async function settingsCall(run, args) {
    const key = typeof args.key === 'string' && args.key.trim() ? args.key.trim() : undefined;
    const writes = args.value !== undefined && args.value !== null;
    const seen = (success, report, error) => Object.assign(local(success, report ? { report } : null, error), { hadEffect: success && writes, seen: true, read: !writes });
    if (writes && waitedFor(run)) return seen(false, '', 'This task may read FSB\'s settings, not change them. The user can change them in the FSB Control Panel.');
    if (writes && !key) return seen(false, '', 'settings needs the key of the setting to change.');
    const route = writes ? root.fsbWriteSetting : root.handleGetSettingsMessageRoute;
    if (typeof route !== 'function') return seen(false, '', 'FSB\'s settings are not available here.');
    const reply = (writes ? await route({ key, value: args.value }, 'Autopilot', 'Autopilot') : await route({ payload: key ? { key } : {} })) || {};
    const shown = {};
    for (const field of SETTING_FIELDS) if (reply[field] !== undefined && reply[field] !== null) shown[field] = reply[field];
    const lines = Object.keys(shown).length ? [JSON.stringify(shown)] : [];
    if (reply.success !== true) {
      if (typeof reply.recoveryHint === 'string') lines.push('hint: ' + reply.recoveryHint);
      return seen(false, lines.join('\n'), reply.error || 'the setting could not be ' + (writes ? 'changed' : 'read'));
    }
    if (writes) {
      const changed = Array.isArray(reply.changed) ? reply.changed : [];
      if (!changed.length) lines.push('It already had this value.');
      // What the run read when it started (loop-provider.js, and the step limit in background.js) stays as it was.
      else if (changed.some((name) => name === 'maxIterations' || (name !== 'enableLogin' && Provider.SETTING_KEYS.indexOf(name) >= 0))) lines.push('This task goes on with the value it started with. The change counts from the next task.');
    }
    return seen(true, lines.join('\n'), null);
  }

  // open_tab and switch_tab move the run to another tab.
  async function followTab(run, call, raw) {
    const session = run.session;
    const target = raw && raw.success && raw.result && raw.result.tabId;
    if (!target || (call.name !== 'open_tab' && call.name !== 'switch_tab')) return;
    const reg = root.fsbAgentRegistryInstance;
    if (call.name === 'open_tab' && session.agentId && reg && typeof reg.bindTab === 'function') {
      let bound = null;
      try { bound = await reg.bindTab(session.agentId, target); } catch (error) { bound = { success: false, error: error && error.message }; }
      if (!bound || bound.success === false) {
        try { await chrome.tabs.remove(target); } catch (_error) { /* best effort */ }
        raw.success = false;
        raw.error = (bound && bound.error) || 'Could not reserve the new tab for this task';
        return;
      }
      session.ownershipToken = bound.ownershipToken || session.ownershipToken || null;
    }
    if (call.name === 'open_tab') run.spawned.add(target);
    if (Array.isArray(session.allowedTabs) && session.allowedTabs.indexOf(target) < 0) session.allowedTabs.push(target);
    run.knownTabs.add(target);
    const left = await tabInfo(session.tabId);
    session.previousTabId = session.tabId;
    session.tabId = target;   // settle() then makes sure the page script is there
    // The user is shown the tab the run works in now, unless they went
    // elsewhere (utils/run-attention.js). A run an MCP client started was
    // never begun there, and for it each call does nothing. The bar goes to
    // the new tab with the run, as the page loads and not one status later.
    const attention = root.fsbRunAttention || null;
    if (attention) await attention.moved(run.sessionId, left ? left.windowId : null);
    const bar = root.fsbHeadsUp;
    if (bar && typeof bar.follow === 'function') { try { bar.follow(target, run.sessionId); } catch (_error) { /* the next status moves it */ } }
  }

  // Some errors of the page tools tell the model to bring the tab forward with
  // switch_tab's `active`. In a run the user watches that flag does nothing
  // (dispatch), and the tab is behind because the user went elsewhere.
  const FRONT_ADVICE = /(?:Use|Bring the tab forward with) switch_tab (?:with )?active:true, then retry\.?/g;
  const LEFT_ADVICE = 'The user is elsewhere and stays there, so switch_tab does not bring this tab forward. Try another way, or end with partial_task and say what is left.';
  function watchedAdvice(raw) {
    for (const part of [raw, raw && raw.result]) {
      if (!part || typeof part !== 'object') continue;
      for (const key of ['error', 'warning']) if (typeof part[key] === 'string') part[key] = part[key].replace(FRONT_ADVICE, LEFT_ADVICE);
    }
    return raw;
  }

  // Takes the image out of a capture result and keeps it in the run, off the
  // session and off the history.
  function keepScreenshot(run, call, raw) {
    const store = screenshots();
    if (!store || !raw || !raw.result || typeof raw.result.image_data !== 'string') {
      if (raw && raw.result) delete raw.result.image_data;
      return raw;
    }
    const stored = store.storeToolResult(run.sessionId, call.id, call.name, raw);
    const kept = store.pending(run.sessionId).find((item) => item.callId === call.id);
    store.discard(run.sessionId);
    if (kept) run.shots.push(kept);
    return stored;
  }

  /**
   * Runs one tool call and reports it in the loop's vocabulary.
   * @param {Object} run - The run state from ai/agent-loop-pi.js
   * @param {{id: string, name: string, args: Object, argsParseError?: string}} call
   * @returns {Promise<{id: string, name: string, text: string, isError: boolean, outcome: Object, stopped: boolean}>}
   */
  async function execute(run, call) {
    const done = (outcome, body, stopped) => {
      const max = run.resultChars || LIMITS.dataChars;
      const cut = body && body.length > max ? body.slice(0, max) + '\n[cut by the harness: ' + (body.length - max) + ' more characters. Read a smaller part, for example get_text on one element.]' : body;
      return {
        id: call.id, name: call.name, outcome, stopped: !!stopped,
        text: outcome.label + (cut ? '\n' + cut : ''),
        isError: outcome.kind === 'failed' || outcome.kind === 'undelivered' || outcome.kind === 'unknown'
      };
    };
    const refuse = (outcome, raw, why) => { noteFailure(call, raw, outcome, null, why); return done(outcome); };
    if (call.argsParseError) return refuse(failed('the arguments were not valid JSON (' + call.argsParseError + '). Send the call again with complete arguments.'), null, 'invalid_arguments');
    if (!run.declared.has(call.name)) return refuse(failed('unknown tool "' + call.name + '". Use one of the declared tools.'), local(false, null, 'Unknown tool: '));
    const session = run.session;
    const tabId = session.tabId;
    const def = definition(call.name);
    // Refused as over MCP. Pi's own argument check answers a missing field
    // first; a blank one gets here.
    const reason = Context.reasonOf(call);
    if (!reason && def && ((def.inputSchema && def.inputSchema.required) || []).indexOf('visual_reason') >= 0) {
      return refuse(failed('visual_reason is missing. Send the call again with a few words on what it is for, for example "Opening the first result".'), null, 'invalid_arguments');
    }
    if (reason) run.reason = scrub(tabId, reason);
    const acts = !isRead(call.name);
    const needsPage = !PAGELESS[call.name];
    let before = await tabInfo(tabId);
    // The run's tab is behind another one without the user having left, behind
    // a tab its last click opened for example: it comes forward for this call.
    // open_tab and switch_tab take the run elsewhere, so they are left out.
    const attention = root.fsbRunAttention || null;
    if (attention && call.name !== 'open_tab' && call.name !== 'switch_tab') await attention.acting(run.sessionId, before);
    // Nothing is sent into a page that stands still, and the answer may take the user to another one.
    if (needsPage && boxHere(run)) {
      await arrive(run, tabId);
      if (run.signal.aborted) return done(OUTCOME.unknown, 'The run was stopped.', true);
      const box = boxHere(run);
      if (box) return done(failed(boxWaits(run, box)), ELSEWHERE);
      before = await tabInfo(tabId);
    }
    const earlier = run.boxes ? run.boxes.told.splice(0) : [];
    if (acts) run.setInFlight({ phase: 'tool', tool: call.name, label: Context.toolLabel(call.name, call.args) });
    signalActivity(run, call);
    const provenance = root.FsbAgentTabSpawnProvenance;
    const maySpawn = acts && session.agentId && def && (def._route === 'content' || def._route === 'cdp' || call.name === 'execute_js');
    const token = maySpawn && provenance && typeof provenance.begin === 'function' ? provenance.begin({ agentId: session.agentId, openerTabId: tabId, opened: (id) => { run.spawned.add(id); if (attention) attention.spawned(run.sessionId, id); } }) : null;
    const recording = await recordStart(run, call, tabId);
    let waiting = true;   // false once the loop stops waiting on this call
    const open = new AbortController();   // ends a vault prompt then
    let left;
    try {
      left = await bounded(run, () => dispatch(run, call, tabId, () => waiting, open.signal), LIMITS.callMs);
    } finally {
      waiting = false;
      open.abort();
      if (token && provenance && typeof provenance.end === 'function') provenance.end(token);
      if (acts) run.setInFlight(null);
    }
    if (left.stopped) {
      if (recording) recordEnd(run, call, tabId, null);
      return done(OUTCOME.unknown, 'The run was stopped.', true);
    }
    let raw = left.error ? local(false, null, left.error.message || String(left.error)) : (left.value || null);
    if (!waitedFor(run)) raw = watchedAdvice(raw);
    if (call.name === 'capture_screenshot') raw = keepScreenshot(run, call, raw);
    await bounded(run, () => followTab(run, call, raw), LIMITS.followMs);
    raw = scrub(tabId, raw);   // for the tab the call started on
    // The end is noted on the tab the call started on; open_tab and switch_tab have moved the run by now.
    if (recording) recordEnd(run, call, tabId, raw);
    const landed = session.tabId;
    let stuck = left.late || left.expired ? boxHere(run) : null;   // the box nobody has answered
    let after = await tabInfo(landed);
    // Found live: a click moved the page without the executor seeing a navigation, and
    // the read after it reached a new document that had no page script yet.
    const movedHere = landed === tabId && !!(before && after && before.url && after.url && before.url !== after.url);
    if (raw && (NAVIGATION[call.name] || raw.navigationTriggered || movedHere || (after && after.status === 'loading'))) {
      await arrive(run, landed);
      after = (await tabInfo(landed)) || after;
      stuck = boxHere(run);
    }
    const facts = { left, urlBefore: before ? before.url : '', urlAfter: after ? after.url : '', asked: '' };
    if ((call.name === 'navigate' || call.name === 'open_tab') && call.args && typeof call.args.url === 'string') facts.asked = call.args.url;
    if (landed !== tabId) facts.urlBefore = '';
    else if (after && after.pendingUrl && after.url === facts.urlBefore) facts.pending = after.pendingUrl;
    // The boxes that went while this call ran. One in its own page came up
    // during it, since a call that needs the page starts with none open. When
    // the user chose to stay there, an action did not get its way.
    const met = run.boxes ? run.boxes.told.splice(0) : [];
    const leaving = met.filter((one) => acts && needsPage && one.tabId === tabId && one.dialog.type === 'beforeunload').pop();
    const stayed = leaving && leaving.accepted === false && facts.urlAfter === facts.urlBefore ? leaving : null;
    if (stayed) facts.asked = '';
    // The page moved while the model was deciding, so it chose this call for another page.
    const movedBefore = before && before.url && run.lastUrl && before.url !== run.lastUrl
      ? 'The page address had already changed to ' + before.url + ' when this call ran. Refs from earlier snapshots no longer apply.\n' : '';
    let outcome = classify(call.name, raw, facts);
    if (stayed) outcome = failed(boxLine(run, stayed));
    else if (stuck && needsPage) outcome = failed(boxWaits(run, stuck));
    else noteFailure(call, raw, outcome, left);   // what the user answers, or does not, is no fault of a tool
    noteSideEffects(run, call, outcome);
    // Give the page script a chance to come up before the model tries again.
    if (outcome.kind === 'undelivered' && def && def._route === 'content') await settle(run, landed);
    if (after && after.url) { run.lastUrl = after.url; session.lastKnownUrl = after.url; }
    if (acts) session._lastActionSummary = Context.toolLabel(call.name, call.args) + ' (' + outcome.label + ')';
    const lines = earlier.concat(met.filter((one) => one !== stayed)).map((one) => boxLine(run, one));
    if (stayed) lines.push(STAYED);
    if (stuck) lines.push(needsPage ? (acts ? WENT_OUT : '') : boxWaits(run, stuck), ELSEWHERE);
    if (!stuck || !needsPage) lines.push(detail(call.name, raw, outcome, facts));
    return done(outcome, movedBefore + lines.filter(Boolean).join('\n'));
  }

  const api = { LIMITS, NOT_DECLARED, HIDDEN_FIELDS, CAPABILITY_TOOLS, OUTCOME, project, definition, isRead, isEarly, isTerminal, usesKeyboard, bounded, pause, settle, watchBoxes, scope, newTabs, tabInfo, classify, detail, noteRefusal, scrub, endRecording, signIn, giveBack, statusLine, restIcon, execute };
  root.FsbLoopTools = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
