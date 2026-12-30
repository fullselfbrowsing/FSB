#!/usr/bin/env node
/**
 * Writes the tool list of the phone's autopilot, app/src/main/assets/autopilot-tools.json, from FSB's own
 * definitions: the shared registry (extension/ai/tool-definitions.js) and the server's phone tools
 * (mcp/src/phone/parity-tools.ts). Names, field types, allowed values, required fields and the message each call
 * becomes come from there. The words are the phone's own, below: the shared ones speak of web pages, CSS selectors
 * and tabs with other agents in them.
 *
 *   node scripts/generate-autopilot-tools.mjs           writes the file
 *   node scripts/generate-autopilot-tools.mjs --check   fails when the file is not what this script writes
 *
 * It also fails when the phone offers a tool, or a tool has a field, that this script says nothing about. Someone
 * then decides whether the autopilot gets it.
 *
 * Needs Node 22.18 or later, which reads the server's TypeScript as it is. Nothing is installed: the two packages
 * those files import are stood in for, since only plain data is read from them.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const target = join(here, '..', 'app', 'src', 'main', 'assets', 'autopilot-tools.json');
const registryPath = join(root, 'extension', 'ai', 'tool-definitions.js');

// ---- what the phone's model reads -----------------------------------------
const REF = "The element's ref from the latest get_page_snapshot, such as e12.";
const X = 'X in screen pixels.';
const Y = 'Y in screen pixels.';
const DRAG = {
  startX: 'Start X in screen pixels.', startY: 'Start Y in screen pixels.',
  endX: 'End X in screen pixels.', endY: 'End Y in screen pixels.',
};
const MODIFIERS = ['shift', 'ctrl', 'alt'];   // a phone has none of these keys, and refuses them
const APP = 'app://<package>, such as app://com.android.settings, or an https link.';

/**
 * One entry for each tool the autopilot has: its description, a description for each field it keeps, and the
 * fields it leaves out (`drop`), most of them because the phone does not read them. The closing tools speak of a
 * spoken task, whose summary is read on a small pill.
 */
const WORDS = {
  open_tab: {
    description: 'Open an app, or a web page in the browser. An app opens where the user left it. When you do not know the package, find it with list_tabs.',
    fields: { url: APP }, drop: ['active', 'wait_until'],
  },
  navigate: {
    description: 'Open an app or a web page, as open_tab does, but a web page takes the place of the last one you opened.',
    fields: { url: APP }, drop: ['wait_until'],
  },
  switch_tab: {
    description: 'Bring an app window that is already open to the front, by its id from list_tabs.',
    fields: { tabId: 'The window id from list_tabs.' }, drop: ['active'],
  },
  close_tab: { description: 'Leave the app in front and go to the home screen. The app is not closed.', fields: {}, drop: ['allow_active'] },
  list_tabs: { description: 'List the open app windows with their ids, the apps opened lately, and every app on the phone with its package. Use it to find the package of an app the user names.', fields: {} },
  go_back: { description: 'Press Back: closes the keyboard, a dialog or a menu, or goes to the screen before.', fields: {} },
  press_key: {
    description: 'Press one key of the phone: back, home, recents, enter, dpad_up, dpad_down, dpad_left or dpad_right.',
    fields: { key: 'The key, such as "home".' }, drop: MODIFIERS,
  },
  get_page_snapshot: {
    description: 'List what is on the screen now: each control and text with its ref, its state, and its value. Do this before you act on a screen, and again after it changes or scrolls: refs come from the latest one.',
    fields: {}, drop: ['format', 'find', 'within', 'diff', 'max_items', 'links', 'scope'],   // the outline of a web page
  },
  read_page: {
    description: 'The same text as get_page_snapshot returns. One of the two is enough.',
    fields: {}, drop: ['full', 'scope'],
  },
  get_text: { description: 'Read the text of one element.', fields: { selector: REF } },
  get_attribute: {
    description: 'Read one attribute of an element: text, value, contentDescription, hint, resourceId, className, checked, disabled, enabled, selected, clickable, or on a web page a link\'s href or an image\'s src. An address reads as empty where the element has none or the phone holds it back.',
    fields: { selector: REF, attribute: 'The attribute, such as "checked" or "href".' },
  },
  capture_screenshot: {
    description: 'Take a picture of the screen, for what the text does not say, such as a map, a photo or a chart. Read the screen as text first: a picture is slower and costs more.',
    fields: {
      mode: 'viewport for the whole screen (default), region, or element.',
      x: 'Left edge of the region, in screen pixels.', y: 'Top edge of the region, in screen pixels.',
      width: 'Width of the region.', height: 'Height of the region.',
      selector: 'The ref of the element, for mode element.',
    },
    drop: ['coordinate_space', 'device_mode', 'viewport_width', 'viewport_height', 'device_scale_factor', 'orientation', 'wait_ms', 'include_fsb_overlays'],
    without: { mode: ['full_page'] },
  },
  click: {
    description: 'Tap an element, by its ref or by the text it shows. A tap that sends, buys or deletes something asks the user on the phone first.',
    fields: { selector: REF, text: 'The text the element shows, in place of selector. A whole name wins over part of one. When several elements show it, nothing is tapped and their refs come back.' },
  },
  double_click: { description: 'Tap an element twice.', fields: { selector: REF } },
  right_click: { description: 'Long-press an element, which opens its menu or selects it.', fields: { selector: REF } },
  click_at: { description: 'Tap a point on the screen, for what has no ref, such as a place on a map. Use click for everything else.', fields: { x: X, y: Y }, drop: MODIFIERS },
  double_click_at: { description: 'Tap a point on the screen twice.', fields: { x: X, y: Y }, drop: MODIFIERS },
  click_and_hold: { description: 'Press a point on the screen and hold it.', fields: { x: X, y: Y, holdMs: 'How long to hold, in milliseconds. Default 5000.' } },
  type_text: {
    description: 'Type into a text field. What it held before is replaced: to add to it, send the old text and the new.',
    fields: { selector: REF, text: 'All the text the field should hold.' }, drop: ['clear_first'],
  },
  insert_text: {
    description: 'Type into the text field that has the focus, for one that has no ref. What it held before is replaced.',
    fields: { text: 'All the text the field should hold.' }, drop: ['selector', 'position'],
  },
  clear_input: { description: 'Empty a text field.', fields: { selector: REF } },
  press_enter: { description: 'Press the Enter or Search key of the keyboard, to send what was typed.', fields: { selector: REF } },
  check_box: { description: 'Turn a checkbox, a switch or a radio button over. Read its state in the snapshot first: a second call turns it back.', fields: { selector: REF } },
  select_option: {
    description: 'Choose an option of a drop-down field: the phone opens its list and taps the option.',
    fields: { selector: REF, value: 'The text of the option.' },
  },
  focus: { description: 'Give a text field the focus.', fields: { selector: REF } },
  select_text_range: {
    description: 'Select part of the text of a field.',
    fields: { selector: REF, startOffset: 'Where the selection starts, counted in characters from 0.', endOffset: 'Where it ends; this character is not selected.' },
  },
  scroll: { description: 'Scroll the screen up or down by one screen, or by an amount.', fields: { direction: 'up or down.', amount: 'How far, in screen pixels. Default: one screen.' } },
  scroll_to_top: { description: 'Scroll to the start of the screen.', fields: {} },
  scroll_to_bottom: { description: 'Scroll to the end of the screen. A long list may need it more than once: the answer says whether the end was reached.', fields: {} },
  scroll_to_element: { description: 'Scroll until an element is in view.', fields: { selector: REF } },
  scroll_at: {
    description: 'Scroll the part of the screen that holds a point, such as one list beside another.',
    fields: { x: X, y: Y, deltaY: 'How far down, in screen pixels. Below 0 scrolls up.', deltaX: 'How far right, in screen pixels.' },
  },
  drag: {
    description: 'Drag from one point to another, for a slider or a map. Keep both points off the edges of the screen.',
    fields: DRAG, drop: ['steps', 'stepDelayMs', ...MODIFIERS],
  },
  drag_drop: {
    description: 'Drag one element onto another, such as an item of a list to a new place.',
    fields: { sourceSelector: 'The ref of the element to drag.', targetSelector: 'The ref of the element to drop it on.' }, drop: ['steps', 'holdMs', 'stepDelayMs'],
  },
  search_capabilities: {
    description: 'Find a direct way to something on this phone: a settings page, a place on the map, a shortcut of the open app, or a reply to a message in the notifications. Try it before you go through screens for one of those.',
    fields: { query: 'What you want to do, in plain words, such as "open the Wi-Fi settings".', service: 'Only for this app, by its package.', topN: 'The most results, up to five.' }, drop: ['origin'],
  },
  invoke_capability: {
    description: 'Do what a search_capabilities result offers, by its slug. The user may be asked on the phone first.',
    fields: { slug: 'The slug from search_capabilities.', params: 'What the result says it takes.' },
  },
  list_credentials: { description: 'List the logins saved in FSB for the app in front: ids, titles and usernames, never a password.', fields: {} },
  fill_credential: {
    description: 'Fill a saved login into the app in front. You never see the password. Then tap the sign-in button and read the screen.',
    fields: { credential_id: 'The id from list_credentials.', ref: 'The ref of the password field.', username_ref: 'The ref of the username or email field.' },
  },
  list_payment_methods: { description: 'List the cards saved in FSB for the app in front: ids, titles and last four digits, never a number.', fields: {} },
  use_payment_method: {
    description: "Fill a saved card into the app in front, after the user approves it on the phone. Only when the task is to pay.",
    fields: { payment_method_id: 'The id from list_payment_methods.', ref: 'The ref of the card number field.', fields: 'Other fields of the card to fill, as a map from field to its ref: expiry, cvv, holder, billing_name, billing_line1, billing_line2, billing_city, billing_state, billing_postal_code, billing_country.' },
  },
  settings: {
    description: "Read FSB's own settings on this phone, not those of Android. This task cannot change them.",
    fields: { key: 'The setting to read. Leave it out to read them all.' },
  },
  complete_task: {
    description: 'End the task: all of it is done, and you saw that it is. The user sees the summary and nothing else, so it holds the answer to what they asked, or "Done". Not when an app refused any part of the task: end with partial_task or fail_task then. Never include a password, a code or a card number.',
    fields: { summary: 'What the user asked to know, in one or two short sentences, or one short line for each thing they asked for. "Done" when they only asked you to do something.' },
  },
  partial_task: {
    description: 'End the task with part of it done, because something you cannot get past stops the rest, such as a sign-in or an approval that is for the user. Never include a password, a code or a card number.',
    fields: {
      summary: 'What is done, in one short sentence.',
      blocker: 'What stopped you, in one short sentence, such as "The app asks you to sign in".',
      next_step: 'What the user should do now, in one short sentence.',
      reason: 'The kind of blocker.',
    },
  },
  fail_task: {
    description: 'End the task: nothing useful could be done.',
    fields: { reason: 'Why it cannot be done, in one short sentence, such as "This phone has no app for that".' },
  },
};

// What a terminal has on a phone and the autopilot does not (14-CONTEXT.md, D-11).
const NOT_OFFERED = {
  get_dom_snapshot: 'get_page_snapshot is the same list, shorter',
  start_visual_session: 'the pill shows on its own',
  end_visual_session: 'the pill leaves on its own',
  drag_variable_speed: 'drag does it',
  trigger: 'a watch is for an agent that comes back later',
  stop_trigger: 'as trigger',
  get_trigger_status: 'as trigger',
  list_triggers: 'as trigger',
  get_site_guide: 'the phone has none',
  search_memory: 'the sessions of other agents are not its business',
  get_memory_stats: 'as search_memory',
  list_sessions: 'as search_memory',
  get_session_detail: 'as search_memory',
  get_logs: 'as search_memory',
};

const HIDDEN_FIELDS = ['client', 'is_final', 'session_token', 'tab_id'];   // for MCP callers; the loop sets what the phone reads
const REASON = 'visual_reason';
const REASON_WORDS = 'What this is for, in a few words the user sees while it runs, such as "Opening the clock".';

// The messages of the tools that are not an action, as mcp/src/tools/read-only.ts and settings.ts send them.
const TYPES = {
  read_page: 'mcp:read-page', get_page_snapshot: 'mcp:get-page-snapshot', list_tabs: 'mcp:get-tabs',
  capture_screenshot: 'mcp:capture-screenshot', settings: 'mcp:get-settings',
  complete_task: 'mcp:task-status', partial_task: 'mcp:task-status', fail_task: 'mcp:task-status',
};

// ---- FSB's own definitions ------------------------------------------------
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'zod' || specifier.startsWith('@modelcontextprotocol/') || specifier === 'ws') return { url: 'stub:' + specifier, shortCircuit: true };
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL?.endsWith('.ts')) return next(specifier.slice(0, -3) + '.ts', context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('stub:')) return { format: 'module', shortCircuit: true, source: 'const stand = new Proxy(function () {}, { get: () => stand, apply: () => stand, construct: () => stand }); export const z = stand; export const McpServer = stand; export default stand;' };
    // The server reads a copy of the registry that its build makes. Here it is the registry itself.
    if (url.endsWith('/tools/schema-bridge.ts')) {
      const source = readFileSync(fileURLToPath(url), 'utf8').replace("'../../ai/tool-definitions.cjs'", JSON.stringify(registryPath));
      return { format: 'module-typescript', shortCircuit: true, source };
    }
    return next(url, context);
  },
});
const { TOOL_REGISTRY } = createRequire(import.meta.url)(registryPath);
const server = (file) => import(pathToFileURL(join(root, 'mcp', 'src', file)).href);
const { PARAM_TRANSFORMS } = await server('tools/schema-bridge.ts');
const { PHONE_TOOLS } = await server('phone/parity-tools.ts');
const { PHONE_ALLOWLIST, isPhoneAdvertised } = await server('phone/tool-surface.ts');

const problems = [];
const shared = new Map(TOOL_REGISTRY.map((tool) => [tool.name, tool]));
const phone = new Map(PHONE_TOOLS.map((tool) => [tool.name, tool]));
const settings = { name: 'settings', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: [] }, _readOnly: true };

for (const name of PHONE_ALLOWLIST) {
  if (isPhoneAdvertised(name) && !WORDS[name] && !NOT_OFFERED[name]) problems.push(`the phone offers ${name}: give it words in WORDS, or a reason in NOT_OFFERED`);
}
for (const name of Object.keys(NOT_OFFERED)) if (!isPhoneAdvertised(name)) problems.push(`the phone does not offer ${name} any more: take it out of NOT_OFFERED`);

/** Where a field's value goes in the message, found by sending marks through the server's own transform. */
function renames(name, fields) {
  const transform = PARAM_TRANSFORMS[name];
  if (!transform) return {};
  const sent = transform(Object.fromEntries(fields.map((field) => [field, 'mark:' + field])));
  const moved = {};
  for (const field of fields) {
    const to = Object.keys(sent).find((key) => sent[key] === 'mark:' + field);
    if (!to) problems.push(`${name}.${field} is lost on its way to the phone`);
    else if (to !== field) moved[field] = to;
  }
  return moved;
}

const tools = Object.entries(WORDS).map(([name, words]) => {
  const own = phone.get(name) || shared.get(name) || (name === 'settings' ? settings : null);
  if (!own || !isPhoneAdvertised(name)) { problems.push(`${name} is not a tool the phone offers`); return null; }
  const given = own.inputSchema.properties;
  const required = own.inputSchema.required || [];
  const properties = {};
  for (const [field, shape] of Object.entries(given)) {
    if (HIDDEN_FIELDS.includes(field) || (words.drop || []).includes(field)) {
      if (required.includes(field) && field !== 'client') problems.push(`${name} cannot do without ${field}`);
      continue;
    }
    if (field === REASON) { properties[field] = { type: 'string', description: REASON_WORDS }; continue; }
    if (words.fields[field] === undefined) { problems.push(`${name}.${field} is new: describe it, or drop it`); continue; }
    properties[field] = { type: shape.type, description: words.fields[field] };
    const left = shape.enum && shape.enum.filter((value) => !((words.without || {})[field] || []).includes(value));
    if (left) properties[field].enum = left;
  }
  for (const field of Object.keys(words.fields)) if (!given[field]) problems.push(`${name} has no field ${field} any more`);
  for (const field of words.drop || []) if (!given[field]) problems.push(`${name} has no field ${field} any more, so it need not be dropped`);
  const fields = Object.keys(properties).filter((field) => field !== REASON);
  const type = phone.has(name) ? phone.get(name).type : (TYPES[name] || 'mcp:execute-action');
  const moved = renames(name, fields);
  return {
    name,
    description: words.description,
    parameters: { type: 'object', properties, required: required.filter((field) => field in properties) },
    type,
    ...(type === 'mcp:execute-action' ? { verb: { get_text: 'getText', get_attribute: 'getAttribute' }[name] || own._contentVerb || own._cdpVerb || name } : {}),
    ...(Object.keys(moved).length ? { sent_as: moved } : {}),
    ...(own._readOnly === true || own.readOnly === true ? { read_only: true } : {}),
    ...(own.timeoutMs ? { timeout_ms: own.timeoutMs } : {}),
  };
});

if (problems.length) {
  console.error(problems.map((line) => 'autopilot tools: ' + line).join('\n'));
  process.exit(1);
}
// One tool to a line, so that a change shows as the tool it is in.
const text = '[\n' + tools.map((tool) => JSON.stringify(tool)).join(',\n') + '\n]\n';
if (process.argv.includes('--check')) {
  let written = '';
  try { written = readFileSync(target, 'utf8'); } catch { /* said below */ }
  if (written !== text) {
    console.error('autopilot tools: app/src/main/assets/autopilot-tools.json is not what FSB\'s registry gives. Run node scripts/generate-autopilot-tools.mjs and commit it.');
    process.exit(1);
  }
  console.log(`autopilot tools: ${tools.length} tools, in step with the registry`);
} else {
  writeFileSync(target, text);
  console.log(`autopilot tools: wrote ${tools.length} tools`);
}
