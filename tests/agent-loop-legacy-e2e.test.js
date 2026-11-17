'use strict';

/**
 * End-to-end scenarios for today's agent loop (extension/ai/agent-loop.js),
 * run against a scripted model with tests/fixtures/loop-harness.js.
 *
 * Every scenario asserts what the loop does today, defects included. A scenario
 * that pins a defect carries the tag EXPECTED_TO_CHANGE; those are the ones to
 * delete or rewrite when the replacement loop becomes the default.
 *
 * FSB_LOADER=worker|require limits the run to one loader. Without it, every
 * scenario runs under both. FSB_LEGACY_FAULT is set by tests/tools/legacy-loop-faults.js.
 */

const H = require('./fixtures/loop-harness.js');
const { turn, say, call, fail, after } = H;

const EXPECTED_TO_CHANGE = 'expected to change';
const ALL_WIRES = ['xai', 'anthropic', 'gemini'];
const loaders = process.env.FSB_LOADER ? [process.env.FSB_LOADER] : H.LOADERS;
const fault = process.env.FSB_LEGACY_FAULT ? require('./tools/legacy-loop-faults.js').overridesFor(process.env.FSB_LEGACY_FAULT) : null;
const scenarios = [];

function scenario(name, options, run) {
  scenarios.push(Object.assign({ name, wires: ALL_WIRES, tag: null, run }, options));
}

// ---- helpers ---------------------------------------------------------------
function results(norm) {
  return norm.turns.reduce((all, t) => all.concat(t.results), []);
}
function bodyText(world, index) {
  return JSON.stringify(world.model.requests[index].body);
}
// The tool result the model was sent, parsed. Gemini wraps it as { result: "<json>" }.
function reported(world, requestIndex, resultIndex) {
  const parsed = JSON.parse(results(world.model.normalized()[requestIndex])[resultIndex].content);
  return world.provider === 'gemini' ? JSON.parse(parsed.result) : parsed;
}
function only(t, world, sessionId) {
  const terminals = world.terminals(sessionId);
  t.eq(terminals.length, 1, 'exactly one terminal message');
  return terminals[0] || {};
}
const click = (selector) => call('click', { selector });

// ---- scenarios: endings ----------------------------------------------------
scenario('a click then complete_task ends as success', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://shop.test/cart' });
  world.model.push(turn('Clicking buy', [click('#buy')]), turn('', [call('complete_task', { summary: 'Bought it' })]));
  const id = world.startLegacy({ task: 'Buy the thing', tabId: tab.id, conversationId: 'conv_buy' });
  await world.run();
  const end = only(t, world, id);
  t.eq(end.action, 'automationComplete', 'completion action');
  t.eq([end.outcome, end.reason, end.result], ['success', 'complete_task', 'Bought it'], 'outcome, reason and result');
  t.eq([end.partial, end.stopped, end.error], [false, false, null], 'not partial, not stopped, no error');
  t.eq(end.tabId, tab.id, 'the terminal message names the tab');
  t.eq(world.actions(tab.id), ['click'], 'one click reached the page');
  t.eq(world.usage, [[world.modelName, 1001, 50, true, 'automation', world.provider], [world.modelName, 1002, 50, true, 'automation', world.provider]], 'usage tracked once per model call: model, input, output, success, kind, provider');
  t.eq([end.conversationId, end.historySessionId], ['conv_buy', id], 'the terminal message names the conversation');
  t.eq(world.persisted.map((entry) => entry.status), ['running', 'completed'], 'persisted after the step and again with the final status');
  t.eq(world.activeSessions.has(id), false, 'session removed after the run');
  t.eq(world.cleanups.length, 1, 'cleanup ran once');
  t.eq(world.cleanups[0].at - end.at, 900, 'cleanup waits 900 ms after the terminal message');
  t.ok(world.keepAliveStarts >= 1, 'keep-alive requested');
});

scenario('partial_task ends as partial with blocker and next step', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('partial_task', { summary: 'Filled the form', blocker: 'Captcha', next_step: 'Solve it', reason: 'blocked' })]));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.action, end.outcome, end.reason, end.partial], ['automationComplete', 'partial', 'blocked', true], 'partial outcome');
  t.eq(end.result, 'Filled the form\n\nBlocker: Captcha\n\nNext step: Solve it', 'result text joins summary, blocker and next step');
  t.eq([end.blocker, end.nextStep], ['Captcha', 'Solve it'], 'blocker and next step fields');
});

scenario('fail_task ends as an error', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('fail_task', { reason: 'The site is down' })]));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.action, end.outcome, end.reason, end.error], ['automationError', 'error', 'fail_task', 'The site is down'], 'error outcome');
});

scenario('a text-only reply ends as success', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  world.addTab();
  world.model.push(say('I think the page is probably fine.'));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.result], ['success', 'end_turn', 'I think the page is probably fine.'], 'plain text is reported as a completed task');
  t.eq(world.actions(), [], 'no action was taken');
});

scenario('an empty reply is shown as "Task completed."', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  world.addTab();
  world.model.push(say(''));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.result], ['success', 'end_turn', 'Task completed.'], 'an empty reply reads as success');
});

scenario('a completion claim is accepted beside a failed click', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = () => ({ success: false, error: 'Element not found' });
  world.model.push(turn('', [click('#submit'), call('complete_task', { summary: 'Form submitted' })]));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.result], ['success', 'Form submitted'], 'the claim wins although the click failed');
  t.eq(world.actions(tab.id), ['click'], 'the click was sent to the page');
  t.eq(world.model.requests.length, 1, 'the model never saw the failure');
});

// handleStartAutomation resolves the LM Studio model before it creates a
// session, so the extension does not reach this today. It is the loop's only
// way to fail before its first step, and it shows what any such failure does.
scenario('the init failure for an unconfigured LM Studio model sends no terminal message', { tag: EXPECTED_TO_CHANGE, wires: ['lmstudio'], model: '' }, async (t, world) => {
  world.addTab();
  const id = world.startLegacy({});
  await world.run();
  t.eq(world.terminals(id).length, 0, 'nothing tells the UI the run ended');
  const session = world.activeSessions.get(id);
  t.eq([session && session.status, session && session.error], ['error', 'LM Studio model not configured. Select a discovered model in Settings.'], 'session parked in error');
  t.eq(world.overlayEnds.map((e) => e.reason), ['error'], 'overlay ended');
});

// ---- scenarios: stop -------------------------------------------------------
scenario('a stop during a tool call still runs the next call', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  const tab = world.addTab();
  let id = null;
  tab.page.on.click = async (params) => {
    if (params.selector === '#first') await world.userStop(id);
    return { success: true, clicked: params.selector, hadEffect: true };
  };
  world.model.push(turn('', [click('#first'), click('#second')]));
  id = world.startLegacy({});
  await world.run();
  t.eq(tab.page.log.map((e) => e.params.selector), ['#first', '#second'], 'the second click ran after the stop');
  t.eq(world.terminals(id).map((m) => m.reason), ['user_stopped', 'session_not_found'], 'two terminal messages');
  t.ok(Object.keys(world.chrome.storage.session.data).includes('session_' + id), 'the stopped session is persisted again');
});

scenario('a stop during the model call still runs the reply\'s tools', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  const tab = world.addTab();
  world.model.push(after(3000, turn('', [click('#late')])));
  const id = world.startLegacy({});
  world.clock.setTimeout(() => { world.userStop(id); }, 1000);
  await world.run();
  t.eq(world.actions(tab.id), ['click'], 'the click ran two seconds after the stop');
  t.eq(world.terminals(id).map((m) => m.reason), ['user_stopped', 'session_not_found'], 'two terminal messages');
});

// ---- scenarios: delivery ---------------------------------------------------
scenario('a page with no receiver reads as a successful click', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  const tab = world.addTab({ url: 'https://app.test/inbox' });
  tab.page.receiver = false;
  world.model.push(turn('', [click('#send')]), turn('', [call('complete_task', { summary: 'Sent' })]));
  const id = world.startLegacy({});
  await world.run();
  const told = reported(world, 1, 0);
  t.eq([told.success, told.hadEffect, told.navigationTriggered], [true, true, true], 'the model is told the click worked');
  t.eq(told.result, { bfCacheDetected: true, currentUrl: 'https://app.test/inbox' }, 'reported as a navigation');
  t.eq(only(t, world, id).outcome, 'success', 'the run ends as success');
});

scenario('malformed tool arguments get a paired error and are not run', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab();
  world.model.push(turn('', [{ name: 'click', args: {}, rawArguments: '{"selector": "#go' }], { stop: 'length' }), turn('', [call('complete_task', { summary: 'ok' })]));
  world.startLegacy({});
  await world.run();
  t.eq(world.actions(tab.id), [], 'the truncated call did not reach the page');
  const second = world.model.normalized()[1];
  const result = results(second)[0];
  t.eq(result.id, second.turns.find((x) => x.calls.length).calls[0].id, 'the error is paired with the call');
  t.ok(/Tool arguments were malformed or truncated/.test(result.content), 'the model is told to re-issue the call');
});

scenario('calls and results stay paired in every wire shape', {}, async (t, world) => {
  const tab = world.addTab();
  world.model.push(turn('Working', [click('#a'), call('type_text', { selector: '#q', text: 'shoes' }), call('read_page', {})]), turn('', [call('complete_task', { summary: 'done' })]));
  world.startLegacy({});
  await world.run();
  t.eq(world.actions(tab.id), ['click', 'type', 'readPage'], 'three actions ran in order');
  const second = world.model.normalized()[1];
  const calls = second.turns.reduce((all, x) => all.concat(x.calls), []);
  const outs = results(second);
  t.eq(calls.map((c) => c.name), ['click', 'type_text', 'read_page'], 'the assistant turn is kept');
  t.eq(outs.length, 3, 'one result per call');
  if (world.provider === 'gemini') t.eq(outs.map((o) => o.name), ['click', 'type_text', 'read_page'], 'results named in call order');
  else t.eq(outs.map((o) => o.id), calls.map((c) => c.id), 'result ids match call ids');
  t.ok(/Example page text/.test(outs[2].content), 'the page text reaches the model');
});

scenario('get_page_snapshot is answered by the snapshot message', {}, async (t, world) => {
  const tab = world.addTab({ page: { snapshot: '# Checkout\n- [e7] button "Pay now"' } });
  world.model.push(turn('', [call('get_page_snapshot', {})]), turn('', [call('complete_task', { summary: 'seen' })]));
  world.startLegacy({});
  await world.run();
  t.eq(tab.page.messages.map((m) => m.action), ['getMarkdownSnapshot'], 'one snapshot message, no executeAction');
  t.eq(tab.page.messages[0].options, { charBudget: 12000, maxElements: 80 }, 'snapshot budget');
  t.ok(/Pay now/.test(results(world.model.normalized()[1])[0].content), 'the snapshot reaches the model');
});

scenario('open_tab moves the run to the new tab', {}, async (t, world) => {
  const first = world.addTab({ url: 'https://a.test/' });
  world.model.push(turn('', [call('open_tab', { url: 'https://b.test/' })]), turn('', [click('#on-b')]), turn('', [call('complete_task', { summary: 'done' })]));
  const id = world.startLegacy({ tabId: first.id });
  await world.run();
  const opened = Array.from(world.tabs.values()).find((x) => x.url === 'https://b.test/');
  t.ok(opened && opened.id !== first.id, 'a second tab exists');
  t.eq(world.actions(first.id), [], 'nothing more happened on the first tab');
  t.eq(world.actions(opened.id), ['click'], 'the click went to the new tab');
  t.eq(only(t, world, id).tabId, opened.id, 'the run ends on the new tab');
});

scenario('open_tab binds the new tab to the run\'s agent', {}, async (t, world) => {
  const first = world.addTab({ url: 'https://a.test/' });
  const bound = [];
  world.setGlobal('fsbAgentRegistryInstance', { findAgentByTabId: () => 'agent_1', bindTab: async (agent, tabId) => { bound.push([agent, tabId]); return { success: true, ownershipToken: 'token_2' }; }, stampAgentNavigation: () => {} });
  world.model.push(turn('', [call('open_tab', { url: 'https://b.test/' })]), turn('', [call('complete_task', { summary: 'done' })]));
  const id = world.startLegacy({ tabId: first.id, agentId: 'agent_1' });
  let token = null;
  world.clock.setTimeout(() => { const session = world.activeSessions.get(id); token = session ? session.ownershipToken : token; }, 50);
  await world.run();
  const opened = Array.from(world.tabs.values()).find((x) => x.url === 'https://b.test/');
  t.eq(bound, [['agent_1', opened.id]], 'the registry is asked to bind the new tab');
  t.eq([token, only(t, world, id).tabId], ['token_2', opened.id], 'the session takes the new ownership token and moves to the tab');
});

scenario('an undeclared capability call still reaches the capability search', { tag: EXPECTED_TO_CHANGE, globals: () => ({ FsbCapabilityRouter: { invoke: async () => ({ success: true }) }, FsbCapabilitySearch: { search: (query, origin, limit) => [{ slug: 'github.notifications.list', query, origin, limit }] } }) }, async (t, world) => {
  world.addTab({ url: 'https://github.com/notifications' });
  world.model.push(turn('', [call('search_capabilities', { query: 'list notifications' })]), turn('', [call('complete_task', { summary: 'done' })]));
  world.startLegacy({});
  await world.run();
  const first = world.model.normalized()[0];
  t.eq(first.toolNames.includes('search_capabilities') || first.toolNames.includes('invoke_capability'), false, 'neither capability tool is declared');
  t.ok(/search_capabilities/.test(first.system) && /run_task/.test(first.system), 'the prompt names them, and run_task, which this path does not have');
  t.eq(reported(world, 1, 0).result.results[0], { slug: 'github.notifications.list', query: 'list notifications', origin: 'https://github.com', limit: 5 }, 'routed to the search with the tab origin');
});

// ---- scenarios: requests ---------------------------------------------------
scenario('the task rides in the system prompt and the first turn is "Begin."', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  world.addTab({ url: 'https://news.test/front' });
  world.model.push(turn('', [click('#top')]), turn('', [call('complete_task', { summary: 'done' })]));
  world.startLegacy({ task: 'Find the top headline' });
  await world.run();
  const [first, second] = world.model.normalized();
  t.ok(first.system.includes('TASK: Find the top headline') && first.system.includes('CURRENT PAGE: https://news.test/front'), 'task and address are in the system prompt');
  t.eq(first.turns.map((x) => [x.role, x.text]), [['user', 'Begin.']], 'a placeholder user turn');
  // The placeholder is only added while the history is empty (or, in the chat
  // shape, while it holds no user message), so the other two shapes open their
  // second request with the assistant's tool call.
  t.eq(second.turns[0].role, world.provider === 'xai' ? 'user' : 'assistant', 'who opens the second request');
  t.eq(first.toolNames.length, 57, 'all 57 registry tools are declared');
  t.ok(first.toolNames.includes('report_progress') && first.toolNames.includes('trigger'), 'including narration and trigger tools');
});

scenario('request fields per provider', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('complete_task', { summary: 'done' })]));
  world.startLegacy({});
  await world.run();
  const request = world.model.requests[0];
  const body = request.body;
  t.eq([request.mode, request.config.apiKey, request.config.model], ['autopilot', 'test-key', world.modelName], 'bridge envelope');
  if (world.provider === 'anthropic') {
    t.eq([body.max_tokens, body.system[0].cache_control, body.tools[body.tools.length - 1].cache_control], [4096, { type: 'ephemeral' }, { type: 'ephemeral' }], 'output cap and two cache marks');
    t.eq(body.tools.slice(0, -1).some((tool) => tool.cache_control), false, 'only the last tool is marked');
  } else if (world.provider === 'gemini') {
    t.eq([body.generationConfig, typeof body.systemInstruction.parts[0].text], [{ temperature: 0 }, 'string'], 'temperature only, no output cap');
  } else {
    t.eq([body.model, body.temperature, body.max_tokens, body.tool_choice], [world.modelName, 0, 4096, undefined], 'chat-completions fields');
  }
});

scenario('report_progress text reaches the overlay', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('report_progress', { message: 'Looking for the buy button' }), click('#buy')]), turn('', [call('complete_task', { summary: 'done' })]));
  world.startLegacy({ maxIterations: 40 });
  await world.run();
  const texts = world.overlay.map((o) => o.statusText).filter(Boolean);
  t.eq(world.actions(), ['click'], 'the click beside the narration ran');
  t.eq(results(world.model.normalized()[1]).length, 2, 'and both calls are answered');
  t.ok(texts.includes('Step 1/40: Looking for the buy button'), 'the narration is shown with the step count');
  t.eq(texts[0], 'Step 1/40: …', 'the first overlay line has no detail yet');
});

scenario('a ten-page collection loses page one', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  const tab = world.addTab({ url: 'https://list.test/page/0' });
  tab.page.on.readPage = (params, ctx) => ({ success: true, text: 'MARKER-' + ctx.tab.url.split('/').pop() + ' rows', charCount: 20 });
  for (let page = 1; page <= 10; page += 1) world.model.push(turn('', [call('navigate', { url: 'https://list.test/page/' + page }), call('read_page', {})]));
  world.model.push(turn('', [call('complete_task', { summary: 'collected' })]));
  const id = world.startLegacy({});
  await world.run();
  const last = bodyText(world, 10);
  t.eq(last.includes('MARKER-1 rows'), false, 'page one is no longer in the request');
  t.ok(last.includes('MARKER-10 rows'), 'page ten is');
  t.ok(last.includes('Earlier automation context:') && last.includes('Earlier turns omitted'), 'older turns are replaced by a short summary');
  const summary = world.model.normalized()[10].turns.find((x) => x.text.startsWith('Earlier automation context:')).text.split('\n');
  t.eq([summary.length, /^Earlier turns omitted \d+ message\(s\)\.$/.test(summary[1])], [10, true], 'the summary is a heading, a count and the last eight omitted messages, one line each');
  const final = world.model.normalized()[10];
  t.eq(final.turns.length, 16, 'the summary plus the last five steps: a 12-message window widened to whole steps');
  t.eq(only(t, world, id).outcome, 'success', 'the run still ends as success');
});

scenario('a screenshot is sent once and then dropped', { wires: ['xai', 'anthropic'], cdp: () => ({ success: true, image_data: 'QUJDRA==', mime_type: 'image/png', metadata: { capture_id: 'cap_1', byte_length: 4, output_width: 8, output_height: 6 } }) }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('capture_screenshot', {})]), turn('', [click('#x')]), turn('', [call('complete_task', { summary: 'done' })]));
  world.startLegacy({});
  await world.run();
  t.eq(world.cdpCalls.map((c) => c.tool), ['cdpCaptureScreenshot'], 'the CDP handler got { tool, params } and the tab id');
  const [, second, third] = world.model.normalized();
  t.eq(second.turns.reduce((n, x) => n + x.images, 0), 1, 'the next request carries the image');
  t.eq(third.turns.reduce((n, x) => n + x.images, 0), 0, 'the one after does not');
  t.eq(bodyText(world, 2).includes('QUJDRA=='), false, 'no image bytes stay in history');
  t.ok(bodyText(world, 2).includes('delivered_to_model'), 'the result records the delivery');
});

scenario('the terminal result is written to the conversation log', {}, async (t, world) => {
  world.addTab();
  world.setGlobal('fsbPersistTerminalMessageToConversation', world.cut('fsbPersistTerminalMessageToConversation'));
  world.model.push(turn('', [call('complete_task', { summary: 'All done' })]));
  const id = world.startLegacy({ conversationId: 'conv_1' });
  await world.run();
  const log = world.chrome.storage.local.data.fsbConversationMessages.byConv.conv_1.messages;
  t.eq(log.map((m) => [m.role, m.content, m.sessionId, m.terminal]), [['assistant', 'All done', id, true]], 'one terminal assistant message');
});

scenario('a follow-up run starts with no memory of the previous one', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  world.addTab();
  world.setGlobal('fsbPersistTerminalMessageToConversation', world.cut('fsbPersistTerminalMessageToConversation'));
  // The side panel writes the user's message to this log; the loop writes the result.
  await world.chrome.storage.local.set({ fsbConversationMessages: { v: 1, byConv: { conv_2: { v: 1, messages: [{ role: 'user', content: 'Find the cheapest flight to Lisbon', timestamp: 1, kind: 'text' }] } }, lru: ['conv_2'] } });
  world.model.push(turn('', [call('complete_task', { summary: 'The cheapest flight is 230 dollars' })]));
  world.startLegacy({ task: 'Find the cheapest flight to Lisbon', conversationId: 'conv_2' });
  await world.run();
  t.eq(world.chrome.storage.local.data.fsbConversationMessages.byConv.conv_2.messages.map((m) => m.content), ['Find the cheapest flight to Lisbon', 'The cheapest flight is 230 dollars'], 'the log holds the earlier task and its result');
  world.model.push(turn('', [call('complete_task', { summary: 'Booked' })]));
  world.startLegacy({ task: 'Book that one', conversationId: 'conv_2', sessionId: 'session_follow_up' });
  await world.run();
  const followUp = bodyText(world, 1);
  t.eq(followUp.includes('Lisbon') || followUp.includes('230 dollars'), false, 'neither the earlier task nor its result is in the request');
});

scenario('the harness builds the session and the loop options that background.js builds', { wires: ['xai'] }, async (t, world) => {
  const background = H.readExtension('background.js');
  // Top-level keys of an object literal in handleStartAutomation, read from the source.
  const keysAt = (start) => background.slice(start, background.indexOf('\n    }', start)).split('\n').slice(1)
    .map((line) => (line.match(/^ {6}([A-Za-z_]+)\s*[:,]/) || line.match(/^ {6}([A-Za-z_]+)$/) || [])[1]).filter(Boolean).sort();
  world.addTab();
  const id = world.newSession({});
  t.eq(Object.keys(world.activeSessions.get(id)).sort(), keysAt(background.indexOf('const sessionData = {')), 'session fields');
  const named = background.indexOf('const loopOptions = {');
  t.eq(Object.keys(world.loopOptions(id)).sort(), keysAt(named >= 0 ? named : background.lastIndexOf('runAgentLoop(sessionId, {')), 'loop options');
  world.activeSessions.delete(id);
});

// ---- scenarios: limits and errors -----------------------------------------
scenario('the step limit stops one model call early', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [click('#one')]), turn('', [click('#two')]));
  const id = world.startLegacy({ maxIterations: 3 });
  await world.run();
  t.eq(world.model.requests.length, 2, 'a limit of 3 allows 2 model calls');
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.partial, end.stopped], ['stopped', 'iteration_limit_exceeded', true, true], 'stopped, shown as a partial result');
  t.eq(end.result, 'Automation stopped: Session iteration count (3) reached limit (3). Stopping automation.', 'the text is the harness message, not a report');
  t.eq(world.overlayEnds[0].reason, 'safety', 'overlay ended for safety');
});

scenario('the time limit is checked only between steps', { tag: EXPECTED_TO_CHANGE, local: { timeLimit: 1 } }, async (t, world) => {
  world.addTab();
  const startedAt = world.clock.now();
  world.model.push(after(25000, turn('', [click('#a')])), after(25000, turn('', [click('#b')])), after(25000, turn('', [click('#c')])));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.partial], ['stopped', 'time_limit_exceeded', true], 'stopped at the time limit');
  t.eq(end.result, 'Automation stopped: Session duration (1 min) exceeded limit (1 min). Stopping automation.', 'harness text');
  t.ok(end.at - startedAt > 75000, 'a one-minute limit let the run reach ' + Math.round((end.at - startedAt) / 1000) + ' s');
});

scenario('a 429 is retried every five seconds with no retry cap', { tag: EXPECTED_TO_CHANGE, stepErrors: 5 }, async (t, world) => {
  world.addTab();
  for (let i = 0; i < 5; i += 1) world.model.push(fail(429, 'rate limited'));
  const id = world.startLegacy({ maxIterations: 6 });
  await world.run();
  const times = world.model.requests.map((r) => r.at);
  t.eq(times.slice(1).map((at, i) => at - times[i]), [5000, 5000, 5000, 5000], 'five-second spacing');
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason], ['stopped', 'iteration_limit_exceeded'], 'only the step limit ends it');
  t.eq(/rate/i.test(end.result), false, 'the user is never told about the rate limit');
});

scenario('a 401 or a 403 ends with the API key message', { stepErrors: 2 }, async (t, world) => {
  world.addTab();
  world.model.push(fail(401, 'invalid key'));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.action, end.error], ['automationError', 'API key invalid or expired. Please check your API key in settings.'], 'key error');
  world.model.push(fail(403, 'forbidden'));
  const second = world.startLegacy({ sessionId: 'session_403' });
  await world.run();
  t.eq([world.model.requests.length, only(t, world, second).error], [2, 'API key invalid or expired. Please check your API key in settings.'], 'a 403 is terminal too, with no retry');
});

scenario('a 400 ends with the provider detail', { stepErrors: 1 }, async (t, world) => {
  world.addTab();
  world.model.push(fail(400, 'tools.3.name: invalid'));
  const id = world.startLegacy({});
  await world.run();
  t.eq(only(t, world, id).error, 'API rejected request (400): ' + world.provider + ' provider failed with 400: tools.3.name: invalid', 'bad request error');
});

scenario('a network error is retried once after two seconds', { stepErrors: 3 }, async (t, world) => {
  world.addTab();
  world.model.push(fail(), turn('', [call('complete_task', { summary: 'recovered' })]));
  const id = world.startLegacy({});
  await world.run();
  t.eq(world.model.requests[1].at - world.model.requests[0].at, 2000, 'two-second wait');
  t.eq(only(t, world, id).result, 'recovered', 'the retry carried on');
  world.model.push(fail(), fail());
  const second = world.startLegacy({ sessionId: 'session_twice' });
  await world.run();
  t.eq(only(t, world, second).error, 'API call failed: Failed to fetch', 'a second failure on the same step is terminal');
});

// ---- scenarios: the four stuck stops --------------------------------------
scenario('stuck stop 1: five identical clicks that all worked', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  const tab = world.addTab();
  for (let i = 0; i < 5; i += 1) world.model.push(turn('', [click('#next')]));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.partial], ['stopped', 'stuck_action_repetition', true], 'force-stopped for repetition');
  t.eq(world.actions(tab.id).length, 5, 'all five clicks ran and reported success');
  const hints = world.model.normalized()[4].turns.filter((x) => /stuck_action_repetition/.test(x.text)).map((x) => x.text.split(' ')[0]);
  t.eq(hints, ['WARNING', 'CRITICAL'], 'a warning at three and a critical note at four');
});

scenario('stuck stop 2: twelve working clicks across three buttons', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  world.addTab();
  for (let i = 0; i < 12; i += 1) world.model.push(turn('', [click(['#a', '#b', '#c'][i % 3])]));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason], ['stopped', 'stuck_no_goal_progress'], 'force-stopped for no goal progress');
  t.eq(world.model.requests.length, 12, 'stopped after the twelfth step');
});

scenario('stuck stop 3: seven reads in a row', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  world.addTab();
  for (let i = 0; i < 7; i += 1) world.model.push(turn('', [call('read_page', {})]));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason], ['stopped', 'stuck_dom_hash'], 'force-stopped for no page change');
  t.ok(/AUTOMATION FORCE-STOPPED: Repeating the same actions on the same elements for 5 consecutive checks/.test(end.result), 'the result text is the harness hint');
});

scenario('stuck stop 4: the sixth click on one target among other work', { tag: EXPECTED_TO_CHANGE }, async (t, world) => {
  world.addTab();
  for (let i = 0; i < 11; i += 1) world.model.push(turn('', [i % 2 === 0 ? click('#add') : call('type_text', { selector: '#f' + i, text: 'v' + i })]));
  const id = world.startLegacy({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason], ['stopped', 'meta_cognitive_loop_break'], 'force-stopped by the attempt counter');
  t.eq(world.model.requests.length, 11, 'stopped after the eleventh step');
  t.ok(world.model.normalized()[10].turns.some((x) => /SYSTEM ATTEMPT-LOG/.test(x.text)), 'an attempt-log note came first');
});

// ---- runner ----------------------------------------------------------------
async function runOne(s, loader, provider) {
  const failures = [];
  const t = {
    ok: (condition, message) => { if (!condition) failures.push(message); },
    eq: (actual, expected, message) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push(message + ' (expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual) + ')'); }
  };
  const modelName = s.model !== undefined ? s.model : 'test-model-1';
  let world = null;
  try {
    world = H.createWorld({ loader, provider, model: modelName, local: s.local, cdp: s.cdp, globals: s.globals ? s.globals() : undefined, overrides: fault });
    world.modelName = modelName;
    stray = failures;
    await s.run(t, world);
    for (const problem of world.problems()) failures.push('scripted model: ' + problem);
    // The loop catches whatever a step throws and treats it as a network error.
    // Only scenarios that script a provider error expect that to happen.
    const stepErrors = world.console.filter((entry) => entry.text.includes('[AgentLoop] Iteration error')).length;
    if (stepErrors !== (s.stepErrors || 0)) failures.push('the loop caught ' + stepErrors + ' error(s) inside a step, expected ' + (s.stepErrors || 0) + ': ' + world.console.filter((entry) => entry.text.includes('Iteration error')).map((entry) => entry.text.slice(0, 160)).join(' | '));
  } catch (error) {
    failures.push('threw: ' + (error && error.stack ? error.stack.split('\n').slice(0, 3).join(' | ') : error));
  } finally {
    if (world) world.dispose();
  }
  return failures;
}

// An error thrown outside the loop's own try blocks surfaces here. It fails
// the scenario that was running instead of ending the whole suite.
let stray = null;
for (const event of ['unhandledRejection', 'uncaughtException']) {
  process.on(event, (error) => {
    const text = event + ': ' + (error && error.stack ? error.stack.split('\n').slice(0, 3).join(' | ') : error);
    if (stray) stray.push(text); else { process.stderr.write(text + '\n'); process.exit(1); }
  });
}

(async () => {
  let passed = 0;
  let failed = 0;
  for (const s of scenarios) {
    for (const loader of loaders) {
      for (const provider of s.wires) {
        const failures = await runOne(s, loader, provider);
        const label = '[' + loader + '/' + provider + '] ' + s.name + (s.tag ? ' (' + s.tag + ')' : '');
        if (failures.length === 0) { passed += 1; process.stdout.write('  PASS: ' + label + '\n'); } else { failed += 1; process.stdout.write('  FAIL: ' + label + '\n' + failures.map((f) => '        ' + f + '\n').join('')); }
      }
    }
  }
  const tagged = scenarios.filter((s) => s.tag === EXPECTED_TO_CHANGE).length;
  process.stdout.write('\n=== Results: ' + passed + ' passed, ' + failed + ' failed (' + scenarios.length + ' scenarios, ' + tagged + ' tagged "' + EXPECTED_TO_CHANGE + '", loaders: ' + loaders.join(', ') + ') ===\n');
  process.exit(failed === 0 ? 0 : 1);
})();
