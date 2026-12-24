import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mapFSBError } from '../src/errors.js';
import {
  adaptForPhone,
  phoneClientLabel,
  phoneFrameRefusal,
  phoneHook,
  phoneWirePayload,
  stampPhoneClient,
  type PhoneAdapted,
} from '../src/phone/adapt.js';
import { CARD_FIELD_KEYS, PHONE_TOOLS, validCardFields, type PhoneTool } from '../src/phone/parity-tools.js';
import { buildGetDomPayload } from '../src/phone/ref-selector.js';
import {
  HIDDEN_PHONE_TOOLS,
  UNOFFERED_PHONE_TOOLS,
  PHONE_ALLOWLIST,
  isPhoneAdvertised,
} from '../src/phone/tool-surface.js';
import { TOOL_REGISTRY } from '../src/tools/schema-bridge.js';
import { phoneCardFields } from '../src/tools/vault.js';
import type { MCPMessageType } from '../src/types.js';

// The adapter between upstream's tool handlers and a phone, as pure functions.
// Each frame below is the message type and payload the upstream handler for
// that tool builds, before the session's identity is added to it.

type Payload = Record<string, unknown>;

const NOT_ON_PHONE = 'TOOL_NOT_ON_PHONE';
const ENTRY_ID = '4881612a-a2f0-4c82-8cdf-3b0c2ff7e232';
const TRIGGER_ID = '0d5c2a0e-6f6b-4f0a-9a57-3a1d0e9b7c11';
const CHROME = 'chrome-4187c196';
const SAFARI = 'safari-b25e9d04';
const PHONE = 'android-abcdefgh';
const VISUAL = { visualReason: 'show the step', client: 'Claude', isFinal: false };

function sent<T extends string>(result: PhoneAdapted<T> | null): Extract<PhoneAdapted<T>, { send: true }> {
  assert.ok(result, 'the hook returned a result');
  assert.equal(result.send, true, JSON.stringify(result));
  return result as Extract<PhoneAdapted<T>, { send: true }>;
}

function refused<T extends string>(result: PhoneAdapted<T> | null): Payload {
  assert.ok(result, 'the hook returned a result');
  assert.equal(result.send, false, JSON.stringify(result));
  const { refusal } = result as Extract<PhoneAdapted<T>, { send: false }>;
  assert.equal(refusal.success, false);
  return refusal;
}

function action(tool: string, params: Payload = {}, extra: Payload = {}): { type: string; payload: Payload } {
  return { type: 'mcp:execute-action', payload: { tool, params, visualSession: VISUAL, ...extra } };
}

/** The verb tools/manual.ts sends for a registry tool. */
function registryVerb(name: string): string {
  const tool = TOOL_REGISTRY.find((entry) => entry.name === name);
  assert.ok(tool, `${name} is in the registry`);
  return tool._contentVerb || tool._cdpVerb || tool.name;
}

/** Words shaped like a tool name, such as read_page. A one-word name such as click is not matched. */
function toolWords(text: string): string[] {
  return text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [];
}

// The frame each of the ten browser-only tools sends, verb written out as upstream writes it.
const HIDDEN_FRAMES: Record<(typeof HIDDEN_PHONE_TOOLS)[number], { type: string; payload: Payload }> = {
  hover: action('hover', { selector: 'e3' }),
  execute_js: action('execute_js', { code: 'document.title' }),
  upload_file: action('upload_file', { selector: 'e3', file_path: '/tmp/a.png' }, { managedScreenshotAttested: true }),
  drop_file: action('dropfile', { selector: 'e3', fileName: 'a.txt', fileContent: 'a' }),
  set_attribute: action('setAttribute', { selector: 'e3', attribute: 'value', value: 'x' }),
  fill_sheet: action('fillsheet', { startCell: 'A1', data: 'a,b', sheetName: undefined }),
  // tools/read-only.ts writes this one itself and sends no visual session.
  read_sheet: { type: 'mcp:execute-action', payload: { tool: 'readsheet', params: { range: 'A1:B2' } } },
  search: action('siteSearch', { query: 'weather' }),
  go_forward: action('go_forward', {}),
  refresh: action('refresh', {}),
};

describe('the phone adapter: refusals', () => {
  test('each of the ten hidden tools is refused with TOOL_NOT_ON_PHONE, its name, and a hint that names another tool', () => {
    assert.equal(HIDDEN_PHONE_TOOLS.length, 10);
    assert.deepEqual(Object.keys(HIDDEN_FRAMES).sort(), [...HIDDEN_PHONE_TOOLS].sort());
    const hints = new Set<string>();
    for (const name of HIDDEN_PHONE_TOOLS) {
      const frame = HIDDEN_FRAMES[name];
      // The frame above names the verb upstream's registry has for this tool.
      assert.equal(frame.payload.tool, registryVerb(name), name);

      const refusal = refused(adaptForPhone({ ...frame, timeout: 30_000 }));
      assert.deepEqual(Object.keys(refusal).sort(), ['code', 'errorCode', 'hint', 'success', 'tool'], name);
      assert.equal(refusal.errorCode, NOT_ON_PHONE, name);
      assert.equal(refusal.code, NOT_ON_PHONE, name);
      assert.equal(refusal.tool, name);

      const hint = refusal.hint;
      assert.equal(typeof hint, 'string', name);
      const words = toolWords(hint as string).filter((word) => word !== name);
      assert.ok(words.length > 0, `${name}: the hint names a tool to use instead`);
      // Every tool a hint names is one the phone offers, so no hint sends the
      // caller on to another refusal.
      for (const word of words) assert.equal(isPhoneAdvertised(word), true, `${name}: ${word}`);
      hints.add(hint as string);
    }
    assert.equal(hints.size, 10, 'each hidden tool has its own hint');
  });

  test('the hints the plan names say what it names', () => {
    const hintOf = (name: (typeof HIDDEN_PHONE_TOOLS)[number]): string =>
      String(refused(adaptForPhone(HIDDEN_FRAMES[name])).hint);
    assert.match(hintOf('go_forward'), /go_back/);
    assert.match(hintOf('go_forward'), /open_tab/);
    assert.match(hintOf('refresh'), /read_page/);
    assert.match(hintOf('hover'), /click_and_hold/);
    for (const tool of ['read_page', 'get_dom_snapshot', 'search_capabilities']) {
      assert.match(hintOf('execute_js'), new RegExp(tool));
    }
  });

  test('the task tools are refused with the same code under their own names', () => {
    const cases: Array<[string, Payload, string]> = [
      ['mcp:start-automation', { task: 'book a table' }, 'run_task'],
      ['mcp:stop-automation', {}, 'stop_task'],
      ['mcp:get-status', {}, 'get_task_status'],
      ['mcp:get-task-snapshot', { agentId: 'agent-1' }, 'get_task_status'],
    ];
    const hints = new Set<string>();
    for (const [type, payload, tool] of cases) {
      const refusal = refused(adaptForPhone({ type, payload, timeout: 10_000 }));
      assert.equal(refusal.errorCode, NOT_ON_PHONE, type);
      assert.equal(refusal.code, NOT_ON_PHONE, type);
      assert.equal(refusal.tool, tool, type);
      assert.match(String(refusal.hint), /list_browsers/, type);
      hints.add(String(refusal.hint));
    }
    assert.equal(hints.size, 1, 'one general hint');
    for (const name of HIDDEN_PHONE_TOOLS) {
      assert.equal(hints.has(String(refused(adaptForPhone(HIDDEN_FRAMES[name])).hint)), false, name);
    }
  });

  test('the settings tool goes to a phone as upstream sends it', () => {
    // Quick task 261221-5vr: the phone answers it for the FSB app on the phone, in the extension's shapes.
    const frames: Array<[string, Payload]> = [
      ['mcp:get-settings', {}],
      ['mcp:get-settings', { key: 'theme' }],
      ['mcp:set-setting', { key: 'theme', value: 'Dark' }],
      // What tools/settings.ts sends for a key that is unknown or read-only: the key alone.
      ['mcp:set-setting', { key: 'wakeForAgent' }],
    ];
    for (const [type, payload] of frames) {
      const adapted = sent(adaptForPhone({ type, payload, timeout: 10_000 }));
      assert.equal(adapted.type, type);
      assert.deepEqual(adapted.payload, payload);
      assert.equal(adapted.timeout, 10_000);
      assert.equal(phoneFrameRefusal(type, payload), null);
      const framed = { ...payload, agentId: 'agent-1' };
      assert.deepEqual(phoneWirePayload(type, framed), framed, 'the bridge narrows nothing in it');
    }
    assert.equal(isPhoneAdvertised('settings'), true);
  });

  test('the two replay tools are refused under their own names, with a hint that names the session tools', () => {
    // The frames tools/observability.ts sends for them.
    const cases: Array<[string, string]> = [
      ['mcp:get-session-replay', 'get_session_replay'],
      ['mcp:replay-session', 'replay_session'],
    ];
    const general = String(refused(adaptForPhone({ type: 'mcp:start-automation', payload: {} })).hint);
    const hints = new Set<string>();
    for (const [type, tool] of cases) {
      assert.equal(isPhoneAdvertised(tool), false, tool);
      const payload = { sessionId: 'session-1' };
      const refusal = refused(adaptForPhone({ type, payload, timeout: 20_000 }));
      assert.deepEqual(Object.keys(refusal).sort(), ['code', 'errorCode', 'hint', 'success', 'tool'], type);
      assert.equal(refusal.errorCode, NOT_ON_PHONE, type);
      assert.equal(refusal.code, NOT_ON_PHONE, type);
      assert.equal(refusal.tool, tool, type);
      // The bridge's own check, for a frame that did not come through the routed senders, answers the same.
      assert.deepEqual(phoneFrameRefusal(type, payload), refusal, type);

      const hint = String(refusal.hint);
      assert.match(hint, /Sessions tab/, type);
      assert.notEqual(hint, general, type);
      // It names the three session tools, all of which a phone offers.
      const words = [...new Set(toolWords(hint))].sort();
      assert.deepEqual(words, ['get_logs', 'get_session_detail', 'list_sessions'], type);
      for (const word of words) assert.equal(isPhoneAdvertised(word), true, `${type}: ${word}`);
      hints.add(hint);
    }
    assert.equal(hints.size, 2, 'each replay tool has its own hint');

    const shown = mapFSBError(refused(adaptForPhone({ type: 'mcp:replay-session', payload: { sessionId: 'session-1' } })));
    assert.match(shown.content[0].text, /replay_session does not work on a phone/);
    assert.match(shown.content[0].text, /It was not sent\./);
  });

  test('the task report upstream 1.0.0 sends is not sent to a phone', () => {
    // task-accounting.ts sends it, after a client's notifications/fsb/task-completed,
    // to the browser the session is in. A phone builds no task report.
    const type = 'mcp:task-accounting';
    const payload = { taskId: 'agent-1:task-1', taskType: 'fsb_only', includedChildren: [] };
    const refusal = refused(adaptForPhone({ type, payload }));
    assert.equal(refusal.errorCode, NOT_ON_PHONE);
    assert.equal(refusal.tool, type);
    // The bridge's own check answers the same, so nothing is written to the phone.
    assert.deepEqual(phoneFrameRefusal(type, payload), refusal);
    // Through the hook the routed senders call: a phone is refused, a browser is left alone.
    assert.equal(refused(phoneHook(PHONE, { type, payload })).errorCode, NOT_ON_PHONE);
    assert.equal(phoneHook(CHROME, { type, payload }), null);
  });

  test('the release upstream sends when a session ends is not sent to a phone', () => {
    // AgentScope.releaseAll sends it to every browser the session registered in.
    // The hub answers agent:register for a phone, so the phone holds no agent to release.
    const type = 'agent:release';
    const payload = { agentId: 'agent-1', reason: 'mcp-session-closed' };
    assert.equal(phoneFrameRefusal(type, payload)?.errorCode, NOT_ON_PHONE);
    assert.equal(refused(phoneHook(PHONE, { type, payload })).errorCode, NOT_ON_PHONE);
    assert.equal(phoneHook(CHROME, { type, payload }), null);
  });

  test('a message type or an action nothing knows is refused, named by what it was', () => {
    const unknownType = refused(adaptForPhone({ type: 'mcp:made-up', payload: { anything: 1 } }));
    assert.equal(unknownType.errorCode, NOT_ON_PHONE);
    assert.equal(unknownType.tool, 'mcp:made-up');
    assert.match(String(unknownType.hint), /list_browsers/);

    // The extension's config read has no phone meaning either.
    assert.equal(refused(adaptForPhone({ type: 'mcp:get-config', payload: {} })).tool, 'mcp:get-config');

    const unknownVerb = refused(adaptForPhone(action('teleport', { selector: 'e1' })));
    assert.equal(unknownVerb.errorCode, NOT_ON_PHONE);
    assert.equal(unknownVerb.tool, 'teleport');

    // An action that names no verb at all, and a name from Object.prototype.
    assert.equal(refused(adaptForPhone({ type: 'mcp:execute-action', payload: { params: {} } })).tool, 'mcp:execute-action');
    assert.equal(refused(adaptForPhone({ type: 'constructor', payload: {} })).tool, 'constructor');
    assert.equal(refused(adaptForPhone(action('constructor'))).tool, 'constructor');
    assert.equal(refused(adaptForPhone(action('toString'))).errorCode, NOT_ON_PHONE);

    // A name is cut to a bounded length before it is handed back.
    const long = refused(adaptForPhone({ type: `mcp:${'x'.repeat(500)}`, payload: {} }));
    assert.equal(String(long.tool).length, 64);
  });

  test('an unoffered tool is refused even though the phone tool list does not serve it', () => {
    for (const name of UNOFFERED_PHONE_TOOLS) assert.equal(isPhoneAdvertised(name), false, name);
    const refusal = refused(adaptForPhone({ type: 'mcp:task-status', payload: { tool: 'get_task_status', params: {} } }));
    assert.equal(refusal.errorCode, NOT_ON_PHONE);
    assert.equal(refusal.tool, 'get_task_status');
  });

  test('back is not offered, and go_back is', () => {
    assert.equal((PHONE_ALLOWLIST as readonly string[]).includes('back'), false);
    assert.equal(isPhoneAdvertised('back'), false);
    assert.equal(isPhoneAdvertised('go_back'), true);
    const refusal = refused(adaptForPhone(action('back')));
    assert.equal(refusal.errorCode, NOT_ON_PHONE);
    const allowed = sent(adaptForPhone(action('go_back', {})));
    assert.equal(allowed.payload.tool, 'go_back');
  });

  test('a refusal reaches the caller as the tool, the reason, and the hint', () => {
    const refusal = refused(adaptForPhone(HIDDEN_FRAMES.refresh));
    const shown = mapFSBError(refusal);
    assert.equal(shown.isError, true);
    const text = shown.content[0].text;
    assert.match(text, /^Detected: Browser choice$/m);
    assert.match(text, /refresh does not work on a phone/);
    assert.match(text, /It was not sent\./);
    assert.ok(text.includes(String(refusal.hint)));

    // The same code with no hint still says where to look.
    const bare = mapFSBError({ success: false, errorCode: NOT_ON_PHONE, tool: 'hover' }).content[0].text;
    assert.match(bare, /hover does not work on a phone/);
    assert.match(bare, /list_browsers/);
    // And it is read from `code` as well as from `errorCode`.
    assert.match(mapFSBError({ success: false, code: NOT_ON_PHONE }).content[0].text, /does not work on a phone/);
  });
});

describe('the phone adapter: tools the phone serves under upstream\'s names', () => {
  test('fill_credential: upstream\'s credentialId becomes credential_id, ref passes, the browser-only keys go', () => {
    const adapted = sent(adaptForPhone({
      type: 'mcp:fill-credential',
      // tools/vault.ts: { domain, vaultProtocol, ...phoneOnly }, then credentialId and tab_id.
      payload: { domain: 'example.com', vaultProtocol: 2, ref: 'e4', credentialId: ENTRY_ID, tab_id: 12 },
      timeout: 260_000,
    }));
    assert.equal(adapted.type, 'mcp:fill-credential');
    assert.deepEqual(adapted.payload, { credential_id: ENTRY_ID, ref: 'e4' });
    assert.deepEqual(Object.keys(adapted.payload).sort(), ['credential_id', 'ref']);
    assert.equal(adapted.timeout, 42_000);

    const withUser = sent(adaptForPhone({
      type: 'mcp:fill-credential',
      payload: { domain: undefined, vaultProtocol: 2, ref: 'e4', username_ref: 'e3', credentialId: ENTRY_ID },
      timeout: 260_000,
    }));
    assert.deepEqual(withUser.payload, { credential_id: ENTRY_ID, ref: 'e4', username_ref: 'e3' });
  });

  test('fill_credential without ref, or with arguments that do not fit, is refused as invalid_arguments', () => {
    const base = { domain: undefined, vaultProtocol: 2, credentialId: ENTRY_ID };
    const cases: Array<[string, Payload]> = [
      ['no ref', { ...base, tab_id: 12 }],
      ['no login id', { domain: undefined, vaultProtocol: 2, ref: 'e4' }],
      ['an id that is not a vault id', { ...base, credentialId: 'first-login', ref: 'e4' }],
      ['a ref that is not a node ref', { ...base, ref: '#password' }],
      ['a username ref that is not a node ref', { ...base, ref: 'e4', username_ref: 'user' }],
    ];
    for (const [label, payload] of cases) {
      const refusal = refused(adaptForPhone({ type: 'mcp:fill-credential', payload, timeout: 260_000 }));
      assert.equal(refusal.errorCode, 'invalid_arguments', label);
      assert.equal(refusal.tool, 'fill_credential', label);
      assert.match(String(refusal.error), /credential_id, ref/, label);
    }
  });

  test('use_payment_method: paymentMethodId becomes payment_method_id and ref passes', () => {
    const adapted = sent(adaptForPhone({
      type: 'mcp:use-payment-method',
      payload: { vaultProtocol: 2, ref: 'e9', paymentMethodId: ENTRY_ID, tab_id: 3 },
      timeout: 260_000,
    }));
    assert.deepEqual(adapted.payload, { payment_method_id: ENTRY_ID, ref: 'e9' });
    assert.equal(adapted.timeout, 42_000);

    // Upstream lets the user choose the card on the page. A phone needs the id and the field.
    const noCard = refused(adaptForPhone({ type: 'mcp:use-payment-method', payload: { vaultProtocol: 2, ref: 'e9' } }));
    assert.equal(noCard.errorCode, 'invalid_arguments');
    assert.equal(noCard.tool, 'use_payment_method');
    const noRef = refused(adaptForPhone({ type: 'mcp:use-payment-method', payload: { vaultProtocol: 2, paymentMethodId: ENTRY_ID } }));
    assert.equal(noRef.errorCode, 'invalid_arguments');
  });

  test('use_payment_method: a card\'s fields map reaches the phone unchanged, beside payment_method_id', () => {
    const fields = { cvv: 'e11', expiry: 'e10' };
    const adapted = sent(adaptForPhone({
      type: 'mcp:use-payment-method',
      payload: { vaultProtocol: 2, ref: 'e9', paymentMethodId: ENTRY_ID, fields },
      timeout: 260_000,
    }));
    assert.deepEqual(adapted.payload, { payment_method_id: ENTRY_ID, ref: 'e9', fields: { cvv: 'e11', expiry: 'e10' } });
    assert.deepEqual(Object.keys(adapted.payload).sort(), ['fields', 'payment_method_id', 'ref']);
    // The bridge narrows the frame to the declared keys, and fields is one of them.
    const framed = { ...adapted.payload, agentId: 'agent-1', connectionId: 'c-1' };
    assert.deepEqual(phoneWirePayload(adapted.type, framed), adapted.payload);
    // Every one of the ten keys, each on its own ref.
    const all = Object.fromEntries(CARD_FIELD_KEYS.map((key, index) => [key, `e${20 + index}`]));
    assert.deepEqual(sent(adaptForPhone({
      type: 'mcp:use-payment-method',
      payload: { vaultProtocol: 2, ref: 'e9', paymentMethodId: ENTRY_ID, fields: all },
    })).payload.fields, all);
  });

  test('use_payment_method: a fields map that does not fit is refused as invalid_arguments', () => {
    const tooMany = Object.fromEntries([...CARD_FIELD_KEYS, 'cvc'].map((key, index) => [key, `e${20 + index}`]));
    const cases: Array<[string, unknown]> = [
      ['an unknown key', { cvv: 'e11', pin: 'e12' }],
      ['a value that is not a node ref', { cvv: '#cvv' }],
      ['a value that is not a string', { cvv: 11 }],
      ['two keys on one ref', { cvv: 'e11', expiry: 'e11' }],
      ['a value equal to ref', { cvv: 'e9' }],
      ['an empty map', {}],
      ['an array', ['e11']],
      ['null', null],
      ['a JSON string', '{"cvv":"e11"}'],
      ['11 keys', tooMany],
    ];
    for (const [label, fields] of cases) {
      const refusal = refused(adaptForPhone({
        type: 'mcp:use-payment-method',
        payload: { vaultProtocol: 2, ref: 'e9', paymentMethodId: ENTRY_ID, fields },
        timeout: 260_000,
      }));
      assert.equal(refusal.errorCode, 'invalid_arguments', label);
      assert.equal(refusal.tool, 'use_payment_method', label);
      assert.equal(validCardFields({ ref: 'e9', fields }), false, label);
    }
    assert.equal(validCardFields({ ref: 'e9' }), true);
    assert.equal(validCardFields({ ref: 'e9', fields: { holder: 'e10' } }), true);
  });

  test('use_payment_method\'s fields argument takes an object or the same object as a JSON string', () => {
    const fields = { cvv: 'e11', expiry: 'e10', billing_postal_code: 'e14' };
    assert.deepEqual(phoneCardFields.parse(fields), fields);
    // Claude Code's stdio transport sends an object argument as a string.
    assert.deepEqual(phoneCardFields.parse(JSON.stringify(fields)), fields);
    assert.deepEqual(phoneCardFields.parse(`  ${JSON.stringify(fields)}`), fields);
    assert.equal(phoneCardFields.parse(undefined), undefined);
    // A malformed string stays a string, and the object schema refuses it without throwing.
    for (const bad of ['{"cvv":"e11"', '{cvv: e11}', 'cvv=e11', '[]']) {
      assert.equal(phoneCardFields.safeParse(bad).success, false, bad);
    }
    // Unknown keys and values that are not refs are refused, in either form.
    for (const bad of [{ cvv: 'e11', pin: 'e12' }, { cvv: '#cvv' }, { cvv: 11 }]) {
      assert.equal(phoneCardFields.safeParse(bad).success, false, JSON.stringify(bad));
      assert.equal(phoneCardFields.safeParse(JSON.stringify(bad)).success, false, JSON.stringify(bad));
    }
    // The server's keys are the phone tool's keys.
    const shape = (phoneCardFields as unknown as { _def: { schema: { _def: { innerType: { shape: object } } } } })
      ._def.schema._def.innerType.shape;
    assert.deepEqual(Object.keys(shape), [...CARD_FIELD_KEYS]);
  });

  test('the vault lists and an empty-field refusal keep every key the phone sends', () => {
    const paymentMethods = [{
      id: ENTRY_ID, package: 'com.example.shop', title: 'Visa 4242', cardBrand: 'visa', last4: '4242',
      cardholderName: 'Ivy Fixture', expiryMonth: '08', expiryYearLast2: '29',
    }];
    const cards = JSON.parse(mapFSBError({ success: true, paymentMethods }).content[0].text);
    assert.deepEqual(cards, { success: true, paymentMethods });
    const credentials = [{ id: ENTRY_ID, package: 'com.example.mail', title: 'Mail', username: 'ivy', group: 'FSB' }];
    const logins = JSON.parse(mapFSBError({ success: true, credentials }).content[0].text);
    assert.deepEqual(logins, { success: true, credentials });

    for (const unfilled of [['cvv'], ['password'], ['expiry', 'cvv']]) {
      const shown = mapFSBError({ success: false, errorCode: 'vault_field_empty', unfilled, status: null });
      assert.equal(shown.isError, true);
      const text = shown.content[0].text;
      const tail = JSON.parse(text.slice(text.lastIndexOf('\n\n') + 2));
      assert.equal(tail.errorCode, 'vault_field_empty');
      assert.deepEqual(tail.unfilled, unfilled);
    }

    // The refusals the phone's probe answers before any sheet (quick task 261216-pn6): a vault not yet updated, a
    // phone with no screen lock, an old key a new enrollment invalidated and a vault that cannot be read. The server
    // always ends a vault code with its JSON tail, so the tail must be there and must name the code (review IN-05).
    for (const code of ['vault_update_pending', 'vault_needs_screen_lock', 'vault_key_invalidated', 'vault_unreadable']) {
      const shown = mapFSBError({ success: false, errorCode: code, status: null });
      assert.equal(shown.isError, true, code);
      const text = shown.content[0].text;
      const at = text.lastIndexOf('\n\n');
      assert.ok(at >= 0, `${code} has no tail: ${text}`);
      const tail = JSON.parse(text.slice(at + 2));
      assert.equal(tail.errorCode, code);
    }
  });

  test('the two vault lists pass with no arguments and their own timeout', () => {
    for (const type of ['mcp:list-credentials', 'mcp:list-payments']) {
      const adapted = sent(adaptForPhone({ type, payload: {}, timeout: 15_000 }));
      assert.equal(adapted.type, type);
      assert.deepEqual(adapted.payload, {});
      assert.equal(adapted.timeout, 15_000);
    }
  });

  test('search_memory: the nested filters and the limit are laid flat beside the query', () => {
    const adapted = sent(adaptForPhone({
      type: 'mcp:search-memory',
      payload: { query: 'turn on wifi', filters: { domain: 'com.android.settings', type: 'task' }, options: { topN: 3 } },
      timeout: 5_000,
    }));
    assert.deepEqual(adapted.payload, { query: 'turn on wifi', domain: 'com.android.settings', type: 'task', topN: 3 });
    assert.equal(adapted.timeout, 5_000);

    // tools/observability.ts sends empty objects when no filter is given.
    const bare = sent(adaptForPhone({ type: 'mcp:search-memory', payload: { query: 'wifi', filters: {}, options: {} } }));
    assert.deepEqual(bare.payload, { query: 'wifi' });
    assert.equal(bare.timeout, undefined);

    const noQuery = refused(adaptForPhone({ type: 'mcp:search-memory', payload: { filters: {}, options: {} } }));
    assert.equal(noQuery.errorCode, 'invalid_arguments');
    assert.equal(noQuery.tool, 'search_memory');
  });

  test('get_memory_stats: statsOnly is dropped', () => {
    assert.deepEqual(sent(adaptForPhone({ type: 'mcp:get-memory', payload: { statsOnly: true } })).payload, {});
    // The memory resource sends no arguments at all.
    assert.deepEqual(sent(adaptForPhone({ type: 'mcp:get-memory', payload: {} })).payload, {});
  });

  test('get_site_guide: the domain is kept and its copy under url is dropped', () => {
    const adapted = sent(adaptForPhone({
      type: 'mcp:get-site-guides',
      payload: { domain: 'com.android.settings', url: 'com.android.settings' },
      timeout: 15_000,
    }));
    assert.deepEqual(adapted.payload, { domain: 'com.android.settings' });
    // The site-guides resource asks for every guide. A phone answers one package at a time.
    const all = refused(adaptForPhone({ type: 'mcp:get-site-guides', payload: {} }));
    assert.equal(all.errorCode, 'invalid_arguments');
    assert.equal(all.tool, 'get_site_guide');
    assert.match(String(all.error), /domain/);
  });

  test('trigger: the watch is armed detached, and the browser-only keys fall away', () => {
    const condition = { kind: 'threshold', operator: '>=', target: 10 };
    const adapted = sent(adaptForPhone({
      type: 'mcp:trigger',
      // tools/triggers.ts always adds a trigger_id before it sends.
      payload: { selector: 'e4', condition, trigger_id: TRIGGER_ID },
      timeout: 150_000,
    }));
    assert.deepEqual(adapted.payload, { selector: 'e4', condition, trigger_id: TRIGGER_ID, detached: true });
    assert.equal(adapted.timeout, 150_000);

    const full = sent(adaptForPhone({
      type: 'mcp:trigger',
      payload: {
        selector: 'com.example:id/price',
        condition,
        trigger_id: TRIGGER_ID,
        detached: false,
        timeout_ms: 60_000,
        safety_ceiling_ms: 240_000,
        rearm_on_fire: true,
        watch: 'live-observe',
        tab_id: 4,
        target_tab_id: 4,
        extract: 'attribute',
        attrName: 'checked',
        poll_interval_ms: 5_000,
        locale: 'en-US',
        decimal_separator: '.',
      },
      timeout: 30_000,
    }));
    assert.deepEqual(full.payload, {
      selector: 'com.example:id/price',
      condition,
      trigger_id: TRIGGER_ID,
      watch: 'live-observe',
      detached: true,
      timeout_ms: 60_000,
      rearm_on_fire: true,
      extract: 'attribute',
      attribute: 'checked',
    });

    // attribute wins over its alias when both are given.
    const both = sent(adaptForPhone({
      type: 'mcp:trigger',
      payload: { selector: 'e4', condition, extract: 'attribute', attribute: 'enabled', attrName: 'checked' },
    }));
    assert.equal(both.payload.attribute, 'enabled');
    assert.equal(Object.hasOwn(both.payload, 'attrName'), false);

    // A watch the phone does not have, and a condition that is not an object.
    for (const payload of [
      { selector: 'e4', condition, watch: 'refresh-poll' },
      { selector: 'e4', condition: 'changed' },
      { condition },
    ]) {
      const refusal = refused(adaptForPhone({ type: 'mcp:trigger', payload }));
      assert.equal(refusal.errorCode, 'invalid_arguments');
      assert.equal(refusal.tool, 'trigger');
    }
  });

  test('the other trigger tools lose their tab id', () => {
    for (const type of ['mcp:stop-trigger', 'mcp:get-trigger-status']) {
      const adapted = sent(adaptForPhone({ type, payload: { trigger_id: TRIGGER_ID, tab_id: 4 }, timeout: 5_000 }));
      assert.deepEqual(adapted.payload, { trigger_id: TRIGGER_ID }, type);
    }
    const listed = sent(adaptForPhone({
      type: 'mcp:list-triggers',
      payload: { status: 'armed', include_terminal: true, tab_id: 4 },
    }));
    assert.deepEqual(listed.payload, { status: 'armed', include_terminal: true });
    // A status only a browser has is not one the phone can filter by.
    assert.equal(
      refused(adaptForPhone({ type: 'mcp:list-triggers', payload: { status: 'needs_attention' } })).errorCode,
      'invalid_arguments',
    );
  });

  test('search_capabilities and invoke_capability drop tab_id', () => {
    const search = sent(adaptForPhone({
      type: 'mcp:capabilities-search',
      // tools/capabilities.ts: { query, origin, topN }, then tab_id.
      payload: { query: 'open wifi settings', origin: undefined, topN: undefined, tab_id: 7 },
      timeout: 5_000,
    }));
    assert.deepEqual(search.payload, { query: 'open wifi settings' });
    assert.deepEqual(Object.keys(search.payload), ['query']);
    assert.equal(search.timeout, 5_000);

    const withHints = sent(adaptForPhone({
      type: 'mcp:capabilities-search',
      payload: { query: 'share', origin: 'com.android.chrome', topN: 2, tab_id: 7 },
    }));
    assert.deepEqual(withHints.payload, { query: 'share', origin: 'com.android.chrome', topN: 2 });

    const invoke = sent(adaptForPhone({
      type: 'mcp:capabilities-invoke',
      payload: { slug: 'android.settings.wifi', params: {}, tab_id: 7 },
      timeout: 30_000,
    }));
    assert.deepEqual(invoke.payload, { slug: 'android.settings.wifi', params: {} });
    assert.equal(invoke.timeout, 40_000);

    const noSlug = refused(adaptForPhone({ type: 'mcp:capabilities-invoke', payload: { params: {} } }));
    assert.equal(noSlug.errorCode, 'invalid_arguments');
    assert.equal(noSlug.tool, 'invoke_capability');
  });

  test('the session and log reads keep upstream\'s names and lose arguments that were not given', () => {
    assert.deepEqual(sent(adaptForPhone({ type: 'mcp:list-sessions', payload: { limit: undefined } })).payload, {});
    assert.deepEqual(sent(adaptForPhone({ type: 'mcp:list-sessions', payload: { limit: 5 } })).payload, { limit: 5 });
    assert.deepEqual(
      sent(adaptForPhone({ type: 'mcp:get-session', payload: { sessionId: 's-1', format: undefined } })).payload,
      { sessionId: 's-1' },
    );
    assert.deepEqual(
      sent(adaptForPhone({ type: 'mcp:get-session', payload: { sessionId: 's-1', format: 'text' } })).payload,
      { sessionId: 's-1', format: 'text' },
    );
    assert.deepEqual(
      sent(adaptForPhone({ type: 'mcp:get-logs', payload: { sessionId: undefined, count: 20 } })).payload,
      { count: 20 },
    );
  });

  test('every tool in the phone list is reached by its message type, and its refusal survives the error text', () => {
    assert.ok(PHONE_TOOLS.length > 0);
    for (const tool of PHONE_TOOLS) {
      const result = adaptForPhone({ type: tool.type, payload: {}, timeout: 1_000 });
      if (result.send) {
        assert.equal(result.type, tool.type, tool.name);
        assert.equal(result.timeout, tool.timeoutMs ?? 1_000, tool.name);
        continue;
      }
      // With no arguments a tool that needs some is refused in its own name,
      // never as a tool the phone does not have.
      assert.equal(result.refusal.errorCode, 'invalid_arguments', tool.name);
      assert.equal(result.refusal.tool, tool.name);
      const text = mapFSBError(result.refusal).content[0].text;
      assert.match(text, /invalid_arguments/, tool.name);
      assert.ok(text.includes(tool.name), tool.name);
      for (const key of tool.inputSchema.required) assert.ok(text.includes(key), `${tool.name}: ${key}`);
    }
  });

  test('the mapping follows the tool list it is given', () => {
    const only: PhoneTool = {
      name: 'only_tool',
      type: 'mcp:list-credentials' as MCPMessageType,
      description: 'A stand-in for a list with one tool.',
      readOnly: true,
      inputSchema: { type: 'object', properties: { wanted: { type: 'string' } }, required: ['wanted'] },
      timeoutMs: 1_234,
    };
    const mapped = sent(adaptForPhone(
      { type: 'mcp:list-credentials', payload: { wanted: 'this', other: 1 }, timeout: 15_000 },
      [only],
    ));
    assert.deepEqual(mapped.payload, { wanted: 'this' });
    assert.equal(mapped.timeout, 1_234);
    const unfit = refused(adaptForPhone({ type: 'mcp:list-credentials', payload: {} }, [only]));
    assert.equal(unfit.errorCode, 'invalid_arguments');
    assert.equal(unfit.tool, 'only_tool');

    // A type the full list serves is, with that entry gone, a type the phone
    // does not serve. Nothing in the adapter knows the tool by name.
    const fill = { type: 'mcp:fill-credential', payload: { credentialId: ENTRY_ID, ref: 'e4' } };
    assert.equal(sent(adaptForPhone(fill)).type, 'mcp:fill-credential');
    for (const list of [[only], []]) {
      const gone = refused(adaptForPhone(fill, list));
      assert.equal(gone.errorCode, NOT_ON_PHONE);
      assert.equal(gone.tool, 'mcp:fill-credential');
      assert.match(String(gone.hint), /list_browsers/);
    }
    // And a type served by neither is unchanged by the list: the allowlist decides.
    assert.equal(sent(adaptForPhone({ type: 'mcp:get-tabs', payload: {} }, [only])).type, 'mcp:get-tabs');
  });
});

describe('the phone adapter: actions and reads', () => {
  test('an action\'s eN selector becomes a ref, and the tool and the visual session stay', () => {
    const visualSession = { ...VISUAL };
    const input = {
      type: 'mcp:execute-action',
      payload: { tool: 'click', params: { selector: 'e5', tab_id: 2 }, visualSession },
      timeout: 30_000,
    };
    const adapted = sent(adaptForPhone(input));
    assert.equal(adapted.type, 'mcp:execute-action');
    assert.deepEqual(adapted.payload.params, { ref: 'e5', tab_id: 2 });
    assert.equal(adapted.payload.tool, 'click');
    assert.equal(adapted.payload.visualSession, visualSession);
    assert.deepEqual(Object.keys(adapted.payload).sort(), ['params', 'tool', 'visualSession']);
    assert.equal(adapted.timeout, 30_000);
    // The caller's own objects are left as they were.
    assert.deepEqual(input.payload.params, { selector: 'e5', tab_id: 2 });
  });

  test('a CSS selector, and a ref already given, are left alone', () => {
    const css = sent(adaptForPhone(action('type', { selector: '#email', text: 'a@b.c' })));
    assert.deepEqual(css.payload.params, { selector: '#email', text: 'a@b.c' });
    const resource = sent(adaptForPhone(action('click', { selector: 'com.example:id/ok' })));
    assert.deepEqual(resource.payload.params, { selector: 'com.example:id/ok' });
    const both = sent(adaptForPhone(action('click', { selector: 'e5', ref: 'e9' })));
    assert.deepEqual(both.payload.params, { selector: 'e5', ref: 'e9' });
  });

  test('the reads sent as actions are adapted the same way', () => {
    const text = sent(adaptForPhone({ type: 'mcp:execute-action', payload: { tool: 'getText', params: { selector: 'e7' } } }));
    assert.deepEqual(text.payload, { tool: 'getText', params: { ref: 'e7' } });
    const attribute = sent(adaptForPhone({
      type: 'mcp:execute-action',
      payload: { tool: 'getAttribute', params: { selector: 'e7', attribute: 'text' } },
    }));
    assert.deepEqual(attribute.payload, { tool: 'getAttribute', params: { ref: 'e7', attribute: 'text' } });
  });

  test('an action whose params are not an object is sent as it came', () => {
    const payload = { tool: 'go_back' };
    assert.equal(sent(adaptForPhone({ type: 'mcp:execute-action', payload })).payload, payload);
    const odd = { tool: 'go_back', params: null };
    assert.equal(sent(adaptForPhone({ type: 'mcp:execute-action', payload: odd })).payload, odd);
  });

  test('every tool the phone offers from the registry passes, under the verb upstream sends', () => {
    let offered = 0;
    for (const tool of TOOL_REGISTRY) {
      const result = adaptForPhone(action(tool._contentVerb || tool._cdpVerb || tool.name, {}));
      const served = PHONE_TOOLS.some((entry) => entry.name === tool.name);
      if (served) continue;
      if (isPhoneAdvertised(tool.name)) {
        assert.equal(result.send, true, tool.name);
        offered += 1;
      } else {
        assert.equal(refused(result).tool, tool.name);
      }
    }
    assert.ok(offered >= 30, `${offered} registry tools pass`);
  });

  test('get_dom_snapshot gets the phone\'s element cap', () => {
    const omitted = sent(adaptForPhone({ type: 'mcp:get-dom', payload: { maxElements: undefined }, timeout: 30_000 }));
    assert.deepEqual(omitted.payload, buildGetDomPayload({ maxElements: undefined }));
    assert.deepEqual(omitted.payload, { maxElements: 2000, options: { maxElements: 2000 } });
    assert.equal(omitted.timeout, 30_000);

    const explicit = sent(adaptForPhone({ type: 'mcp:get-dom', payload: { maxElements: 12, tab_id: 3 } }));
    assert.deepEqual(explicit.payload, { maxElements: 12, options: { maxElements: 12 }, tab_id: 3 });

    // The DOM resource asks with one more key, which the phone does not read.
    const resource = sent(adaptForPhone({ type: 'mcp:get-dom', payload: { maxElements: 2000, prioritizeViewport: true } }));
    assert.deepEqual(resource.payload, { maxElements: 2000, options: { maxElements: 2000 } });
  });

  test('the other reads and the task outcome pass as upstream built them', () => {
    const cases: Array<[string, Payload]> = [
      ['mcp:get-tabs', {}],
      ['mcp:read-page', { full: true, tab_id: 2 }],
      ['mcp:get-page-snapshot', {}],
      ['mcp:capture-screenshot', { mode: 'viewport' }],
      ['mcp:task-status', { tool: 'complete_task', params: { summary: 'done' } }],
      ['mcp:task-status', { tool: 'partial_task', params: { summary: 'half', blocker: 'login' } }],
      ['mcp:task-status', { tool: 'fail_task', params: { reason: 'blocked' } }],
    ];
    for (const [type, payload] of cases) {
      const adapted = sent(adaptForPhone({ type, payload, timeout: 45_000 }));
      assert.equal(adapted.type, type);
      assert.equal(adapted.payload, payload, type);
      assert.equal(adapted.timeout, 45_000);
    }
  });

  test('mcp:get-diagnostics passes unchanged', () => {
    const payload = {};
    const adapted = sent(adaptForPhone({ type: 'mcp:get-diagnostics', payload, timeout: 2_500 }));
    assert.deepEqual(adapted, { send: true, type: 'mcp:get-diagnostics', payload, timeout: 2_500 });
    assert.equal(adapted.payload, payload);
    // With any tool list, and whatever it carries.
    const odd = { anything: [1, 2] };
    assert.equal(sent(adaptForPhone({ type: 'mcp:get-diagnostics', payload: odd }, [])).payload, odd);
  });

  test('what the adapter builds for a vault fill is what the bridge then narrows the frame to', () => {
    const adapted = sent(adaptForPhone({
      type: 'mcp:fill-credential',
      payload: { domain: undefined, vaultProtocol: 2, ref: 'e4', username_ref: 'e3', credentialId: ENTRY_ID },
    }));
    // agent-bridge.ts adds these to every agent-scoped payload after the hook.
    const framed = { ...adapted.payload, agentId: 'agent-1', recordingCallId: 'call-1', recordingLeaseMs: 47_000, connectionId: 'c-1' };
    assert.deepEqual(phoneWirePayload(adapted.type, framed), adapted.payload);
    // An action keeps what the sender added.
    const acted = sent(adaptForPhone(action('click', { selector: 'e5' })));
    const actedFrame = { ...acted.payload, agentId: 'agent-1' };
    assert.equal(phoneWirePayload(acted.type, actedFrame), actedFrame);
  });
});

describe('the hook the routed senders call', () => {
  const fill = (extra: Payload = {}): { type: string; payload: Payload; timeout: number } => ({
    type: 'mcp:fill-credential',
    payload: { domain: 'example.com', vaultProtocol: 2, ...extra, credentialId: ENTRY_ID },
    timeout: 260_000,
  });

  test('a vault fill routed to a browser loses the phone-only arguments and nothing else', () => {
    const input = fill({ ref: 'e4', username_ref: 'e3' });
    const hooked = sent(phoneHook(CHROME, input));
    assert.equal(hooked.type, 'mcp:fill-credential');
    assert.equal(hooked.timeout, 260_000);
    // Exactly what upstream sends for this call, keys in upstream's order.
    assert.deepEqual(hooked.payload, { domain: 'example.com', vaultProtocol: 2, credentialId: ENTRY_ID });
    assert.deepEqual(Object.keys(hooked.payload), ['domain', 'vaultProtocol', 'credentialId']);
    assert.deepEqual(Object.keys(hooked.payload), Object.keys(fill().payload));
    // The caller's payload is not edited in place.
    assert.equal(input.payload.ref, 'e4');

    // Each key alone, and a key present with no value.
    for (const extra of [{ ref: 'e4' }, { username_ref: 'e3' }, { ref: undefined }]) {
      const one = sent(phoneHook(CHROME, fill(extra)));
      assert.deepEqual(Object.keys(one.payload), ['domain', 'vaultProtocol', 'credentialId']);
    }

    const card = sent(phoneHook(SAFARI, {
      type: 'mcp:use-payment-method',
      payload: { vaultProtocol: 2, ref: 'e9', paymentMethodId: ENTRY_ID, tab_id: 3 },
      timeout: 260_000,
    }));
    assert.deepEqual(card.payload, { vaultProtocol: 2, paymentMethodId: ENTRY_ID, tab_id: 3 });
    assert.equal(card.timeout, 260_000);
  });

  test('a card fill routed to a browser loses the fields map and keeps upstream\'s keys exactly', () => {
    const upstream = { vaultProtocol: 2, paymentMethodId: ENTRY_ID, tab_id: 3 };
    const input = {
      type: 'mcp:use-payment-method',
      payload: { vaultProtocol: 2, ref: 'e9', fields: { cvv: 'e11', expiry: 'e10' }, paymentMethodId: ENTRY_ID, tab_id: 3 },
      timeout: 260_000,
    };
    for (const browser of [CHROME, SAFARI]) {
      const hooked = sent(phoneHook(browser, input));
      assert.deepEqual(hooked.payload, upstream);
      assert.deepEqual(Object.keys(hooked.payload), ['vaultProtocol', 'paymentMethodId', 'tab_id']);
      assert.equal(hooked.timeout, 260_000);
    }
    // fields alone, and fields present with no value.
    for (const extra of [{ fields: { cvv: 'e11' } }, { fields: undefined }]) {
      const one = sent(phoneHook(CHROME, {
        type: 'mcp:use-payment-method',
        payload: { vaultProtocol: 2, ...extra, paymentMethodId: ENTRY_ID },
      }));
      assert.deepEqual(one.payload, { vaultProtocol: 2, paymentMethodId: ENTRY_ID });
    }
    // The caller's payload is not edited in place, and a phone still gets the map.
    assert.deepEqual(input.payload.fields, { cvv: 'e11', expiry: 'e10' });
    assert.deepEqual(sent(phoneHook(PHONE, input)).payload.fields, { cvv: 'e11', expiry: 'e10' });
  });

  test('a vault fill with no phone-only argument is not touched for a browser', () => {
    assert.equal(phoneHook(CHROME, fill()), null);
    assert.equal(phoneHook(SAFARI, fill()), null);
    assert.equal(phoneHook(CHROME, {
      type: 'mcp:use-payment-method',
      payload: { vaultProtocol: 2, paymentMethodId: ENTRY_ID },
    }), null);
  });

  test('a call routed to no named browser behaves as one routed to a browser', () => {
    for (const browser of [null, undefined, '', 'android', 'Android-abcdefgh', 7]) {
      assert.equal(phoneHook(browser, fill()), null, String(browser));
      const hooked = sent(phoneHook(browser, fill({ ref: 'e4', username_ref: 'e3' })));
      assert.deepEqual(hooked.payload, { domain: 'example.com', vaultProtocol: 2, credentialId: ENTRY_ID }, String(browser));
      assert.equal(hooked.timeout, 260_000);
    }
  });

  test('every other message is left to upstream for a browser, whatever it carries', () => {
    assert.equal(phoneHook(CHROME, action('click', { selector: 'e5' })), null);
    assert.equal(phoneHook(CHROME, HIDDEN_FRAMES.hover), null);
    assert.equal(phoneHook(null, HIDDEN_FRAMES.execute_js), null);
    assert.equal(phoneHook(CHROME, { type: 'mcp:start-automation', payload: { task: 'x' } }), null);
    assert.equal(phoneHook(CHROME, { type: 'mcp:get-dom', payload: { maxElements: undefined } }), null);
    assert.equal(phoneHook(CHROME, { type: 'mcp:search-memory', payload: { query: 'q', filters: {}, options: {} } }), null);
    // A key named ref on a message that is not a vault fill is not this rule's business.
    assert.equal(phoneHook(CHROME, { type: 'mcp:execute-action', payload: { tool: 'click', ref: 'e5', params: {} } }), null);
    assert.equal(phoneHook(CHROME, { type: 'mcp:trigger', payload: { selector: 'e4', ref: 'e4', condition: {} } }), null);
  });

  test('for a phone the hook answers what the adapter answers', () => {
    const frames: Array<{ type: string; payload: Payload; timeout?: number }> = [
      fill({ ref: 'e4' }),
      fill(),
      action('click', { selector: 'e5' }),
      HIDDEN_FRAMES.hover,
      { type: 'mcp:get-tabs', payload: {}, timeout: 5_000 },
      { type: 'mcp:start-automation', payload: { task: 'x' }, timeout: 600_000 },
      { type: 'mcp:get-diagnostics', payload: {} },
    ];
    for (const frame of frames) {
      assert.deepEqual(phoneHook(PHONE, frame), adaptForPhone(frame), frame.type);
    }
    assert.equal(sent(phoneHook(PHONE, fill({ ref: 'e4' }))).timeout, 42_000);
    assert.equal(refused(phoneHook(PHONE, HIDDEN_FRAMES.hover)).errorCode, NOT_ON_PHONE);
  });

  test('the answer the bridge asks for each frame is the adapter\'s own: refused exactly when the adapter says the phone has no such tool', () => {
    const frames: Array<{ type: string; payload: Payload }> = [
      ...Object.values(HIDDEN_FRAMES),
      ...TOOL_REGISTRY.map((tool) => action(tool._contentVerb || tool._cdpVerb || tool.name, {})),
      ...PHONE_TOOLS.map((tool) => ({ type: tool.type, payload: {} })),
      fill({ ref: 'e4' }),
      fill(),
      action('click', { selector: 'e5' }),
      action('no_such_verb', {}),
      { type: 'mcp:execute-action', payload: {} },
      { type: 'mcp:get-diagnostics', payload: {} },
      { type: 'mcp:read-page', payload: {} },
      { type: 'mcp:get-dom', payload: {} },
      { type: 'mcp:get-tabs', payload: {} },
      { type: 'mcp:get-page-snapshot', payload: {} },
      { type: 'mcp:capture-screenshot', payload: {} },
      { type: 'mcp:start-automation', payload: { task: 'x' } },
      { type: 'mcp:stop-automation', payload: {} },
      { type: 'mcp:get-status', payload: {} },
      { type: 'mcp:get-task-snapshot', payload: {} },
      { type: 'mcp:get-settings', payload: {} },
      { type: 'mcp:set-setting', payload: { key: 'a', value: 'b' } },
      { type: 'mcp:task-status', payload: { tool: 'complete_task' } },
      { type: 'mcp:get-config', payload: {} },
      { type: 'mcp:execute-js', payload: { code: 'document.title' } },
      { type: 'system:client-inventory', payload: { platforms: {} } },
      { type: 'mcp:made-up', payload: {} },
    ];
    let refusedCount = 0;
    let passedCount = 0;
    for (const frame of frames) {
      const adapted = adaptForPhone(frame);
      const label = `${frame.type} ${String(frame.payload.tool ?? '')}`;
      if (!adapted.send && adapted.refusal.errorCode === NOT_ON_PHONE) {
        assert.deepEqual(phoneFrameRefusal(frame.type, frame.payload), adapted.refusal, label);
        refusedCount += 1;
      } else {
        // Sent, or refused for its arguments alone: the type itself is one a phone is sent.
        assert.equal(phoneFrameRefusal(frame.type, frame.payload), null, label);
        passedCount += 1;
      }
    }
    assert.ok(refusedCount >= 15, `${refusedCount} frames are refused`);
    assert.ok(passedCount >= 30, `${passedCount} frames pass`);

    // A frame with no usable type, or a payload that is not an object, is refused and never thrown on.
    for (const type of [undefined, null, 7, '', {}]) {
      assert.equal(phoneFrameRefusal(type, {})?.errorCode, NOT_ON_PHONE);
    }
    assert.equal(phoneFrameRefusal('mcp:execute-action', null)?.errorCode, NOT_ON_PHONE);
    assert.equal(phoneFrameRefusal('mcp:execute-action', ['click'])?.errorCode, NOT_ON_PHONE);
    assert.equal(phoneFrameRefusal('mcp:get-diagnostics', null), null);
  });

  test('only the routed browser decides: nothing in a payload turns the hook on or off', () => {
    // A payload that claims a phone, on a call routed to a browser.
    const claims = { browser: PHONE, device: 'some-device', kind: 'android' };
    assert.equal(phoneHook(CHROME, action('hover', { selector: 'e3' }, claims)), null);
    assert.equal(phoneHook(CHROME, { type: 'mcp:start-automation', payload: { task: 'x', ...claims } }), null);
    // A payload that claims a browser, on a call routed to a phone.
    const refusal = refused(phoneHook(PHONE, action('hover', { selector: 'e3' }, { browser: CHROME, kind: 'chrome' })));
    assert.equal(refusal.errorCode, NOT_ON_PHONE);
    assert.equal(refusal.tool, 'hover');
  });
});

describe('the client label the hub stamps on a phone frame', () => {
  test('a clientInfo name maps to FSB\'s label, in FSB\'s order, and anything else to null', () => {
    assert.equal(phoneClientLabel({ name: 'claude-code', version: '2.1.0' }), 'Claude');
    assert.equal(phoneClientLabel({ name: 'Claude Desktop' }), 'Claude');
    assert.equal(phoneClientLabel({ name: 'codex-mcp-client' }), 'Codex');
    assert.equal(phoneClientLabel({ name: 'opencode' }), 'OpenCode');
    assert.equal(phoneClientLabel({ name: 'cursor-vscode' }), 'Cursor');
    assert.equal(phoneClientLabel({ name: 'Antigravity' }), 'Antigravity');
    assert.equal(phoneClientLabel({ name: 'Cline' }), 'Cline');
    // The first match wins, as in canonicalLabelFromClientInfo.
    assert.equal(phoneClientLabel({ name: 'claude-codex' }), 'Claude');
    assert.equal(phoneClientLabel({ name: 'codex-cursor' }), 'Codex');

    assert.equal(phoneClientLabel({ name: 'test' }), null);
    assert.equal(phoneClientLabel({ name: '' }), null);
    assert.equal(phoneClientLabel({ name: 42 }), null);
    assert.equal(phoneClientLabel({ name: ['claude'] }), null);
    assert.equal(phoneClientLabel({ version: '1.0.0' }), null);
    assert.equal(phoneClientLabel({}), null);
    assert.equal(phoneClientLabel(null), null);
    assert.equal(phoneClientLabel(undefined), null);
    assert.equal(phoneClientLabel('claude'), null);
  });

  test('the stamp replaces a caller\'s top-level client and leaves every other key as it was', () => {
    const payload = { windowId: 3, client: 'Codex' };
    const frame = { id: 'f1', type: 'mcp:get-tabs', payload, client: 'Codex', device: 'dev' };

    const stamped = stampPhoneClient(frame, 'Claude');
    assert.deepEqual(stamped, { id: 'f1', type: 'mcp:get-tabs', payload, device: 'dev', client: 'Claude' });
    assert.equal(stamped.payload, payload, 'the payload is the same object, its own client untouched');

    const bare = stampPhoneClient(frame, null);
    assert.deepEqual(bare, { id: 'f1', type: 'mcp:get-tabs', payload, device: 'dev' });
    assert.equal(Object.prototype.hasOwnProperty.call(bare, 'client'), false);

    const plain = { type: 'mcp:get-tabs', payload: {} };
    assert.deepEqual(stampPhoneClient(plain, 'Cline'), { type: 'mcp:get-tabs', payload: {}, client: 'Cline' });
    assert.deepEqual(stampPhoneClient(plain, null), plain);
    // The frame passed in is not changed.
    assert.deepEqual(frame, { id: 'f1', type: 'mcp:get-tabs', payload, client: 'Codex', device: 'dev' });
  });

  test('the stamp puts the agent the hub checked at the top level, and only that one (261216-j18, B-CR-01)', () => {
    // A phone-only tool's payload is narrowed to its declared arguments, so its own agentId is gone by now.
    const payload = { query: 'milk' };
    const frame = { id: 'f2', type: 'mcp:search-memory', payload, agentId: 'forged', device: 'dev' };

    const stamped = stampPhoneClient(frame, 'Claude', 'agent-1');
    assert.deepEqual(stamped, { id: 'f2', type: 'mcp:search-memory', payload, device: 'dev', client: 'Claude', agentId: 'agent-1' });
    assert.equal(stamped.payload, payload, 'the payload is the same object');

    // No agent: a caller's own top-level agentId never reaches the phone.
    const bare = stampPhoneClient(frame, null, null);
    assert.deepEqual(bare, { id: 'f2', type: 'mcp:search-memory', payload, device: 'dev' });
    assert.equal(Object.prototype.hasOwnProperty.call(bare, 'agentId'), false);
    assert.deepEqual(stampPhoneClient(frame, null), bare);
    assert.deepEqual(stampPhoneClient({ type: 'mcp:get-tabs', payload: {} }, null, 'agent-2'), { type: 'mcp:get-tabs', payload: {}, agentId: 'agent-2' });
    // The frame passed in is not changed.
    assert.deepEqual(frame, { id: 'f2', type: 'mcp:search-memory', payload, agentId: 'forged', device: 'dev' });
  });
});
