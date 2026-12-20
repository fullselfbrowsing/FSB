'use strict';

/**
 * End-to-end scenarios for the next agent loop (extension/ai/agent-loop-next.js
 * and its three modules), run against a scripted model with
 * tests/fixtures/loop-harness.js.
 *
 * Every scenario runs under both loaders (a service-worker-style realm and
 * CommonJS), both drivers (one async chain, one timer per step) and, unless it
 * says otherwise, the three wire shapes. After each scenario a set of
 * invariants is checked on everything the run sent.
 *
 * FSB_LOADER=worker|require and FSB_DRIVER=chain|timer narrow the run.
 * FSB_NEXT_FAULT is set by tests/tools/agent-loop-next-faults.js.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('./fixtures/loop-harness.js');
const { turn, say, call, fail, hang, after } = H;

const ALL_WIRES = ['xai', 'anthropic', 'gemini'];
const NEW_FILES = ['ai/agent-loop-next.js', 'ai/loop-context.js', 'ai/loop-provider.js', 'ai/loop-tools.js'];
const loaders = process.env.FSB_LOADER ? [process.env.FSB_LOADER] : H.LOADERS;
const drivers = process.env.FSB_DRIVER ? [process.env.FSB_DRIVER] : ['chain', 'timer'];
const fault = process.env.FSB_NEXT_FAULT ? require('./tools/agent-loop-next-faults.js').overridesFor(process.env.FSB_NEXT_FAULT) : null;
const scenarios = [];

function scenario(name, options, run) {
  scenarios.push(Object.assign({ name, wires: ALL_WIRES, run }, options));
}

// ---- reading what the run sent --------------------------------------------
const click = (selector) => call('click', { selector });
const done = (summary) => turn('', [call('complete_task', { summary: summary || 'done' })]);
const STOPS = { cut: { xai: 'length', anthropic: 'max_tokens', gemini: 'MAX_TOKENS' }, refuse: { xai: 'content_filter', anthropic: 'refusal', gemini: 'SAFETY' } };
const TRIM_NOTE = 'to fit the context window';   // in every trim note, whether results were shortened or steps removed

function resultText(world, result) {
  return world.provider === 'gemini' ? JSON.parse(result.content).result : result.content;
}
// The results that answer the last assistant turn of request `index`, as text.
function answers(world, index) {
  const turns = world.model.normalized()[index].turns;
  let from = turns.length;
  while (from > 0 && turns[from - 1].role !== 'assistant') from -= 1;
  return turns.slice(from).reduce((all, t) => all.concat(t.results), []).map((r) => resultText(world, r));
}
// Everything said in user turns of request `index`: the task, notes, send-backs.
function said(world, index) {
  return world.model.normalized()[index].turns.filter((t) => t.role === 'user').map((t) => t.text).join('\n');
}
function sent(world, index) {
  return JSON.stringify(world.model.requests[index].body);
}
function only(t, world, sessionId) {
  const terminals = world.terminals(sessionId);
  t.eq(terminals.length, 1, 'exactly one terminal message');
  return terminals[0] || {};
}
const started = (world) => (world.logs.find((entry) => entry.args[0] === 'Next loop started') || { args: [null, {}] }).args[1];
const wouldStops = (world) => world.logs.filter((entry) => entry.args[0] === 'would_stop').map((entry) => entry.args[1].counter + ':' + entry.args[1].count);
const smallWindow = (world, tokens) => ({ [world.provider + ':test']: { result: { ok: true, models: [{ id: world.modelName, contextWindow: tokens }] }, expiresAt: 9e15 } });

// What the page script answers, in its own shapes (extension/content/actions.js).
const PAGE = {
  noEffect: () => ({ success: false, outcome: 'unknown', mayHaveExecuted: true, hadEffect: false, error: 'Click was dispatched but its effect could not be confirmed. Inspect the page before retrying.' }),
  notFound: () => ({ success: false, action: 'click', error: 'Element not found and no coordinates available for fallback', reason: 'Element not found and no coordinates available for fallback', suggestions: ['Use elements from the current snapshot.'], elementSnapshot: null }),
  typeNoEffect: () => ({ success: false, action: 'type', error: 'Type action had no effect with any available selector', reason: 'Type action had no effect with any available selector', hadEffect: false, selectorsTriad: 1 })
};

// ---- invariants, checked after every scenario ------------------------------
function flatten(provider, body) {
  const bare = (block) => { const copy = Object.assign({}, block); delete copy.cache_control; return copy; };
  if (provider === 'anthropic') {
    return body.messages.reduce((all, m) => all.concat((typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content).map((b) => JSON.stringify([m.role, bare(b)]))), []);
  }
  if (provider === 'gemini') return body.contents.reduce((all, c) => all.concat(c.parts.filter((p) => !p.inlineData).map((p) => JSON.stringify([c.role, p]))), []);
  return body.messages.filter((m) => m.role !== 'system' && !(Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'))).map((m) => JSON.stringify(m));
}
const occurrences = (text, needle) => text.split(needle).length - 1;

function invariants(t, world, s) {
  const checks = Object.assign({ terminals: true, shape: true, prefix: true, system: true }, s.checks);
  if (checks.terminals) for (const id of world.sessions) t.eq(world.terminals(id).length, 1, 'invariant: exactly one terminal message for ' + id);
  for (const message of world.terminals()) t.ok(!/^stuck/.test(String(message.reason || '')), 'invariant: no ending reason starts with "stuck" (got ' + message.reason + ')');
  for (const problem of world.problems()) t.ok(false, 'invariant: scripted model: ' + problem);
  for (const entry of world.logs) if (entry.args[0] === 'Next loop failed') t.ok(false, 'invariant: the loop hit an internal error: ' + JSON.stringify(entry.args[1]).slice(0, 300));
  t.eq(Object.keys(world.chrome.storage.session.data).filter((key) => key.indexOf('fsb_run_') === 0), [], 'invariant: no run marker is left behind');
  t.ok(JSON.stringify([world.chrome.storage.local.data, world.chrome.storage.session.data]).indexOf('QUJDRA') < 0, 'invariant: no image bytes in storage');
  if (!checks.shape) return;
  const normalized = world.model.normalized();
  const previous = {};
  world.model.requests.forEach((request, index) => {
    const turns = normalized[index].turns;
    const label = 'invariant: request ' + (index + 1) + ': ';
    t.ok(turns.length > 0 && turns[0].role === 'user' && /^Task: /.test(turns[0].text), label + 'the first message after the system prompt is the user\'s task');
    if (checks.system) t.eq(normalized[index].system, normalized[0].system, label + 'the system prompt never changes');
    for (let i = 0; i < turns.length; i += 1) {
      if (turns[i].role !== 'assistant') continue;
      let next = i + 1;
      let results = [];
      while (next < turns.length && turns[next].role !== 'assistant') { results = results.concat(turns[next].results); next += 1; }
      const key = world.provider === 'gemini' ? 'name' : 'id';
      t.eq(results.map((r) => r[key]), turns[i].calls.map((c) => c[key]), label + 'every call has its result, in order');
    }
    if (world.provider === 'gemini') {
      // A turn of function responses holds nothing else (a screenshot aside), and no two neighbours are the same kind.
      const kinds = request.body.contents.map((c) => (c.role === 'model' ? 'model' : (c.parts.some((p) => p.functionResponse) ? 'responses' : 'text')));
      t.ok(kinds.every((kind, i) => i === 0 || kind !== kinds[i - 1]), label + 'no two neighbouring Gemini turns are the same kind (' + kinds.join(',') + ')');
      t.ok(request.body.contents.every((c) => !c.parts.some((p) => p.functionResponse) || c.parts.every((p) => p.functionResponse || p.inlineData)), label + 'a Gemini turn of function responses holds only those');
    }
    const flat = flatten(world.provider, request.body);
    const before = previous[turns[0].text];
    previous[turns[0].text] = flat;
    if (!checks.prefix || !before) return;
    // A trim rewrites history once. One that removes steps can take older trim notes with them, so a note among the newest entries counts too.
    if (occurrences(flat.join('\n'), TRIM_NOTE) > occurrences(before.join('\n'), TRIM_NOTE) || flat.slice(-3).some((entry) => entry.includes(TRIM_NOTE))) return;
    t.ok(before.length <= flat.length && before.every((entry, i) => entry === flat[i]), label + 'it extends the previous request');
  });
}

// ---- endings ----------------------------------------------------------------
scenario('a click then complete_task ends as success', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://shop.test/cart' });
  world.model.push(turn('Clicking buy', [click('#buy')]), done('Bought it'));
  const id = world.go({ task: 'Buy the thing', tabId: tab.id });
  await world.run();
  const end = only(t, world, id);
  t.eq([end.action, end.outcome, end.reason, end.result], ['automationComplete', 'success', 'complete_task', 'Bought it'], 'outcome, reason and result');
  t.eq([end.partial, end.stopped, end.error, end.tabId, end.task], [false, false, null, tab.id, 'Buy the thing'], 'the rest of the terminal message');
  t.eq(world.actions(tab.id), ['click'], 'one click reached the page');
  t.eq(answers(world, 1)[0].split('\n')[0], 'ok · page changed', 'the model is told what the click did');
  t.eq(world.usage.length, 2, 'usage tracked once per model call');
  t.eq([world.activeSessions.has(id), world.cleanups.length, world.cleanups[0].at - end.at], [false, 1, 900], 'cleanup once, 900 ms after the terminal message');
  t.ok(world.keepAliveStarts >= 1, 'keep-alive requested');
  // What session history, get_task_status and the heartbeat read.
  const saved = (world.logs.find((entry) => entry.level === 'saveSession') || { args: [] }).args;
  t.eq([saved[0], saved[1] && saved[1].status, saved[1] && saved[1].outcome, saved[1] && saved[1].iterationCount, saved[1] && saved[1].totalInputTokens, saved[1] && saved[1].totalOutputTokens], [id, 'completed', 'success', 2, 2003, 100], 'the saved session has the outcome and the usage');
  t.ok(saved[1] && saved[1].totalCost > 0, 'and a cost');
  t.eq(saved[1] && saved[1].actionHistory.map((a) => [a.tool, a.result.success, a.result.hadEffect, a.iteration]), [['click', true, true, 1]], 'and the action, as it was classified');
  t.eq(world.logs.find((entry) => entry.level === 'logSessionEnd').args.slice(0, 3), [id, 'completed', 1], 'the session end is logged');
  t.eq(world.persisted.map((entry) => entry.status), ['completed'], 'the final status is persisted');
});

scenario('partial_task and fail_task end as partial and error', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('partial_task', { summary: 'Filled the form', blocker: 'Captcha', next_step: 'Solve it', reason: 'blocked' })]));
  const first = world.go({});
  await world.run();
  const partial = only(t, world, first);
  t.eq([partial.action, partial.outcome, partial.reason, partial.partial, partial.stopped], ['automationComplete', 'partial', 'blocked', true, false], 'partial outcome');
  t.eq(partial.result, 'Filled the form\n\nBlocker: Captcha\n\nNext step: Solve it', 'summary, blocker and next step');
  world.model.push(turn('', [call('fail_task', { reason: 'The site is down' })]));
  const second = world.go({ sessionId: 'session_fail', task: 'Another task' });
  await world.run();
  const failed = only(t, world, second);
  t.eq([failed.action, failed.outcome, failed.reason, failed.error], ['automationError', 'error', 'fail_task', 'The site is down'], 'error outcome');
  t.eq(world.logs.filter((entry) => entry.level === 'saveSession').map((entry) => [entry.args[1].status, entry.args[1].outcome]), [['partial', 'partial'], ['error', 'failure']], 'both are saved with their own status');
});

scenario('a text-only reply does not end the run', {}, async (t, world) => {
  world.addTab();
  world.model.push(say('I think the page is probably fine.'), done('Checked the page'));
  const id = world.go({});
  await world.run();
  t.eq(world.model.requests.length, 2, 'the model is asked again');
  t.ok(/that reply had no tool call, so nothing happened/.test(said(world, 1)), 'with a note saying why');
  t.ok(sent(world, 1).includes('I think the page is probably fine.'), 'and its own words kept in the history');
  // The reply just before the closing call is kept for it when it is the longer text (keepAnswer).
  t.eq(only(t, world, id).result, 'Checked the page\n\nI think the page is probably fine.', 'the run ends on the explicit claim, with what the model wrote just before it');
});

scenario('an empty reply is sent back, not shown as a result', {}, async (t, world) => {
  world.addTab();
  world.model.push(say(''), done('Really done'));
  const id = world.go({});
  await world.run();
  t.ok(/that reply was empty/.test(said(world, 1)), 'a note says the reply was empty');
  t.eq(world.model.normalized()[1].turns.filter((x) => x.role === 'assistant').length, 0, 'no empty assistant turn is stored');
  t.eq(only(t, world, id).result, 'Really done', 'the run ends on the explicit claim');
});

scenario('a reply cut off at the output limit runs none of its calls', {}, async (t, world) => {
  const tab = world.addTab();
  world.model.push(turn('', [click('#a'), click('#b')], { stop: STOPS.cut[world.provider] }), done());
  world.go({});
  await world.run();
  t.eq(world.actions(tab.id), [], 'nothing reached the page');
  t.eq(answers(world, 1).map((text) => /^skipped: this reply was cut off/.test(text)), [true, true], 'both calls are answered as skipped');
});

scenario('a completion claim beside a failed click is not accepted', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = PAGE.notFound;
  world.model.push(turn('', [click('#submit'), call('complete_task', { summary: 'Form submitted' })]), turn('', [call('fail_task', { reason: 'The submit button is missing' })]));
  const id = world.go({});
  await world.run();
  const [clicked, claimed] = answers(world, 1);
  t.ok(/^error: Element not found/.test(clicked), 'the click is reported as failed');
  t.ok(/hint: Use elements from the current snapshot/.test(clicked), 'with the page\'s own hint');
  t.ok(/^skipped: an earlier call in this reply did not succeed/.test(claimed), 'the claim is skipped');
  if (world.provider === 'anthropic') t.eq(world.model.requests[1].body.messages.slice(-1)[0].content.map((block) => block.is_error), [true, true], 'both results are marked as errors');
  t.eq(only(t, world, id).outcome, 'error', 'the run ends the way the model then decides');
});

scenario('a failure before the first step still sends a terminal message', { wires: ['lmstudio'], model: '' }, async (t, world) => {
  world.addTab();
  const id = world.go({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.action, end.error], ['automationError', 'LM Studio model not configured. Select a discovered model in Settings.'], 'the reason reaches the user');
  t.eq(world.activeSessions.has(id), false, 'the session is cleaned up');
});

scenario('a refusal ends the run as an error', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('I can\'t help with that.', [], { stop: STOPS.refuse[world.provider] }));
  const id = world.go({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason], ['error', 'model_refused'], 'ended as model_refused');
  t.ok(/declined to continue/.test(end.error) && /I can't help with that/.test(end.error), 'the text says so and quotes the model');
});

// ---- sent, no change seen ---------------------------------------------------
const SHOT_LATER = () => ({ success: true, image_data: 'QUJDRA==', mime_type: 'image/png', metadata: { capture_id: 'cap_debt', byte_length: 4, output_width: 8, output_height: 6 } });
scenario('after "sent, no change seen" a claim waits for a read', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = PAGE.noEffect;
  world.model.push(turn('', [click('#save')]), done('Saved'), turn('', [call('read_page', {})]), done('Saved, the page shows it'));
  const id = world.go({});
  await world.run();
  t.eq(answers(world, 1)[0].split('\n')[0], 'sent · no change seen', 'the click is reported as sent');
  t.ok(/^not accepted yet: "Clicking #save" was sent and its effect was not seen\. Read the page/.test(answers(world, 2)[0]), 'the first claim is held');
  t.eq(answers(world, 3)[0].split('\n')[0], 'ok', 'the read goes through');
  t.eq(only(t, world, id).result, 'Saved, the page shows it', 'the claim after the read is accepted');
});

scenario('a read and a claim sent together: the read counts, the claim is asked for again', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = PAGE.noEffect;
  world.model.push(turn('', [click('#save')]), turn('', [call('read_page', {}), call('complete_task', { summary: 'Saved' })]), done('Saved, confirmed'));
  const id = world.go({});
  await world.run();
  const [read, claim] = answers(world, 2);
  t.eq(read.split('\n')[0], 'ok', 'the read ran');
  t.ok(/^not accepted yet: this claim was written before you saw the result of the read/.test(claim), 'the claim is asked for again');
  t.eq([world.model.requests.length, only(t, world, id).result], [3, 'Saved, confirmed'], 'one more model call, then accepted');
});

// Found live: the model quoted the page's refusal in its summary and still called complete_task.
scenario('a claim whose summary reports a refusal is asked about once', {}, async (t, world) => {
  world.addTab();
  world.model.push(done('Applied WINTER25. The page said: That coupon code is not valid. The total is still $48.00.'),
    turn('', [call('partial_task', { summary: 'WINTER25 was refused: That coupon code is not valid. The total is still $48.00.', blocker: 'The page does not accept the code' })]));
  const refused = world.go({});
  await world.run();
  t.ok(/^not accepted yet: your summary says "not valid"\. If the page refused any part of the task, the task is not done/.test(answers(world, 1)[0]), 'the claim is held, quoting its words');
  const end = only(t, world, refused);
  t.eq([end.outcome, end.partial, /was refused/.test(end.result)], ['partial', true, true], 'the run ends partial with the model\'s report');
  world.model.push(done('Deleted the three invalid rows.'), done('Deleted the three invalid rows.'));
  const again = world.go({ sessionId: 'session_rows', task: 'Delete the invalid rows' });
  await world.run();
  t.ok(/^not accepted yet: your summary says "invalid"/.test(answers(world, 3)[0]), 'a summary that only sounds like a refusal is asked about too');
  t.eq([world.model.requests.length, only(t, world, again).outcome, only(t, world, again).result], [4, 'success', 'Deleted the three invalid rows.'], 'the second claim is accepted: one call more');
});

scenario('"sent, no change seen" halts the rest of the reply', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = (params) => (params.selector === '#first' ? PAGE.noEffect() : { success: true, hadEffect: true });
  world.model.push(turn('', [click('#first'), click('#second')]), turn('', [call('partial_task', { summary: 'Clicked first', blocker: 'No visible effect' })]));
  const id = world.go({});
  await world.run();
  t.eq(tab.page.log.map((entry) => entry.params.selector), ['#first'], 'the second click never ran');
  t.ok(/^skipped:/.test(answers(world, 1)[1]), 'and is answered as skipped');
  t.eq(only(t, world, id).outcome, 'partial', 'partial_task is accepted without a read');
});

scenario('a call that never answers is reported as delivery unknown', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = () => new Promise(() => {});
  world.model.push(turn('', [click('#slow')]), done('Done anyway'), turn('', [call('get_page_snapshot', {})]), done('Done, seen'));
  const startedAt = world.clock.now();
  const id = world.go({});
  await world.run();
  t.ok(/^error: delivery unknown\nNo answer came back in time\./.test(answers(world, 1)[0]), 'reported as delivery unknown');
  t.eq(world.model.requests[1].at - startedAt, 150000, 'after the per-call cap of 150 s');
  t.ok(/^not accepted yet/.test(answers(world, 2)[0]), 'a claim right after it is held');
  t.eq(only(t, world, id).result, 'Done, seen', 'a snapshot settles it');
});

scenario('a screenshot does not settle "sent, no change seen"', { cdp: SHOT_LATER }, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = PAGE.noEffect;
  world.model.push(turn('', [click('#save')]), turn('', [call('capture_screenshot', {})]), done('Saved'), turn('', [call('read_page', {})]), done('Saved, read'));
  const id = world.go({});
  await world.run();
  t.ok(/^not accepted yet/.test(answers(world, 3)[0]), 'a claim after only a screenshot is still held');
  t.eq(only(t, world, id).result, 'Saved, read', 'a read settles it');
});

scenario('a completion claim with broken arguments is not accepted', { wires: ['xai'] }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [{ name: 'complete_task', args: {}, rawArguments: '{"summary": "All do' }]), done('All done'));
  const id = world.go({});
  await world.run();
  t.ok(/^error: the arguments were not valid JSON/.test(answers(world, 1)[0]), 'it is answered as an error');
  t.eq([world.model.requests.length, only(t, world, id).result], [2, 'All done'], 'and the run ends on the next, complete claim');
});

// ---- counters: notes, never a stop -----------------------------------------
scenario('failed actions add notes at 3, 5 and 8 and never stop the run', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = PAGE.notFound;
  for (let i = 1; i <= 9; i += 1) world.model.push(turn('', [click('#try-' + i)]));
  world.model.push(turn('', [call('fail_task', { reason: 'Nothing here can be clicked' })]));
  const id = world.go({});
  await world.run();
  const noted = [];
  for (let i = 1; i <= 9; i += 1) if (/Note: the last \d+ actions failed/.test(said(world, i).split('\n').pop())) noted.push(i);
  t.eq(noted, [3, 5, 8], 'a note after the third, fifth and eighth failure');
  t.ok(/Note: the last 8 actions failed.*very unlikely to work now/.test(said(world, 8)), 'the last note is the strongest');
  t.eq(wouldStops(world), ['failures:8'], 'what the old stop would have done is logged once');
  t.eq([world.actions(tab.id).length, only(t, world, id).reason], [9, 'fail_task'], 'the run went on until the model ended it');
});

scenario('"sent" does not add to the failure streak; "not delivered" does', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = PAGE.noEffect;
  for (let i = 1; i <= 8; i += 1) world.model.push(turn('', [click('#sent-' + i)]));
  world.model.push(turn('', [call('fail_task', { reason: 'Nothing has an effect' })]));
  world.go({});
  await world.run();
  t.eq(/Note: the last/.test(said(world, 8)), false, 'eight sends with no visible effect: no failure note');
  t.eq(wouldStops(world), [], 'and nothing logged');
  const deaf = world.addTab({ id: 9, url: 'https://deaf.test/' });
  deaf.page.receiver = false;
  for (let i = 1; i <= 3; i += 1) world.model.push(turn('', [click('#gone-' + i)]));
  world.model.push(turn('', [call('fail_task', { reason: 'The page does not respond' })]));
  world.go({ sessionId: 'session_deaf', task: 'Second', tabId: 9 });
  await world.run();
  t.ok(/Note: the last 3 actions failed/.test(said(world, 12)), 'three calls that never reached the page: a failure note');
});

scenario('a success ends the failure streak', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = (params) => (params.selector === '#good' ? { success: true, hadEffect: true, verification: { changes: { classChanged: true } } } : PAGE.notFound());
  world.model.push(turn('', [click('#a')]), turn('', [click('#b')]), turn('', [click('#good')]), turn('', [click('#c')]), turn('', [click('#d')]), done());
  world.go({});
  await world.run();
  t.eq(/Note: the last/.test(said(world, 5)), false, 'two failures, a success, two failures: no note');
  t.eq(wouldStops(world), [], 'nothing logged');
});

scenario('the same action without effect is counted per page address', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://app.test/a' });
  tab.page.on.click = PAGE.noEffect;
  for (let i = 0; i < 3; i += 1) world.model.push(turn('', [click('#next')]));
  world.model.push(turn('', [call('navigate', { url: 'https://app.test/b' })]), turn('', [click('#next')]), turn('', [click('#next')]), turn('', [call('partial_task', { summary: 'Tried next', blocker: 'No effect' })]));
  world.go({});
  await world.run();
  t.ok(/Note: "Clicking #next" has now been sent 3 times on this page without a confirmed effect/.test(said(world, 3)), 'a note at the third send');
  t.eq(/has now been sent/.test(said(world, 2)), false, 'none at the second');
  t.eq(/has now been sent/.test(said(world, 6).split('address: https://app.test/b')[1]), false, 'two more sends on a new address are a count of two, not five');
});

scenario('a confirmed effect clears the count for that action', {}, async (t, world) => {
  const tab = world.addTab();
  let n = 0;
  tab.page.on.click = () => { n += 1; return n === 3 ? { success: true, hadEffect: true, verification: { changes: { ariaExpandedChanged: true } } } : PAGE.noEffect(); };
  for (let i = 0; i < 4; i += 1) world.model.push(turn('', [click('#menu')]));
  world.model.push(turn('', [call('partial_task', { summary: 'Opened the menu once', blocker: 'It closes again' })]));
  world.go({});
  await world.run();
  t.eq(/has now been sent/.test(said(world, 4)), false, 'sent, sent, changed, sent: no note');
});

scenario('#157: a type_text that keeps failing gets notes and no stop', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.type = PAGE.typeNoEffect;
  for (let i = 0; i < 8; i += 1) world.model.push(turn('', [call('type_text', { selector: '#name', text: 'Ada' })]));
  world.model.push(turn('', [call('partial_task', { summary: 'Opened the form', blocker: 'The name field does not accept text' })]));
  const id = world.go({});
  await world.run();
  t.ok(/^error: Type action had no effect with any available selector/.test(answers(world, 1)[0]), 'reported as a definite failure');
  const noted = [];
  for (let i = 1; i <= 8; i += 1) if (/Note: "Typing #name" has now been sent \d+ times/.test(said(world, i).split('\n').pop())) noted.push(i);
  t.eq(noted, [3, 5, 8], 'notes at 3, 5 and 8');
  t.eq(/has returned the same result/.test(said(world, 8)), false, 'a failing call gets its own notes, not the same-result ones');
  t.eq(wouldStops(world).sort(), ['failures:8', 'repeats:8'], 'both counters log what the old stops would have done');
  t.eq([world.actions(tab.id).length, only(t, world, id).outcome], [8, 'partial'], 'all eight ran and the model ended the run');
});

// Found live: one execute_js went out 770 times with the same answer and drew no note.
scenario('a call that keeps returning the same result gets notes at 3, 5 and 8, then every 8 more, and no stop', {}, async (t, world) => {
  const tab = world.addTab();
  for (let i = 0; i < 17; i += 1) world.model.push(turn('', [call('execute_js', { code: 'return 1' })]));
  world.model.push(turn('', [call('partial_task', { summary: 'Ran the script', blocker: 'Nothing changed' })]));
  const id = world.go({});
  await world.run();
  const noted = [];
  for (let i = 1; i <= 17; i += 1) if (/Note: "Running a script" has returned the same result \d+ times in a row on this page\. Sending it again will not change anything\./.test(((i) => said(world, i).split('\n').pop())(i))) noted.push(i);
  t.eq(noted, [3, 5, 8, 16], 'notes at 3, 5, 8 and 16');
  t.eq(wouldStops(world), ['same_result:8'], 'the eighth logs what a stop would have done');
  t.eq([world.page(tab.id).log.length, only(t, world, id).outcome], [0, 'partial'], 'all seventeen ran (as scripts, not page actions) and the model ended the run');
});

scenario('two calls that take turns are counted apart', {}, async (t, world) => {
  world.addTab();
  for (let i = 0; i < 5; i += 1) world.model.push(turn('', [call('execute_js', { code: i % 2 ? 'return 2' : 'return 1' })]));
  world.model.push(turn('', [call('partial_task', { summary: 'Ran two scripts', blocker: 'Nothing changed' })]));
  world.go({});
  await world.run();
  const noted = [];
  for (let i = 1; i <= 5; i += 1) if (/has returned the same result/.test(said(world, i).split('\n').pop())) noted.push(i);
  t.eq(noted, [5], 'the first script\'s third return is the first note, though every answer read the same');
});

scenario('the same-result count is per address and in a row, and covers reads and a navigation that lands where it was', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://app.test/a' });
  let reads = 0;
  tab.page.on.readPage = () => { reads += 1; return { success: true, text: reads >= 4 ? 'Changed text' : 'Same text' }; };
  tab.page.onNavigate = (moved) => { if (moved.url === 'https://app.test/c') moved.url = 'https://app.test/b'; };   // bounced back, as a sign-in wall does
  const read = () => turn('', [call('read_page', {})]);
  const go = (url) => turn('', [call('navigate', { url })]);
  world.model.push(read(), read(), go('https://app.test/b'), read(), read(), read(), read(), go('https://app.test/c'), go('https://app.test/c'), go('https://app.test/c'));
  world.model.push(turn('', [call('partial_task', { summary: 'Read the page', blocker: 'The page sends me back' })]));
  world.go({});
  await world.run();
  const same = (i) => /has returned the same result/.test(((i) => said(world, i).split('\n').pop())(i));
  t.eq([1, 2, 3, 4, 5, 6].map(same), [false, false, false, false, false, false], 'two reads on one address and one on the next are not three in a row; a new result starts again');
  t.ok(/Note: "Reading the page" has returned the same result 3 times in a row/.test(((i) => said(world, i).split('\n').pop())(7)), 'three of the same read on one address get a note');
  t.eq([same(8), same(9)], [false, false], 'none before the third bounce');
  t.ok(/Note: "Opening a page https:\/\/app\.test\/c" has returned the same result 3 times in a row/.test(((i) => said(world, i).split('\n').pop())(10)), 'a navigation that keeps landing on the same address gets one');
});

// ---- limits -------------------------------------------------------------------
scenario('a step limit of N is exactly N model calls, the last one the report', {}, async (t, world) => {
  const tab = world.addTab();
  world.model.push(turn('', [click('#one')]), turn('', [click('#two')]), say('Clicked one and two. Three was not reached.'));
  const id = world.go({ maxIterations: 3 });
  await world.run();
  t.eq([world.model.requests.length, world.actions(tab.id).length], [3, 2], 'three model calls, two actions');
  t.ok(/The step limit for this run has been reached\. Do not call any more tools/.test(said(world, 2)), 'the third call asks for the report');
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.partial, end.stopped], ['stopped', 'iteration_limit_exceeded', true, true], 'stopped, shown as a partial result');
  t.eq(end.result, 'Clicked one and two. Three was not reached.', 'the result is the model\'s own report');
  t.eq(world.overlayEnds[0].reason, 'safety', 'overlay ended as a harness stop');
});

scenario('a report with no text falls back to a plain summary', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [click('#one')]), turn('', [click('#ignored')]));
  const id = world.go({ maxIterations: 2 });
  await world.run();
  t.eq(world.actions().length, 1, 'tool calls in the report turn are not run');
  t.eq(only(t, world, id).result, 'Stopped at the step limit after 2 steps. The last action was: Clicking #one (ok · page changed). Check the page to see what was finished.', 'fallback text');
});

scenario('a report written as a closing call is kept, the call is not run', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [click('#one')]), turn('', [call('partial_task', { summary: 'Signed-in page not reached.', blocker: 'The account page needs a sign-in.', next_step: 'Sign in, then run it again.' })]));
  const id = world.go({ maxIterations: 2 });
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason], ['stopped', 'iteration_limit_exceeded'], 'still a stop at the limit');
  t.eq(end.result, 'Signed-in page not reached.\nBlocked by: The account page needs a sign-in.\nNext step: Sign in, then run it again.', 'the call\'s own report is the result');
});

scenario('the time limit ends the run inside the limit, with a report', { local: { timeLimit: 1 } }, async (t, world) => {
  world.addTab();
  const startedAt = world.clock.now();
  world.model.push(after(20000, turn('', [click('#a')])), after(20000, turn('', [click('#b')])), hang(), say('Clicked a and b before time ran out.'));
  const id = world.go({});
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.partial, end.result], ['stopped', 'time_limit_exceeded', true, 'Clicked a and b before time ran out.'], 'stopped at the time limit with the model\'s report');
  t.eq(world.model.requests[3].at - startedAt, 45000, 'the report is asked for when the reserve begins');
  t.ok(end.at - startedAt <= 60000, 'the terminal message is inside the one-minute limit');
  t.ok(/The time limit for this run has been reached/.test(said(world, 3)), 'the last call asks for the report');
});

scenario('a tool call still running at the time limit is left', { local: { timeLimit: 1 } }, async (t, world) => {
  const tab = world.addTab();
  const startedAt = world.clock.now();
  tab.page.on.click = () => new Promise(() => {});
  world.model.push(turn('', [click('#slow'), click('#never')]), say('The slow click may not have finished.'));
  const id = world.go({});
  await world.run();
  t.eq(tab.page.log.length, 1, 'the second click never ran');
  t.ok(/^error: delivery unknown\nThe run's time budget ended/.test(answers(world, 1)[0]), 'the model is told the first one is unknown');
  const end = only(t, world, id);
  t.eq([end.reason, end.at - startedAt <= 60000], ['time_limit_exceeded', true], 'ended at the time limit, inside it');
});

scenario('a call that would start after the time limit is not started', { local: { timeLimit: 1 } }, async (t, world) => {
  const tab = world.addTab({ url: 'https://a.test/', page: { loadMs: 600000 } });
  world.model.push(after(30000, turn('', [click('#before')])), after(14000, turn('', [call('navigate', { url: 'https://b.test/' }), click('#after')])), say('Opened b. Did not click after.'));
  const id = world.go({});
  await world.run();
  t.eq(tab.page.log.map((entry) => entry.params.selector), ['#before'], 'the click after the limit never reached the page');
  t.eq(answers(world, 2)[1], 'skipped: the time limit for this run was reached before this call could run.', 'and is answered as skipped');
  t.eq(only(t, world, id).result, 'Opened b. Did not click after.', 'the report follows');
});

scenario('the time limit runs from when the session was created', { local: { timeLimit: 1 } }, async (t, world) => {
  world.addTab();
  const now = world.clock.now();
  world.model.push(hang(), say('Out of time.'));
  const id = world.go({ extra: { startTime: now - 20000 } });   // 20 s went by before the loop got the session
  await world.run();
  t.eq([world.model.requests[1].at - now, only(t, world, id).reason], [25000, 'time_limit_exceeded'], 'the report is asked for 45 s after the session began');
});

scenario('time limits: stored minutes, 30 for LM Studio, under 10 for run_task', { wires: ['xai', 'lmstudio'] }, async (t, world) => {
  world.addTab();
  world.model.push(done(), done(), done());
  world.go({});
  await world.run();
  t.eq(started(world).timeLimitMs, world.provider === 'lmstudio' ? 1800000 : 600000, 'the default');
  world.logs.length = 0;
  await world.chrome.storage.local.set({ timeLimit: 25 });
  world.go({ sessionId: 'session_stored', task: 'Second' });
  await world.run();
  t.eq(started(world).timeLimitMs, 1500000, 'stored minutes win');
  world.logs.length = 0;
  world.go({ sessionId: 'session_mcp', task: 'Third', source: 'mcp' });
  await world.run();
  t.eq(started(world).timeLimitMs, 570000, 'a run_task run reports 30 s before the 600 s MCP timers');
});

// ---- provider errors -------------------------------------------------------------
scenario('a 401 and a 400 end the run with the reason', {}, async (t, world) => {
  world.addTab();
  world.model.push(fail(401, 'invalid key'));
  const first = world.go({});
  await world.run();
  t.eq(only(t, world, first).error, 'API key invalid or expired. Please check your API key in settings.', 'key error');
  world.model.push(fail(400, 'tools.3.name: invalid'));
  const second = world.go({ sessionId: 'session_400', task: 'Second' });
  await world.run();
  t.eq(only(t, world, second).error, 'API rejected request (400): tools.3.name: invalid', 'bad request error');
});

scenario('a 429 is retried three times, then the user is told', {}, async (t, world) => {
  world.addTab();
  for (let i = 0; i < 4; i += 1) world.model.push(fail(429, 'rate limited'));
  const id = world.go({});
  await world.run();
  const times = world.model.requests.map((r) => r.at);
  t.eq(times.slice(1).map((at, i) => at - times[i]), [5000, 15000, 30000], 'waits of 5, 15 and 30 s');
  const end = only(t, world, id);
  t.ok(end.action === 'automationError' && /rate limiting this key/.test(end.error) && /4 attempts/.test(end.error), 'the error names the rate limit');
});

scenario('a 429 that clears lets the run go on', {}, async (t, world) => {
  world.addTab();
  world.model.push(fail(429, 'rate limited'), turn('', [click('#go')]), fail(429, 'rate limited'), fail(429, 'rate limited'), fail(429, 'rate limited'), done('Recovered'));
  const id = world.go({});
  await world.run();
  t.eq(only(t, world, id).result, 'Recovered', 'the retry count starts again after a good reply');
});

scenario('a network error is retried twice, then ends the run', {}, async (t, world) => {
  world.addTab();
  world.model.push(fail(undefined, 'fetch failed', { errorKind: 'fetch_error' }), done('Recovered'));
  const first = world.go({});
  await world.run();
  t.eq([world.model.requests[1].at - world.model.requests[0].at, only(t, world, first).result], [2000, 'Recovered'], 'one retry after 2 s');
  world.model.push(fail(undefined, 'fetch failed'), fail(undefined, 'fetch failed'), fail(undefined, 'fetch failed'));
  const second = world.go({ sessionId: 'session_net', task: 'Second' });
  await world.run();
  t.eq(only(t, world, second).error, 'API call failed: fetch failed', 'the third failure in a row is terminal');
});

scenario('a 200 with no reply in it is a failed call, not an empty reply', {}, async (t, world) => {
  world.addTab();
  const broken = H.raw({ error: { message: 'upstream overloaded' } });
  world.model.push(broken, done('Recovered'));
  const first = world.go({});
  await world.run();
  t.eq([world.model.requests[1].at - world.model.requests[0].at, only(t, world, first).result], [2000, 'Recovered'], 'retried after 2 s like a network error');
  world.model.push(broken, broken, broken);
  const second = world.go({ sessionId: 'session_broken', task: 'Second' });
  await world.run();
  const end = only(t, world, second);
  t.ok(end.action === 'automationError' && /^API call failed: the provider answered without a reply: /.test(end.error) && /upstream overloaded/.test(end.error), 'three in a row end the run with what the provider said');
});

scenario('a prompt Gemini blocks ends the run as a refusal', { wires: ['gemini'] }, async (t, world) => {
  world.addTab();
  world.model.push(H.raw({ promptFeedback: { blockReason: 'SAFETY' } }));
  const id = world.go({});
  await world.run();
  t.eq([world.model.requests.length, only(t, world, id).reason], [1, 'model_refused'], 'one call, ended as model_refused');
});

scenario('a reply that spent its whole allowance on reasoning gets more room', {}, async (t, world) => {
  world.addTab();
  const cap = (index) => { const body = world.model.requests[index].body; return world.provider === 'anthropic' ? body.max_tokens : (world.provider === 'gemini' ? body.generationConfig.maxOutputTokens : body.max_tokens); };
  const spent = turn('', [], { stop: STOPS.cut[world.provider] });
  world.model.push(spent, spent, spent, done('Got there'));
  const id = world.go({});
  await world.run();
  t.eq([cap(0), cap(1), cap(2), cap(3)], [4096, 8192, 16384, 16384], 'the output cap doubles, up to 16,384');
  t.ok(/ran out of output room before it produced anything\. The limit has been raised/.test(said(world, 1)), 'the model is told the limit was raised');
  t.ok(/that reply was cut off at the output limit/.test(said(world, 3)) && !/has been raised/.test(said(world, 3).split('\n').pop()), 'at the ceiling it is told to be shorter instead');
  t.eq(only(t, world, id).result, 'Got there', 'the run goes on');
});

scenario('a raised output cap the provider rejects is taken back', { stepRetry: true }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [], { stop: STOPS.cut[world.provider] }), fail(400, 'max_tokens: 8192 is above the limit for this model'), done('Fine at the old cap'));
  const id = world.go({});
  await world.run();
  const caps = world.model.requests.map((r) => (world.provider === 'anthropic' ? r.body.max_tokens : (world.provider === 'gemini' ? r.body.generationConfig.maxOutputTokens : r.body.max_tokens)));
  t.eq([caps, only(t, world, id).result], [[4096, 8192, 4096], 'Fine at the old cap'], 'raised once, rejected, sent again at the original cap');
});

scenario('a model call that times out is retried', {}, async (t, world) => {
  world.addTab();
  world.model.push(hang(), done('Second try worked'));
  const id = world.go({});
  await world.run();
  t.ok(world.model.requests[1].at - world.model.requests[0].at >= 32000, 'after the adaptive timeout and a 2 s wait');
  t.eq(only(t, world, id).result, 'Second try worked', 'the run goes on');
});

// ---- delivery and classification --------------------------------------------------
scenario('a page with no receiver is "not delivered", never a success', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://app.test/inbox' });
  tab.page.receiver = false;
  world.model.push(turn('', [click('#send'), call('complete_task', { summary: 'Sent' })]), turn('', [call('fail_task', { reason: 'The page is not responding' })]));
  const id = world.go({});
  await world.run();
  t.eq(answers(world, 1)[0].split('\n')[0], 'error: not delivered', 'the model is told nothing reached the page');
  t.eq(only(t, world, id).outcome, 'error', 'and the claim in the same reply is not accepted');
  const saved = world.logs.find((entry) => entry.level === 'saveSession').args[1];
  t.eq(saved.actionHistory.map((a) => [a.tool, a.result.success, a.result.error]), [['click', false, 'error: not delivered']], 'session history records it as a failure too');
});

scenario('a typed value read back is "value set"; CDP and scripts are "not checked"', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('type_text', { selector: '#q', text: 'shoes' }), call('click_at', { x: 10, y: 20 }), call('execute_js', { code: 'document.title' }), call('scroll', { direction: 'down' })]), done());
  world.go({});
  await world.run();
  const [typed, clickedAt, script, scrolled] = answers(world, 1);
  t.eq(typed, 'ok · value set\nfield now holds: "shoes"', 'typed value read back');
  t.eq([clickedAt.split('\n')[0], script, scrolled.split('\n')[0]], ['ok · not checked', 'ok · not checked\nreturned: ok', 'ok · not checked'], 'unverified actions say so');
  t.eq(world.cdpCalls, [{ tool: 'cdpClickAt', params: { x: 10, y: 20 }, tabId: world.sessionsTab }], 'the CDP handler gets ({ tool, params }, tabId)');
});

scenario('a blocked debugger is "not delivered"', { cdp: () => ({ success: false, error: 'The debugger for tab 100 is busy. Retry the operation.', code: 'SCREENSHOT_DEBUGGER_BUSY', retryable: true }) }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('click_at', { x: 1, y: 1 })]), turn('', [call('fail_task', { reason: 'debugger busy' })]));
  world.go({});
  await world.run();
  t.eq(answers(world, 1)[0], 'error: not delivered\nThe debugger for tab 100 is busy. Retry the operation.', 'reported as not delivered with the reason');
});

scenario('the outcome table', { wires: ['xai'], checks: { terminals: false } }, async (t, world) => {
  const classify = world.get('FsbLoopTools').classify;
  const ok = (result, extra) => Object.assign({ success: true, hadEffect: true, error: null, navigationTriggered: false, result }, extra);
  const bad = (error, result) => ({ success: false, hadEffect: false, error, navigationTriggered: false, result: result || null });
  const rows = [
    ['ok · page changed', 'click', ok({}), { urlBefore: 'https://a.test/1', urlAfter: 'https://a.test/2' }],
    ['ok · page changed', 'navigate', ok({ navigatingTo: 'https://a.test/' }, { navigationTriggered: true }), {}],
    ['ok · page changed', 'click', ok({ verification: { changes: { ariaExpandedChanged: true } } }), {}],
    ['ok · value set', 'type_text', ok({ actualValue: 'x' }), {}],
    ['ok · value set', 'select_option', ok({ verification: { changes: { selectedIndexChanged: true } } }), {}],
    ['ok · value set', 'check_box', ok({ checked: true }), {}],
    ['ok · not checked', 'click', ok({ verification: { changes: { contentChanged: true, focusChanged: true, elementCountChanged: true } } }), {}],
    ['ok · not checked', 'click_at', ok({}), {}],
    ['ok · not checked', 'execute_js', ok({ result: '1' }), {}],
    ['ok · not checked', 'invoke_capability', ok({ success: true, data: {} }), {}],
    ['sent · no change seen', 'click', bad('Click was dispatched but its effect could not be confirmed.', { mayHaveExecuted: true, outcome: 'unknown' }), {}],
    ['sent · no change seen', 'press_enter', ok({ hadEffect: false }), {}],
    ['error: delivery unknown', 'click', null, { left: { expired: true } }],
    ['error: delivery unknown', 'click', bad('The message port closed before a response was received.'), {}],
    ['error: not delivered', 'click', ok({ bfCacheDetected: true }, { navigationTriggered: true }), {}],
    ['error: not delivered', 'click_at', bad('busy', { code: 'TAB_NOT_FOREGROUND' }), {}],
    ['error: not delivered', 'invoke_capability', bad('RECIPE_EXPIRED', { code: 'RECIPE_EXPIRED' }), {}],
    ['error: Type action had no effect with any available selector', 'type_text', bad('Type action had no effect with any available selector'), {}],
    ['ok', 'read_page', ok({ text: 'x' }, { hadEffect: false }), {}],
    ['error: the element did not appear in time', 'wait_for_element', bad(null, { success: false, found: false, selector: '#x', waitTime: 5000 }), {}]
  ];
  for (const [label, name, raw, facts] of rows) t.eq(classify(name, raw, facts).label, label, name + ' -> ' + label);
  t.eq(classify('click', bad('x', { mayHaveExecuted: true }), { urlBefore: 'https://a.test/1', urlAfter: 'https://a.test/2' }).label, 'ok · page changed', 'an address change settles an unconfirmed click');
});

// ---- requests ----------------------------------------------------------------------
scenario('the first request: a fixed system prompt, the task as the first user message', {}, async (t, world) => {
  world.addTab({ url: 'https://news.test/front', title: 'Front page' });
  world.model.push(done(), done());
  world.go({ task: 'Find the top headline' });
  await world.run();
  world.addTab({ id: 7, url: 'https://other.test/' });
  world.go({ task: 'A different task', sessionId: 'session_other', tabId: 7 });
  await world.run();
  const [first, second] = world.model.normalized();
  t.eq(first.turns.map((x) => [x.role, x.text]), [['user', 'Task: Find the top headline\n\nCurrent page: Front page (https://news.test/front)']], 'the task and the page are the first user message');
  t.eq(/Find the top headline|news\.test/.test(first.system), false, 'and are not in the system prompt');
  t.eq(first.system, second.system, 'two different tasks share one system prompt');
  for (const phrase of ['search_capabilities', 'invoke_capability', 'RECIPE_DOM_FALLBACK_PENDING', 'RECIPE_EXPIRED']) t.ok(first.system.includes(phrase), 'the prompt names ' + phrase);
  t.eq(/run_task|report_progress/.test(first.system), false, 'and no tool that this loop does not have');
  const named = Array.from(new Set(first.system.match(/\b[a-z]+(?:_[a-z]+)+\b/g) || []));
  t.eq(named.filter((name) => !first.toolNames.includes(name)), ['visual_reason'], 'every tool the prompt names is declared (' + named.length + ' named); the one other name is the field every action takes');
  for (const word of ['ok · page changed', 'ok · value set', 'ok · not checked', 'sent · no change seen', 'error: delivery unknown', 'error: not delivered']) t.ok(first.system.includes(word), 'the prompt explains "' + word + '"');
});

scenario('53 tools are declared, visual_reason on each action, without the other MCP-only fields', { checks: { system: false } }, async (t, world) => {
  world.addTab();
  world.model.push(done(), done());
  world.go({});
  await world.run();
  const names = world.model.normalized()[0].toolNames;
  t.eq(names.length, 53, 'the registry\'s 57, minus 8, plus the 2 card tools and the 2 capability tools');
  t.eq(names.slice(-4, -2), ['list_payment_methods', 'fill_payment_method'], 'the two card tools come before the capability tools');
  t.eq(['get_dom_snapshot', 'close_tab', 'report_progress', 'search_memory', 'trigger', 'stop_trigger', 'get_trigger_status', 'list_triggers'].filter((name) => names.includes(name)), [], 'the eight are not offered');
  t.eq(names.slice(-2), ['search_capabilities', 'invoke_capability'], 'the two capability tools come last');
  const tools = sent(world, 0);
  t.eq(['session_token', '"tab_id"', '"is_final"', 'Accepted: Claude', 'TAB_NOT_OWNED', 'get_dom_snapshot'].filter((word) => tools.includes(word)), [], 'nothing meant only for MCP callers is sent');
  const projected = world.get('FsbLoopTools').project();
  const shared = world.get('TOOL_REGISTRY');
  const carries = (tool) => !!(tool.inputSchema.properties || {}).visual_reason;
  t.eq([projected.filter(carries).map((tool) => tool.name).sort(), occurrences(tools, '"visual_reason":{')], [shared.filter((tool) => carries(tool) && tool.name !== 'close_tab').map((tool) => tool.name).sort(), 36], 'the 36 actions take visual_reason and the reads do not, as over MCP');
  t.eq(projected.filter((tool) => carries(tool) && (!tool.inputSchema.required.includes('visual_reason') || tool.inputSchema.properties.visual_reason.description !== shared[0].inputSchema.properties.visual_reason.description)).map((tool) => tool.name), [], 'it is required, with the registry\'s own description');
  t.eq(projected.filter((tool) => ['client', 'is_final', 'session_token', 'tab_id'].some((field) => field in (tool.inputSchema.properties || {}) || (tool.inputSchema.required || []).includes(field))).map((tool) => tool.name), [], 'the other four stay with the harness');
  t.eq(world.get('TOOL_REGISTRY').length, 57, 'the shared registry is untouched');
  t.eq(world.get('TOOL_REGISTRY').some((tool) => /capabilit/.test(tool.name)), false, 'and still has no capability tool');
  // Found live: a model that quoted the page's refusal still closed with complete_task.
  const refusal = 'end with partial_task or fail_task then, even if your summary reports the refusal.';
  t.eq([tools.includes(refusal), world.get('TOOL_REGISTRY').find((tool) => tool.name === 'complete_task').description.includes(refusal)], [true, false], 'complete_task tells this loop\'s model that a refusal is not done; MCP callers\' text is unchanged');
  // Found live: the shared text, "try execute_js FIRST", reached this loop's model, which passed snapshot refs to querySelector.
  const js = world.get('TOOL_REGISTRY').find((tool) => tool.name === 'execute_js');
  t.eq([names.slice(-5, -4), names.indexOf('execute_js') > names.indexOf('upload_file')], [['execute_js'], true], 'execute_js comes after every page tool');
  t.eq(['try execute_js FIRST', 'PRIMARY INTERACTION TOOL', "querySelector('button').click()"].filter((words) => tools.includes(words)), [], 'nothing tells this loop\'s model to act with execute_js first');
  t.eq(['are not CSS selectors', 'read the page afterwards', 'to force a disabled control'].filter((words) => !tools.includes(words)), [], 'its own text calls it a fallback, says refs are not selectors and its effect is not checked');
  t.eq([js.description.includes('try execute_js FIRST'), world.get('TOOL_REGISTRY')[0].name], [true, 'execute_js'], 'MCP callers\' text and order are unchanged');
  await world.chrome.storage.local.set({ fsbLoopCapabilityTools: false });
  world.go({ sessionId: 'session_plain', task: 'Second' });
  await world.run();
  const plain = world.model.normalized()[1];
  t.eq([plain.toolNames.length, plain.toolNames.some((name) => /capabilit/.test(name)), /search_capabilities/.test(plain.system)], [51, false, false], 'the switch removes both tools and their prompt line');
});

scenario('request fields per provider', { wires: ['xai', 'anthropic', 'gemini', 'openai'] }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [click('#a')]), done());
  world.go({});
  await world.run();
  const [first, second] = world.model.requests.map((r) => r.body);
  t.eq([world.model.requests[0].mode, world.model.requests[0].config.apiKey, world.model.requests[0].config.model], ['autopilot', 'test-key', world.modelName], 'bridge envelope');
  if (world.provider === 'anthropic') {
    t.eq([first.max_tokens, first.system[0].cache_control, first.tools[first.tools.length - 1].cache_control], [4096, { type: 'ephemeral' }, { type: 'ephemeral' }], 'output cap, system and tool cache marks');
    const marks = (body) => occurrences(JSON.stringify(body), '"cache_control"');
    t.eq([marks(first), marks(second)], [3, 3], 'three marks per request: tools, system, newest block');
    const last = second.messages[second.messages.length - 1].content;
    t.eq(last[last.length - 1].cache_control, { type: 'ephemeral' }, 'the third mark is on the newest block');
    t.eq(JSON.stringify(second.messages[0]).includes('cache_control'), false, 'earlier messages carry none');
  } else if (world.provider === 'gemini') {
    t.eq(first.generationConfig, { temperature: 0, maxOutputTokens: 4096 }, 'temperature and the output cap');
  } else if (world.provider === 'openai') {
    t.eq([first.max_completion_tokens, first.max_tokens], [4096, undefined], 'the output cap under OpenAI\'s field name');
  } else {
    t.eq([first.model, first.temperature, first.max_tokens, first.tool_choice], [world.modelName, 0, 4096, undefined], 'chat-completions fields');
  }
});

scenario('three calls, three results and a note stay paired in every wire shape', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = PAGE.notFound;
  world.model.push(turn('', [click('#c')]), turn('', [click('#c')]), turn('Working', [call('read_page', {}), call('type_text', { selector: '#q', text: 'shoes' }), click('#c')]), done());
  world.go({});
  await world.run();
  t.eq(world.actions(tab.id), ['click', 'click', 'readPage', 'type', 'click'], 'all calls ran in order');
  t.eq(answers(world, 3).map((text) => text.split('\n')[0].slice(0, 16)), ['ok', 'ok · value set', 'error: Element n'], 'results in call order');
  t.ok(/Note: "Clicking #c" has now been sent 3 times/.test(said(world, 3)), 'the note rides with the results');
  const [resultsTurn, lastTurn] = world.model.normalized()[3].turns.slice(-2);
  if (world.provider === 'anthropic') t.eq([lastTurn.results.length, /has now been sent 3 times/.test(lastTurn.text)], [3, true], 'Anthropic: one user turn holds all three results, then the note');
  if (world.provider === 'gemini') t.eq([resultsTurn.results.length, resultsTurn.text, lastTurn.results.length, /has now been sent 3 times/.test(lastTurn.text)], [3, '', 0, true], 'Gemini: one user turn holds the three results and nothing else; the note is the next turn');
});

scenario('an undeclared tool and broken arguments are answered, not run', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab();
  world.model.push(turn('', [call('report_progress', { message: 'hello' })]), turn('', [{ name: 'click', args: {}, rawArguments: '{"selector": "#go' }]), done());
  world.go({});
  await world.run();
  t.ok(/^error: unknown tool "report_progress"/.test(answers(world, 1)[0]), 'unknown tool');
  t.ok(/^error: the arguments were not valid JSON/.test(answers(world, 2)[0]), 'broken arguments');
  t.eq(world.actions(tab.id), [], 'neither reached the page');
  const stored = world.model.requests[2].body.messages.find((m) => m.tool_calls && m.tool_calls[0].function.name === 'click');
  t.eq(stored.tool_calls[0].function.arguments, '{}', 'the broken arguments are stored as an empty object');
});

// visual_reason, as over MCP: the action says what it is for, a read keeps the last reason given.
const because = (reason, name, args) => call(name || 'click', Object.assign({ visual_reason: reason }, args || { selector: '#buy' }));
scenario('the status line is the call\'s reason, else the last reason, else the model\'s first line, else what the call does', {}, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('read_page', {})]), turn('Looking for the buy button\nIt should be near the cart.', [call('read_page', {})]),
    turn('I see it', [because('Adding the mug to the basket')]), turn('Checking the page', [call('read_page', {})]),
    turn('', [because('Opening the basket'), because('Starting the checkout')]), done());
  world.go({ maxIterations: 40 });
  await world.run();
  const lines = world.overlay.map((o) => o.statusText);
  t.eq(lines, ['Step 1/40: Planning the next step', 'Step 1/40: Reading the page', 'Step 2/40: Reading the page', 'Step 2/40: Looking for the buy button',
    'Step 3/40: Looking for the buy button', 'Step 3/40: Adding the mug to the basket', 'Step 4/40: Adding the mug to the basket', 'Step 4/40: Adding the mug to the basket',
    'Step 5/40: Adding the mug to the basket', 'Step 5/40: Opening the basket', 'Step 5/40: Starting the checkout', 'Step 6/40: Starting the checkout'], 'overlay lines in order');
  t.eq(world.overlay.map((o) => 'Step ' + o.iteration + '/40: ' + o.visualReason), lines, 'the pill gets each line as a reason, which it shows as written');
  t.eq(world.overlay.map((o) => o.phase), ['thinking', 'acting', 'thinking', 'acting', 'thinking', 'acting', 'thinking', 'acting', 'thinking', 'acting', 'acting', 'thinking'], 'phases');
  const label = world.get('FsbLoopContext').toolLabel;
  t.eq([label('type_text', { selector: '#pw', text: 'hunter2' }), label('insert_text', { text: 'hunter2' }), label('click', { text: 'Sign in' })], ['Typing #pw', 'Typing text', 'Clicking Sign in'], 'a label never carries typed text');
});

scenario('the visual session keeps the reason and leaves the pill to the loop', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab();
  const ticks = [];
  world.setGlobal('MCPVisualSessionLifecycleUtils', { recordVisualSessionTick: async (tabId, agentId, fields) => { ticks.push([tabId, agentId, JSON.parse(JSON.stringify(fields))]); return { ok: true }; } });
  world.model.push(turn('', [call('read_page', {})]), turn('', [because('Adding the mug to the basket')]), turn('', [call('read_page', {})]), done());
  world.go({ agentId: 'agent_1', allowedTabs: [tab.id] });
  await world.run();
  t.eq(ticks.map((tick) => tick[2].visualReason), ['Reading the page', 'Adding the mug to the basket', 'Adding the mug to the basket'], 'the real reason, never a tool dispatch name');
  t.eq(ticks.map(([tabId, agentId, f]) => [tabId, agentId, f.client, f.driver, f.isFinal, f.broadcast]), ticks.map(() => [tab.id, 'agent_1', 'Autopilot', 'autopilot', false, false]), 'one sender for the pill: the tick broadcasts nothing');
});

scenario('visual_reason stays with the harness: the page and the history never get it', {}, async (t, world) => {
  const tab = world.addTab();
  world.model.push(turn('', [because('Adding the mug to the basket')]), done());
  world.go({});
  await world.run();
  t.eq(tab.page.log.map((entry) => [entry.params.selector, 'visual_reason' in entry.params]), [['#buy', false]], 'the page gets the click without it');
  t.eq(world.logs.find((entry) => entry.level === 'saveSession').args[1].actionHistory.map((a) => a.params), [{ selector: '#buy' }], 'and so does the session history');
});

scenario('an action with no visual_reason is refused, as over MCP', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab();
  world.model.push(turn('', [because(undefined), because('Never reached')]), turn('', [because('  ')]), turn('', [because('Adding the mug to the basket')]), done());
  world.go({});
  await world.run();
  t.ok(/^error: visual_reason is missing\. Send the call again/.test(answers(world, 1)[0]) && /^skipped:/.test(answers(world, 1)[1]), 'the call is refused and the rest of the reply skipped');
  t.ok(/^error: visual_reason is missing\. Send the call again/.test(answers(world, 2)[0]), 'a blank one is refused too');
  t.eq([world.actions(tab.id).length, answers(world, 3)[0].split('\n')[0]], [1, 'ok · page changed'], 'only the call that gave a reason reached the page');
});

scenario('a reworded reason does not hide a repeated call', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://app.test/a' });
  tab.page.on.click = PAGE.noEffect;
  for (const reason of ['Opening the menu', 'Trying the menu again', 'Opening the menu once more']) world.model.push(turn('', [because(reason, 'click', { selector: '#menu' })]));
  world.model.push(turn('', [call('navigate', { url: 'https://app.test/b' })]));
  for (const reason of ['Counting the rows', 'Counting them again', 'One more count']) world.model.push(turn('', [because(reason, 'execute_js', { code: 'return 7' })]));
  world.model.push(turn('', [call('partial_task', { summary: 'Counted the rows', blocker: 'The menu does not open' })]));
  world.go({});
  await world.run();
  t.ok(/Note: "Clicking #menu" has now been sent 3 times on this page/.test(said(world, 3)), 'three sends without effect are counted together');
  t.ok(/Note: "[^"]+" has returned the same result 3 times in a row/.test(said(world, 7)), 'and so are three identical results');
});

// ---- context --------------------------------------------------------------------------
scenario('a ten-page collection still holds page one', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://list.test/page/0' });
  tab.page.on.readPage = (params, ctx) => ({ success: true, text: 'MARKER-' + ctx.tab.url.split('/').pop() + ' rows', charCount: 20 });
  for (let page = 1; page <= 10; page += 1) world.model.push(turn('', [call('navigate', { url: 'https://list.test/page/' + page }), call('read_page', {})]));
  world.model.push(done('collected'));
  world.go({});
  await world.run();
  const last = sent(world, 10);
  t.ok(last.includes('MARKER-1 rows') && last.includes('MARKER-10 rows'), 'page one and page ten are both in the last request');
  t.eq(last.includes(TRIM_NOTE), false, 'nothing was shortened');
});

scenario('a small window shortens old results and keeps what was tried', {}, async (t, world) => {
  await world.chrome.storage.local.set({ fsbDiscoveryCache: smallWindow(world, 32000) });
  const tab = world.addTab();
  tab.page.on.click = PAGE.noEffect;
  let reads = 0;
  tab.page.on.readPage = () => { reads += 1; return { success: true, text: 'HEAD-' + reads + '-MARK ' + 'lorem ipsum '.repeat(700) + ' TAIL-' + reads + '-MARK' }; };
  world.model.push(turn('', [click('#stuck')]), turn('', [click('#stuck')]));
  for (let i = 0; i < 6; i += 1) world.model.push(turn('', [call('read_page', {})]));
  world.model.push(turn('', [click('#stuck')]), turn('', [call('partial_task', { summary: 'Read six pages', blocker: 'The button does nothing' })]));
  world.go({ task: 'Collect six pages' });
  await world.run();
  t.eq(started(world).windowTokens, 32000, 'the window comes from the discovery cache');
  const firstTrim = world.model.requests.findIndex((r) => JSON.stringify(r.body).includes(TRIM_NOTE));
  t.ok(firstTrim > 2, 'a later request is trimmed (request ' + (firstTrim + 1) + ')');
  const trimmed = sent(world, firstTrim);
  t.ok(trimmed.includes('HEAD-1-MARK') && !trimmed.includes('TAIL-1-MARK'), 'the oldest read keeps its start and loses its end');
  t.ok(trimmed.includes('[shortened by the harness:'), 'with a marker in its place');
  t.ok(trimmed.includes('TAIL-' + (firstTrim - 2) + '-MARK') && trimmed.includes('TAIL-' + (firstTrim - 3) + '-MARK'), 'the two newest reads are whole');
  t.ok(/Already tried without a confirmed effect: Clicking #stuck \(2 times\)/.test(said(world, firstTrim)), 'the note carries what was already tried');
  t.eq(world.model.normalized()[firstTrim].turns[0].text.split('\n')[0], 'Task: Collect six pages', 'the task is untouched');
  t.ok(/"Clicking #stuck" has now been sent 3 times/.test(said(world, 9)), 'the count survived the trim');
  t.ok(world.model.requests.every((r) => JSON.stringify(r.body).length / 4 < 32000), 'every request fits the window');
  const lastTrimmed = sent(world, world.model.requests.length - 1);
  t.ok(occurrences(lastTrimmed, TRIM_NOTE) >= 2, 'the history was trimmed more than once');
  const markers = lastTrimmed.match(/shortened by the harness: (\d+) characters removed/g) || [];
  t.ok(markers.length >= 3 && markers.every((marker) => /: \d{4,} /.test(marker)), 'every marker still says how much its own trim removed (' + markers.length + ' markers)');
  t.ok(lastTrimmed.includes('Click was dispatched but its effect could not be confirmed'), 'a short result is left alone: a marker would cost as much as it saves');
});

// Found live: 3,393 small messages filled a 262k window that shortening could not free.
scenario('a history that shortening cannot free loses its oldest whole steps, and keeps the task and the newest', {}, async (t, world) => {
  await world.chrome.storage.local.set({ fsbDiscoveryCache: smallWindow(world, 20000) });
  const tab = world.addTab();
  tab.page.on.click = PAGE.noEffect;
  let runs = 0;
  // Each result is just short of what a trim shortens, so only removing steps frees room.
  tab.page.on.executeScript = () => { runs += 1; return { success: true, result: 'STEP-' + runs + '-MARK ' + 'x'.repeat(330) }; };
  world.model.push(turn('', [click('#stuck')]), turn('', [click('#stuck')]));
  for (let i = 1; i <= 60; i += 1) world.model.push(turn('', [call('execute_js', { code: 'return ' + i })]));
  world.model.push(turn('', [call('partial_task', { summary: 'Ran sixty scripts', blocker: 'None' })]));
  world.go({ task: 'Run the scripts' });
  await world.run();
  const removal = /Note: your \d+ oldest steps \(replies and their results\) were removed to fit the context window\./;
  const firstCut = world.model.requests.findIndex((r) => removal.test(JSON.stringify(r.body)));
  t.ok(firstCut > 2, 'a later request has steps removed (request ' + (firstCut + 1) + ')');
  const cut = sent(world, firstCut);
  t.ok(!cut.includes('STEP-1-MARK') && cut.includes('STEP-' + (firstCut - 2) + '-MARK') && cut.includes('STEP-' + (firstCut - 3) + '-MARK'), 'the oldest step is gone, the two newest are whole');
  t.ok(cut.includes('STEP-' + (firstCut - 5) + '-MARK'), 'only as many go as the target needs');
  t.eq(world.model.normalized()[firstCut].turns[0].text.split('\n')[0], 'Task: Run the scripts', 'the task is kept');
  t.ok(/Already tried without a confirmed effect: Clicking #stuck \(2 times\)/.test(said(world, firstCut)), 'the note carries what was already tried');
  t.ok(world.model.requests.every((r) => JSON.stringify(r.body).length / 4 < 20000), 'every request fits the window');
  t.ok(world.model.requests.filter((r) => removal.test(JSON.stringify(r.body))).length >= 2, 'it happens again as the run goes on');
});

scenario('replies with nothing to act on: a hard trim at the third in a row, an error at the fifth', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.readPage = () => ({ success: true, text: 'READ-HEAD ' + 'lorem ipsum '.repeat(700) + ' READ-TAIL' });
  const cutOff = turn('', [click('#a')], { stop: STOPS.cut[world.provider] });
  for (let i = 0; i < 4; i += 1) world.model.push(turn('', [call('read_page', {})]));
  world.model.push(say(''), cutOff, say(''), say(''), cutOff);
  const id = world.go({});
  await world.run();
  t.eq([world.model.requests.length, sent(world, 6).includes(TRIM_NOTE), sent(world, 7).includes(TRIM_NOTE)], [9, false, true], 'the request after the third is shortened hard; there is no sixth');
  const end = only(t, world, id);
  t.eq([end.action, end.reason], ['automationError', 'empty_replies'], 'the run ends as a provider failure');
  t.ok(/^The model returned nothing to act on 5 times in a row/.test(end.error), 'saying the model returned nothing (' + end.error + ')');
  t.eq(world.actions(tab.id).filter((verb) => verb !== 'readPage'), [], 'no cut-off call reached the page');
  world.model.push(say(''), say(''), turn('', [click('#a')]), say(''), say(''), say(''), done('Done in the end'));
  const second = world.go({ sessionId: 'session_blank', task: 'Second' });
  await world.run();
  t.eq(only(t, world, second).result, 'Done in the end', 'a reply with a call starts the count again');
  // Only two steps, both big: a hard trim has nothing it may take.
  world.model.push(turn('', [call('read_page', {})]), turn('', [call('read_page', {})]), say(''), say(''), say(''), done('Read twice'));
  const third = world.go({ sessionId: 'session_blank_newest', task: 'Third' });
  await world.run();
  const last = sent(world, world.model.requests.length - 1);
  t.eq([only(t, world, third).result, occurrences(last, 'READ-TAIL'), last.includes(TRIM_NOTE)], ['Read twice', 2, false], 'the two newest steps are never removed');
});

// Found live (long-books): the answer, eleven books with their prices, came as a reply
// with no call, and the closing call after the note only said it had listed them.
scenario('an answer written in a reply with no call is kept for the closing call that follows', {}, async (t, world) => {
  world.addTab();
  const list = 'Here are the 3 books:\n1. Alpha - £1.00\n2. Beta - £2.00\n3. Gamma - £3.00';
  const close = (summary, text) => turn(text || '', [call('complete_task', { summary })]);
  const cut = (text) => say(text, { stop: STOPS.cut[world.provider] });
  const beside = 'A line written beside the closing call, longer than the kept one.';
  const runs = [
    [[say(list), close('Listed the books.')], 'Listed the books.\n\n' + list, 'the kept answer follows the summary'],
    [[say(list), say(''), close('Listed the books.')], 'Listed the books.\n\n' + list, 'an empty reply in between keeps it'],
    [[say(list), turn('', [click('#a')]), close('Clicked it.')], 'Clicked it.', 'a reply with a call lets go of it'],
    [[say(list), cut('Here are the 3 books:\n1. Alpha'), close('Listed the books.')], 'Listed the books.', 'text cut off at the output limit is not an answer'],
    [[say('Short.'), close('Done.', beside)], 'Done.\n\n' + beside, 'the longer of the kept text and the text beside the call counts']
  ];
  for (const [i, [replies, want, label]] of runs.entries()) {
    world.model.push(...replies);
    const id = world.go({ sessionId: 'session_kept_' + i, task: 'List the books (' + i + ')' });
    await world.run();
    t.eq(only(t, world, id).result, want, label);
  }
  t.ok(/If it is your answer, end the run with complete_task and put the answer in its summary\./.test(said(world, 1)), 'the note says where an answer goes');
});

scenario('old snapshots are shortened before page reads', {}, async (t, world) => {
  await world.chrome.storage.local.set({ fsbDiscoveryCache: smallWindow(world, 32000) });
  const tab = world.addTab({ page: { snapshot: '# Page\n' + '- [e1] button "Go" '.repeat(700) + ' SNAPSHOT-TAIL' } });
  let reads = 0;
  // Sized against the 32k window: 240 to 270 repeats pass. 280 stopped fitting when the two card tools joined the declared set.
  tab.page.on.readPage = () => { reads += 1; return { success: true, text: 'READ-' + reads + '-HEAD ' + 'lorem ipsum '.repeat(260) + ' READ-' + reads + '-TAIL' }; };
  world.model.push(turn('', [call('read_page', {})]), turn('', [call('get_page_snapshot', {})]));
  for (let i = 0; i < 5; i += 1) world.model.push(turn('', [call('read_page', {})]));
  world.model.push(done());
  world.go({});
  await world.run();
  const firstTrim = world.model.requests.findIndex((r) => JSON.stringify(r.body).includes(TRIM_NOTE));
  t.ok(firstTrim > 0, 'a request is trimmed');
  const trimmed = sent(world, firstTrim);
  t.eq([trimmed.includes('SNAPSHOT-TAIL'), trimmed.includes('READ-2-TAIL'), trimmed.includes('READ-3-TAIL')], [false, true, true], 'the old snapshot is shortened and the reads after it are left whole');
});

scenario('the provider\'s own token count corrects the estimate', {}, async (t, world) => {
  await world.chrome.storage.local.set({ fsbDiscoveryCache: smallWindow(world, 32000) });
  const tab = world.addTab();
  tab.page.on.readPage = () => ({ success: true, text: 'lorem ipsum '.repeat(700) });
  // Dense text: the provider counts three times what characters/4 would suggest.
  const dense = (reply) => (body) => Object.assign({}, reply, { usage: { input: Math.round(JSON.stringify(body).length * 0.75), output: 50 } });
  for (let i = 0; i < 4; i += 1) world.model.push(dense(turn('', [call('read_page', {})])));
  world.model.push(done());
  world.go({});
  await world.run();
  const firstTrim = world.model.requests.findIndex((r) => JSON.stringify(r.body).includes(TRIM_NOTE));
  t.ok(firstTrim > 0 && firstTrim <= 3, 'the trim comes after two reads, not four (request ' + (firstTrim + 1) + ')');
});

scenario('a context-length rejection shortens the history once and tries again', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.readPage = () => ({ success: true, text: 'READ-HEAD ' + 'lorem ipsum '.repeat(700) + ' READ-TAIL' });
  for (let i = 0; i < 4; i += 1) world.model.push(turn('', [call('read_page', {})]));
  world.model.push(fail(400, 'This model\'s maximum context length is 8192 tokens. Please reduce the length of the messages.'), done('Fits now'));
  const id = world.go({});
  await world.run();
  t.eq([sent(world, 4).includes(TRIM_NOTE), sent(world, 5).includes(TRIM_NOTE)], [false, true], 'the rejected request was whole; the next one is shortened');
  t.eq(only(t, world, id).result, 'Fits now', 'the run goes on');
  world.model.push(fail(400, 'context length exceeded'));
  const second = world.go({ sessionId: 'session_overflow', task: 'Second' });
  await world.run();
  t.ok(/^API rejected request \(400\): context length exceeded/.test(only(t, world, second).error), 'with nothing left to shorten the rejection is reported');
});

scenario('one oversized result is cut to fit a small window', {}, async (t, world) => {
  await world.chrome.storage.local.set({ fsbDiscoveryCache: smallWindow(world, 32000) });
  const tab = world.addTab();
  tab.page.on.readPage = () => ({ success: true, text: 'START ' + 'x'.repeat(60000) + ' END' });
  world.model.push(turn('', [call('read_page', {})]), done());
  world.go({});
  await world.run();
  const read = answers(world, 1)[0];
  t.ok(read.length < 20000 && read.includes('START') && !read.includes(' END'), 'cut to ' + read.length + ' characters');
  t.ok(/\[cut by the harness: \d+ more characters/.test(read), 'with a marker');
});

// An Anthropic reply that carries a reasoning block, as models that think by default send.
const thinking = (n, calls) => H.raw({
  id: 'msg_' + n, type: 'message', role: 'assistant', stop_reason: 'tool_use', usage: { input_tokens: 1000, output_tokens: 50 },
  content: [{ type: 'thinking', thinking: '', signature: 'sig_' + n }].concat(calls.map((c, i) => ({ type: 'tool_use', id: 'toolu_' + n + '_' + i, name: c.name, input: c.args })))
});

scenario('reasoning blocks are replayed as they came, until a trim drops them', { wires: ['anthropic'] }, async (t, world) => {
  await world.chrome.storage.local.set({ fsbDiscoveryCache: smallWindow(world, 32000) });
  const tab = world.addTab();
  tab.page.on.readPage = () => ({ success: true, text: 'lorem ipsum '.repeat(700) });
  for (let n = 1; n <= 7; n += 1) world.model.push(thinking(n, [call('read_page', {})]));
  world.model.push(done());
  world.go({});
  await world.run();
  const firstTrim = world.model.requests.findIndex((r) => JSON.stringify(r.body).includes(TRIM_NOTE));
  t.ok(firstTrim > 2, 'a later request is trimmed');
  t.eq(world.model.requests[2].body.messages[1].content[0], { type: 'thinking', thinking: '', signature: 'sig_1' }, 'before the trim a reasoning block goes back unchanged');
  t.eq(sent(world, firstTrim).includes('"type":"thinking"'), false, 'the trimmed request carries none');
  t.ok(sent(world, firstTrim + 1).includes('sig_' + (firstTrim + 1)) && !sent(world, firstTrim + 1).includes('sig_1"'), 'reasoning written after the trim is replayed again');
});

scenario('a rejected reasoning block is dropped and the call is sent again', { wires: ['anthropic'], checks: { prefix: false } }, async (t, world) => {
  world.addTab();
  world.model.push(thinking(1, [click('#a')]), fail(400, 'messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation.'), done('Carried on'));
  const id = world.go({});
  await world.run();
  t.eq([sent(world, 1).includes('sig_1'), sent(world, 2).includes('"type":"thinking"')], [true, false], 'sent once with the block, then without');
  t.eq(only(t, world, id).result, 'Carried on', 'the run goes on');
});

scenario('context window: discovery value, then model prefix, then a default', { wires: ['xai'], checks: { terminals: false } }, async (t, world) => {
  const size = world.get('FsbLoopProvider').contextWindow;
  const cache = { 'openrouter:fnv1a_1': { result: { ok: true, models: [{ id: 'vendor/model-x', contextWindow: 65536 }] } }, 'anthropic:fnv1a_2': { result: { ok: true, models: [{ id: 'claude-next', raw: { max_input_tokens: 1000000 } }] } } };
  t.eq([size('openrouter', 'vendor/model-x', cache), size('anthropic', 'claude-next', cache)], [65536, 1000000], 'discovery cache');
  t.eq([size('xai', 'grok-4-1-fast', {}), size('anthropic', 'claude-sonnet-4-6', null), size('gemini', 'gemini-2.5-flash', {}), size('openrouter', 'openai/gpt-4o', {})], [2000000, 200000, 1000000, 128000], 'prefix table');
  t.eq([size('xai', 'something-new', {}), size('lmstudio', 'qwen3', {}), size('custom', 'my-model', {})], [128000, 32000, 32000], 'defaults');
});

scenario('a follow-up starts with the previous task and result', {}, async (t, world) => {
  world.addTab();
  world.setGlobal('fsbPersistTerminalMessageToConversation', world.cut('fsbPersistTerminalMessageToConversation'));
  const userRow = (content) => ({ role: 'user', content, timestamp: world.clock.now(), kind: 'text' });
  await world.chrome.storage.local.set({ fsbConversationMessages: { v: 1, byConv: { conv_1: { v: 1, messages: [userRow('Find the cheapest flight to Lisbon')] } }, lru: ['conv_1'] } });
  world.model.push(done('The cheapest flight is 230 dollars. ' + 'More detail. '.repeat(300)));
  world.go({ task: 'Find the cheapest flight to Lisbon', conversationId: 'conv_1' });
  await world.run();
  const log = world.chrome.storage.local.data.fsbConversationMessages;
  log.byConv.conv_1.messages.push(userRow('Book that one'));
  world.model.push(done('Booked'));
  world.go({ task: 'Book that one', conversationId: 'conv_1', sessionId: 'session_follow_up' });
  await world.run();
  const [first, second] = world.model.normalized().map((n) => n.turns[0].text);
  t.eq(first.includes('Earlier in this conversation'), false, 'the first run has no such block');
  t.ok(second.startsWith('Task: Book that one\n\nCurrent page: Example (https://example.test/)\n\nEarlier in this conversation\nPrevious task: Find the cheapest flight to Lisbon\nResult: The cheapest flight is 230 dollars.'), 'the follow-up names the previous task and result');
  t.ok(second.split('Earlier in this conversation')[1].length <= 1500 - 'Earlier in this conversation'.length, 'the block is capped at 1,500 characters');
  await world.chrome.storage.local.set({ fsbConversationMessages: 'not an envelope' });
  world.model.push(done('ok'));
  world.go({ task: 'Third', conversationId: 'conv_1', sessionId: 'session_third' });
  await world.run();
  t.eq(world.model.normalized()[2].turns[0].text.includes('Earlier in this conversation'), false, 'an unreadable log just omits the block');
});

scenario('the result is written to the conversation log once', {}, async (t, world) => {
  world.addTab();
  world.setGlobal('fsbPersistTerminalMessageToConversation', world.cut('fsbPersistTerminalMessageToConversation'));
  world.model.push(done('All done'));
  const id = world.go({ conversationId: 'conv_9' });
  await world.run();
  const rows = world.chrome.storage.local.data.fsbConversationMessages.byConv.conv_9.messages;
  t.eq(rows.map((m) => [m.role, m.content, m.sessionId, m.terminal]), [['assistant', 'All done', id, true]], 'one terminal assistant message');
});

// ---- the page moves ----------------------------------------------------------------------
scenario('a navigation is waited out before the next call in the reply', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://a.test/', page: { loadMs: 2000 } });
  world.model.push(turn('', [call('navigate', { url: 'https://b.test/' }), call('read_page', {})]), done());
  const startedAt = world.clock.now();
  world.go({});
  await world.run();
  t.ok(tab.page.log[0].at - startedAt >= 2000, 'the read ran after the page finished loading (' + (tab.page.log[0].at - startedAt) + ' ms)');
  t.eq(answers(world, 1)[0], 'ok · page changed\naddress: https://b.test/', 'the navigation is reported with the new address');
});

// Found live: a navigation bounced back to the sign-in page it started on read as
// "ok · page changed" with no address, and the model took itself to be signed in.
scenario('a navigation names where it landed, and says when that is not the address asked for', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://shop.test/login' });
  tab.page.onNavigate = (moved) => {
    if (moved.url === 'https://shop.test/account') moved.url = 'https://shop.test/login';   // bounced back, as a sign-in wall does
    if (moved.url === 'https://www.shop.test/cart/') moved.url = 'https://shop.test/cart?from=nav';
  };
  world.model.push(turn('', [call('navigate', { url: 'https://shop.test/account' })]), turn('', [call('navigate', { url: 'https://www.shop.test/cart/' })]),
    turn('', [call('refresh', {})]), done());
  world.go({});
  await world.run();
  t.eq(answers(world, 1)[0], 'ok · page changed\naddress: https://shop.test/login\nThis is not the address asked for (https://shop.test/account): the site sent the page elsewhere. Read the page before going on.',
    'a navigation bounced back to where it started names the address and the bounce');
  t.eq(answers(world, 2)[0], 'ok · page changed\naddress: https://shop.test/cart?from=nav', 'www., a trailing slash and a query the site adds are still the address asked for');
  t.ok(/^ok[^\n]*\naddress: https:\/\/shop\.test\/cart\?from=nav$/.test(answers(world, 3)[0]), 'a reload names the address it is on (' + JSON.stringify(answers(world, 3)[0]) + ')');
});

// Found live: a size the list did not offer came back with "the element may have been
// removed", and the model went looking for a select that was there all along.
scenario('a missing option is not reported as a removed element', {}, async (t, world) => {
  const tab = world.addTab();
  const missing = 'No option matches "XXL". The options are: S | M | L';
  const removed = 'The element may have been removed or the page changed. Re-read the page content and use updated refs';
  tab.page.on.selectOption = () => ({ success: false, action: 'selectOption', error: missing, reason: missing, suggestions: [removed], elementSnapshot: null });
  tab.page.on.click = () => ({ success: false, action: 'click', error: 'Element not found', reason: 'Element not found', suggestions: [removed], elementSnapshot: null });
  world.model.push(turn('', [call('select_option', { selector: '#size', value: 'XXL' })]), turn('', [click('#gone')]), done());
  world.go({});
  await world.run();
  t.eq(answers(world, 1)[0], 'error: ' + missing, 'the options are named, with no hint to look for the list again');
  t.eq(answers(world, 2)[0], 'error: Element not found\nhint: ' + removed, 'a missing element keeps the hint');
});

scenario('after a navigation the page script is put back before the next call', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://a.test/' });
  const ensured = [];
  // A new document has no FSB script until one is injected.
  tab.page.onNavigate = (page) => { page.page.receiver = false; };
  world.setGlobal('ensureContentScriptInjected', async (tabId, retries) => { ensured.push([tabId, retries]); await waitOnClock(world, 2500); world.page(tabId).receiver = true; return true; });
  world.model.push(turn('', [call('navigate', { url: 'https://b.test/' }), call('read_page', {})]), done());
  world.go({});
  await world.run();
  t.eq(ensured, [[tab.id, 1]], 'the injection routine is called once for the tab');
  t.eq(answers(world, 1).map((text) => text.split('\n')[0]), ['ok · page changed', 'ok'], 'the read in the same reply reaches the new page');
});

// Found live on Wikipedia: a click on a search result moved the page, and the read after it was "not delivered".
scenario('after a click that moves the page, the page script is put back before the next call', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://a.test/results' });
  const ensured = [];
  tab.page.on.click = (params, ctx) => { ctx.navigate('https://a.test/article'); ctx.tab.page.receiver = false; return { success: true, clicked: '#first' }; };
  world.setGlobal('ensureContentScriptInjected', async (tabId, retries) => { ensured.push([tabId, retries]); await waitOnClock(world, 1500); world.page(tabId).receiver = true; return true; });
  world.model.push(turn('', [click('#first'), call('read_page', {})]), done());
  world.go({});
  await world.run();
  t.eq(ensured, [[tab.id, 1]], 'the injection routine is called once');
  t.eq(answers(world, 1).map((text) => text.split('\n')[0]), ['ok · page changed', 'ok'], 'the read in the same reply reaches the new page');
});

scenario('an address change between steps is pointed out', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://a.test/form' });
  world.model.push(
    turn('', [click('#submit')]),
    after(1000, say('Waiting for the page.')),
    after(1000, turn('', [call('read_page', {})])),
    done()
  );
  world.go({});
  world.clock.setTimeout(() => { tab.url = 'https://a.test/thanks'; }, 500);
  world.clock.setTimeout(() => { tab.url = 'https://a.test/receipt'; }, 1500);
  await world.run();
  t.ok(/Note: the page address changed to https:\/\/a\.test\/thanks since your last action/.test(said(world, 2)), 'a change seen before a model call becomes a note');
  t.ok(/^ok\nThe page address had already changed to https:\/\/a\.test\/receipt when this call ran/.test(answers(world, 3)[0]), 'a change during a model call is said with the next result');
});

scenario('capability calls reach the router', {}, async (t, world) => {
  world.addTab({ url: 'https://github.com/notifications' });
  const invoked = [];
  world.setGlobal('FsbCapabilitySearch', { search: (query, origin, limit) => [{ slug: 'github.notifications.list', readinessStatus: 't1-ready', query, origin, limit }] });
  world.setGlobal('FsbCapabilityRouter', { invoke: async (slug, params, context) => { invoked.push({ slug, params, context }); return slug === 'github.star' ? { success: false, code: 'RECIPE_DOM_FALLBACK_PENDING', error: 'RECIPE_DOM_FALLBACK_PENDING' } : { success: true, data: { unread: 3 } }; } });
  world.model.push(turn('', [call('search_capabilities', { query: 'list notifications' })]), turn('', [call('invoke_capability', { slug: 'github.notifications.list', params: { all: false } })]), turn('', [call('invoke_capability', { slug: 'github.star' })]), done('3 unread'));
  world.go({});
  await world.run();
  t.ok(/^ok\n.*"slug":"github\.notifications\.list".*"origin":"https:\/\/github\.com","limit":5/.test(answers(world, 1)[0]), 'the search ran against the tab\'s site');
  t.eq(invoked[0], { slug: 'github.notifications.list', params: { all: false }, context: { origin: 'https://github.com', tabId: world.sessionsTab, url: 'https://github.com/notifications', source: 'autopilot' } }, 'the router got the slug, the params and the tab');
  t.ok(/^ok · not checked\n.*"unread":3/.test(answers(world, 2)[0]), 'a successful capability is "not checked" and returns its data');
  t.eq(answers(world, 3)[0], 'error: not delivered\nThis capability is not available right now (RECIPE_DOM_FALLBACK_PENDING). Do the same task with the page tools.', 'a typed fallback says to use the page');
});

scenario('an unset attribute says so and points to the snapshot', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.getAttribute = (p) => ({ success: true, attribute: p.attribute, value: p.attribute === 'href' ? '/next' : null });
  world.model.push(turn('', [call('get_attribute', { selector: '#name', attribute: 'value' })]), turn('', [call('get_attribute', { selector: 'a', attribute: 'href' })]), turn('', [call('get_attribute', { selector: 'a', attribute: 'title' })]), done());
  world.go({});
  await world.run();
  t.eq(answers(world, 1)[0], 'ok\nThe element has no "value" attribute. What a field holds now, and whether a box is ticked, is not an attribute: get_page_snapshot shows it.', 'a typed value is not an attribute');
  t.eq(answers(world, 2)[0], 'ok\nvalue: /next', 'a set attribute reads back as its value');
  t.eq(answers(world, 3)[0], 'ok\nThe element has no "title" attribute.', 'any other unset attribute is just unset');
});

// Found in stage 3: the model wrote the answer, eleven books as a table, as
// text beside complete_task, whose summary only said "Listed all 11 books".
scenario('a closing call keeps the answer written beside it', {}, async (t, world) => {
  world.addTab();
  const table = '| # | Title | Price |\n|---|---|---|\n| 1 | It\'s Only the Himalayas | £45.17 |\n| 2 | Full Moon over Noah\'s Ark | £49.43 |';
  world.model.push(turn('', [call('read_page', {})]), turn('I found both books. Here is the list:\n' + table, [call('complete_task', { summary: 'Listed both books with their prices.' })]));
  const listed = world.go({ task: 'List the books and their prices' });
  await world.run();
  const end = only(t, world, listed);
  t.eq([end.outcome, end.result], ['success', 'Listed both books with their prices.\n\nI found both books. Here is the list:\n' + table], 'the summary, then the answer written beside the call');
  world.model.push(turn('Marking the task complete.', [call('complete_task', { summary: 'Sent the form and saw confirmation number 4821.' })]));
  const short = world.go({ sessionId: 'session_short', task: 'Send the contact form' });
  await world.run();
  t.eq(only(t, world, short).result, 'Sent the form and saw confirmation number 4821.', 'a line that only announces the call is left out');
  world.model.push(turn('Only the first page loaded. Its rows:\n' + table, [call('partial_task', { summary: 'Read page 1 of 3.', blocker: 'Page 2 does not load' })]));
  const partial = world.go({ sessionId: 'session_partial', task: 'List every row on all three pages' });
  await world.run();
  t.eq(only(t, world, partial).result.split('\n\n').slice(0, 3), ['Read page 1 of 3.', 'Only the first page loaded. Its rows:\n' + table, 'Blocker: Page 2 does not load'], 'a partial report keeps it too, before the blocker');
});

// Found in stage 3: blocked at a sign-in page, the model typed made-up
// passwords (admin, password) until the step limit.
scenario('a password field takes only text the task gives', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab({ url: 'https://shop.test/signin' });
  const refusal = 'This is a password field, and the task does not give this text. The autopilot never guesses a password.';
  tab.page.on.type = (p) => (p.refuseSecret === true && p.selector === '#password'
    ? { success: false, code: 'SECRET_NOT_GIVEN', error: refusal }
    : { success: true, hadEffect: true, actualValue: p.selector === '#password' ? '[hidden]' : p.text });
  world.model.push(turn('', [call('type_text', { selector: '#email', text: 'admin@shop.test' }), call('type_text', { selector: '#password', text: 'admin' })]),
    turn('', [call('partial_task', { summary: 'Reached the sign-in page.', blocker: 'The account needs a sign-in' })]));
  const guessed = world.go({ task: 'Change my display name to Dana W.', tabId: tab.id });
  await world.run();
  t.eq(tab.page.log.map((entry) => [entry.params.selector, entry.params.refuseSecret]), [['#email', true], ['#password', true]], 'text the task does not give goes out marked');
  t.eq(answers(world, 1), ['ok · value set\nfield now holds: "admin@shop.test"', 'error: ' + refusal], 'a field that is not secret still takes it; the password field refuses');
  t.ok(!sent(world, 1).includes('refuseSecret'), 'the mark never reaches the model');
  t.eq(only(t, world, guessed).outcome, 'partial', 'and the run ends naming the sign-in');
  tab.page.log.length = 0;
  world.model.push(turn('', [call('type_text', { selector: '#password', text: 'Tulip-42' })]), done('Signed in'));
  world.go({ sessionId: 'session_given', task: 'Sign in with dana@shop.test and the password Tulip-42', tabId: tab.id });
  await world.run();
  t.eq(tab.page.log.map((entry) => [entry.params.selector, entry.params.refuseSecret]), [['#password', undefined]], 'a password the task gives is typed');
});

// ---- what v0.9.99 gave the autopilot ------------------------------------------------
scenario('the saved-card tools reach the vault, tied to the run', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab({ url: 'https://shop.test/checkout' });
  const seen = [];
  world.setGlobal('fsbVaultFill', {
    listCards: async (input, hooks) => { seen.push(['list', input.tabId, input.sessionId, input.unlockInSidePanel, typeof (hooks && hooks.stillWanted)]); return { success: true, paymentMethods: [{ id: 'card_1', cardBrand: 'visa', last4: '4242' }] }; },
    fillCardInTab: async (tabId, id, send, input, hooks) => { seen.push(['fill', tabId, id, input.sessionId, hooks.stillWanted()]); return { success: true, filled: ['cardNumber'], last4: '4242' }; }
  });
  world.model.push(turn('', [call('list_payment_methods', {})]), turn('', [call('fill_payment_method', { paymentMethodId: 'card_1' })]), done());
  const id = world.go({});
  await world.run();
  t.eq(seen, [['list', tab.id, id, true, 'function'], ['fill', tab.id, 'card_1', id, true]], 'the vault gets the tab, the session and a live check that holds while the call is waited on');
  t.ok(/^ok\n.*"card_1"/.test(answers(world, 1)[0]), 'the listed cards reach the model');
  t.ok(/^ok/.test(answers(world, 2)[0]) && answers(world, 2)[0].includes('cardNumber'), 'the fill is reported');
  t.eq(only(t, world, id).outcome, 'success', 'the run goes on to finish');
});

scenario('a card approval that comes after the loop stopped waiting fills nothing', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab({ url: 'https://shop.test/checkout' });
  let held = null;
  let wantedLater = null;
  // The side panel never answers: the fill waits on the user for good.
  world.setGlobal('fsbVaultFill', { fillCardInTab: (tabId, id, send, input, hooks) => { held = hooks; return new Promise(() => {}); } });
  tab.page.on.readPage = () => { wantedLater = held && held.stillWanted(); return { success: true, text: 'Checkout' }; };
  world.model.push(turn('', [call('fill_payment_method', { paymentMethodId: 'card_1' })]), turn('', [call('read_page', {})]), done());
  world.go({});
  await world.run();
  t.ok(/^error: delivery unknown/.test(answers(world, 1)[0]), 'the call is left at its time cap');
  t.eq(wantedLater, false, 'while the run goes on, an approval that comes now is told the fill is no longer wanted');
});

scenario('filled secrets are hidden from results and from the request', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab({ page: { snapshot: '# Verify\n- [e1] textbox "Code" value "481516"' } });
  const scrubbed = [];
  const hide = (value) => JSON.parse(JSON.stringify(value).split('481516').join('[hidden]'));
  world.setGlobal('fsbSecretRegistry', {
    scrub: (tabId, value) => { scrubbed.push(JSON.stringify(value).includes('# Verify') ? tabId : 'other'); return hide(value); },
    scrubRequest: (body) => { scrubbed.push('request'); return hide(body); }
  });
  world.model.push(turn('', [call('get_page_snapshot', {})]), turn('', [because('Checking 481516')]), done());
  world.go({ task: 'Check the code field' });
  await world.run();
  t.ok(answers(world, 1)[0].includes('value "[hidden]"'), 'a snapshot the loop reads itself is scrubbed for its tab');
  t.eq(world.model.requests.some((r) => JSON.stringify(r.body).includes('481516')), false, 'the code never reaches the model');
  t.ok(scrubbed.includes(tab.id), 'the snapshot itself is scrubbed, for the tab the call ran on');
  t.eq([world.overlay.some((o) => o.visualReason === 'Checking [hidden]'), world.overlay.some((o) => (o.statusText + o.visualReason).includes('481516'))], [true, false], 'nor the status line on the page');
  t.eq(scrubbed.filter((x) => x === 'request').length, world.model.requests.length, 'and every request once more as it leaves');
});

scenario('a sign-in on a login page comes before the model call, as a note', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab({ url: 'https://mail.test/login' });
  const asked = [];
  world.model.push(turn('', [click('#inbox')]), done());
  const id = world.go({ options: { signInOnLoginPage: async (sessionId, session) => { asked.push([sessionId, session.tabId]); return asked.length === 1 ? 'FSB signed in to mail.test with a login saved in its vault.' : ''; } } });
  await world.run();
  t.eq(asked, [[id, tab.id], [id, tab.id]], 'checked before each model call');
  t.ok(said(world, 0).includes('FSB signed in to mail.test with a login saved in its vault.'), 'the note is in the first request');
  t.eq(occurrences(said(world, 1), 'FSB signed in'), 1, 'and said once');
});

scenario('a run stopped during the sign-in step never asks the model', { wires: ['xai'] }, async (t, world) => {
  world.addTab({ url: 'https://mail.test/login' });
  let id = null;
  // The side panel is asking for the vault PIN when the user stops the run:
  // handleStopAutomation marks the session stopped, cleans up and says so.
  const signInOnLoginPage = async () => { await waitOnClock(world, 3000); return 'FSB signed in to mail.test with a login saved in its vault.'; };
  const startedAt = world.clock.now();
  id = world.go({ options: { signInOnLoginPage } });
  world.clock.setTimeout(() => { world.activeSessions.get(id).status = 'stopped'; }, 1000);
  world.clock.setTimeout(() => { world.cleanupSession(id); world.get('fsbBroadcastAutomationLifecycle')({ action: 'automationComplete', sessionId: id, outcome: 'stopped', reason: 'user_stopped', stopped: true }); }, 1500);
  await world.run();
  t.eq(world.model.requests.length, 0, 'the model is never asked');
  t.eq(world.overlay.filter((status) => status.at >= startedAt + 1000 && status.phase === 'thinking').length, 0, 'and the overlay never says it is asking');
  t.eq(world.terminals(id).map((m) => m.reason), ['user_stopped'], 'the stop is the only ending');
});

scenario('each action is marked in the page recording, which ends with the run', { wires: ['xai'] }, async (t, world) => {
  const tab = world.addTab();
  const marks = [];
  world.setGlobal('FsbPageRecorderHost', {
    noteActionStart: async (input) => { marks.push(['start', input.driver, input.sessionId, input.tabId, input.tool, input.reason]); },
    noteActionEnd: async (input) => { marks.push(['end', input.tabId, input.tool, input.success]); },
    finalizeAutopilotSession: async (sessionId) => { marks.push(['final', sessionId]); }
  });
  tab.page.on.click = PAGE.notFound;
  world.model.push(turn('', [call('read_page', {}), because('Adding the mug to the basket', 'click', { selector: '#missing' })]), done());
  const id = world.go({});
  await world.run();
  t.eq(marks, [['start', 'autopilot', id, tab.id, 'read_page', 'Reading the page'], ['end', tab.id, 'read_page', true], ['start', 'autopilot', id, tab.id, 'click', 'Adding the mug to the basket'], ['end', tab.id, 'click', false], ['final', id]], 'start and end per call, then the end of the recording');
  t.ok(world.cleanups.length === 1 && world.cleanups[0].sessionId === id, 'the recording closes before the session is cleaned up');
});

scenario('a tab the run\'s own click opened is announced and can be entered', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://shop.test/' });
  const owned = [tab.id];
  const spawns = [];
  world.setGlobal('fsbAgentRegistryInstance', { getAgentTabs: () => owned.slice(), findAgentByTabId: () => 'agent_1', bindTab: async (agent, id) => { owned.push(id); return { success: true, ownershipToken: 'token_2' }; }, stampAgentNavigation: () => {} });
  world.setGlobal('FsbAgentTabSpawnProvenance', { begin: (input) => { spawns.push(['begin', input.agentId, input.openerTabId]); return 'spawn_1'; }, end: (token) => { spawns.push(['end', token]); } });
  const foreign = world.addTab({ url: 'https://bank.test/' });
  tab.page.on.click = () => { owned.push(world.addTab({ id: 555, url: 'https://shop.test/popup' }).id); return { success: true, hadEffect: true }; };
  world.model.push(turn('', [click('#open')]), turn('', [call('switch_tab', { tabId: foreign.id })]), turn('', [call('list_tabs', {})]), turn('', [call('switch_tab', { tabId: 555 })]), turn('', [click('#in-popup')]), turn('', [call('open_tab', { url: 'https://docs.test/' })]), done());
  const id = world.go({ agentId: 'agent_1', allowedTabs: [tab.id] });
  await world.run();
  t.eq(spawns.slice(0, 2), [['begin', 'agent_1', tab.id], ['end', 'spawn_1']], 'the click is bracketed so a tab it opens can be attributed');
  t.ok(/Note: a new tab opened \(tab 555: https:\/\/shop\.test\/popup\)\. Use switch_tab with tabId 555/.test(said(world, 1)), 'the new tab is announced');
  t.ok(/^error: Tab \d+ is not one of this task's tabs/.test(answers(world, 2)[0]), 'a tab outside the task is refused');
  const listed = answers(world, 3)[0];
  t.ok(listed.includes('tab ' + tab.id + ' (current)') && listed.includes('tab 555') && !listed.includes('bank.test'), 'list_tabs shows only the task\'s tabs');
  t.eq(world.actions(555), ['click'], 'after switch_tab the click goes to the new tab');
  const opened = Array.from(world.tabs.values()).find((x) => x.url === 'https://docs.test/');
  t.ok(owned.includes(opened.id), 'open_tab binds the new tab to the agent');
  t.eq(only(t, world, id).tabId, opened.id, 'and the run ends there');
  t.eq(world.injections, [], 'the loop injects no single script file into a tab (that would double the page\'s message listener)');
});

scenario('a tab that cannot be reserved is closed again and the run stays put', {}, async (t, world) => {
  const tab = world.addTab({ url: 'https://shop.test/' });
  world.setGlobal('fsbAgentRegistryInstance', { getAgentTabs: () => [tab.id], findAgentByTabId: () => 'agent_1', bindTab: async () => ({ success: false, error: 'This agent has reached its tab limit' }), stampAgentNavigation: () => {} });
  world.model.push(turn('', [call('open_tab', { url: 'https://docs.test/' })]), turn('', [click('#here')]), done());
  const id = world.go({ agentId: 'agent_1', allowedTabs: [tab.id] });
  await world.run();
  t.eq(answers(world, 1)[0].split('\n')[0], 'error: This agent has reached its tab limit', 'the model is told why');
  t.eq(Array.from(world.tabs.values()).some((x) => x.url === 'https://docs.test/'), false, 'the tab that could not be reserved is closed');
  t.eq([world.actions(tab.id), only(t, world, id).tabId], [['click'], tab.id], 'the run carries on in its own tab');
});

// ---- screenshots ------------------------------------------------------------------------
const SHOT = () => ({ success: true, image_data: 'QUJDRA==', mime_type: 'image/png', metadata: { capture_id: 'cap_' + Math.random().toString(36).slice(2), byte_length: 4, output_width: 8, output_height: 6 } });

scenario('a screenshot is sent once; Anthropic keeps it in history', { cdp: SHOT }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('capture_screenshot', {})]), turn('', [click('#x')]), done());
  world.go({});
  await world.run();
  const images = world.model.normalized().map((n) => n.turns.reduce((count, x) => count + x.images, 0));
  t.eq(images, world.provider === 'anthropic' ? [0, 1, 1] : [0, 1, 0], 'images per request');
  t.ok(answers(world, 1)[0].startsWith('ok\nThe screenshot is attached to this result.'), 'the result says where the image is');
  if (world.provider === 'xai') t.eq(world.model.requests[1].body.messages.slice(-1)[0].content[1].type, 'image_url', 'chat shape: a user message after the tool results');
  if (world.provider === 'anthropic') t.eq(world.model.requests[1].body.messages.slice(-1)[0].content[0].content.map((b) => b.type), ['text', 'image'], 'Anthropic shape: inside the tool result');
});

scenario('a Gemini screenshot is attached to the capture that took it', { wires: ['gemini'], cdp: SHOT }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [click('#a')]), turn('', [click('#b')]), turn('', [call('capture_screenshot', {})]), done());
  world.go({});
  await world.run();
  const turns = world.model.requests[3].body.contents;
  const withImage = turns.filter((c) => c.parts.some((p) => p.inlineData));
  t.eq(withImage.map((c) => c.parts.map((p) => (p.functionResponse ? p.functionResponse.name : (p.inlineData ? 'image' : 'text')))), [['capture_screenshot', 'image']], 'the image sits beside the screenshot\'s own result');
  const ids = turns.reduce((all, c) => all.concat(c.parts.filter((p) => p.functionResponse).map((p) => p.functionResponse.id)), []);
  t.eq([ids.length, new Set(ids).size], [3, 3], 'every result has its own id');
});

scenario('a run takes at most 12 screenshots', { wires: ['anthropic'], cdp: SHOT }, async (t, world) => {
  world.addTab();
  for (let i = 0; i < 13; i += 1) world.model.push(turn('', [call('capture_screenshot', {})]));
  world.model.push(done());
  world.go({});
  await world.run();
  t.ok(/^error: This run has reached its limit of 12 screenshots/.test(answers(world, 13)[0]), 'the thirteenth is refused');
  t.eq(world.cdpCalls.length, 12, 'and never captured');
});

scenario('a model that rejects images gets the request again without them', { cdp: SHOT, checks: { prefix: false } }, async (t, world) => {
  world.addTab();
  world.model.push(turn('', [call('capture_screenshot', {})]), fail(400, 'image input is not supported by this model'), done('Done without the picture'));
  const id = world.go({});
  await world.run();
  const images = world.model.normalized().map((n) => n.turns.reduce((count, x) => count + x.images, 0));
  t.eq(images, [0, 1, 0], 'sent once with the image, then without');
  t.ok(/Note: this model does not accept images, so the screenshot was not delivered/.test(said(world, 2)), 'the model is told the screenshot never arrived');
  t.eq(only(t, world, id).result, 'Done without the picture', 'the run goes on');
  world.model.push(turn('', [call('capture_screenshot', {})]), fail(400, 'image input is not supported by this model'), turn('', [call('capture_screenshot', {})]), done('ok'));
  world.go({ sessionId: 'session_again', task: 'Second' });
  await world.run();
  t.eq(world.cdpCalls.length, 2, 'after a rejection no further screenshot is captured');
  t.ok(/^error: This model does not accept images/.test(answers(world, 6)[0]), 'and the call says why');
});

// ---- stop --------------------------------------------------------------------------------
function stopScenario(name, options, script) {
  scenario('a stop ' + name + ' ends the run at once', options, async (t, world) => {
    const tab = world.addTab(Object.assign({ url: 'https://a.test/' }, options.tab));
    const plan = script(world, tab);
    const id = world.go(plan.spec || {});
    let stoppedAt = 0;
    let endedAt = null;
    world.started.then(() => { endedAt = world.clock.now(); });
    world.clock.setTimeout(() => { stoppedAt = world.clock.now(); world.userStop(id); }, plan.at);
    await world.run();
    t.eq(world.terminals(id).map((m) => m.reason), ['user_stopped'], 'the stop handler\'s message is the only terminal message');
    t.eq(endedAt, stoppedAt, 'the run ends at the moment of the stop, not when the wait it was in would have ended');
    t.eq(world.model.requests.filter((r) => r.at > stoppedAt).length, 0, 'no model call after the stop');
    t.eq(tab.page.log.filter((entry) => entry.at > stoppedAt).length, 0, 'no page action after the stop');
    t.eq(tab.page.log.map((entry) => entry.verb + ' ' + (entry.params.selector || '')), plan.reached, 'what had reached the page');
    t.eq(world.persisted.filter((entry) => entry.at >= stoppedAt).length, 0, 'the stopped session is not persisted again');
    t.eq(Object.keys(world.chrome.storage.session.data), [], 'nothing is left in session storage');
  });
}
const waitOnClock = (world, ms) => new Promise((resolve) => world.clock.setTimeout(resolve, ms));

stopScenario('during the model call', {}, (world) => {
  world.model.push(after(3000, turn('', [click('#late')])));
  return { at: 1000, reached: [] };
});
stopScenario('during a tool call', {}, (world, tab) => {
  tab.page.on.click = async () => { await waitOnClock(world, 5000); return { success: true, hadEffect: true }; };
  world.model.push(turn('', [click('#first'), click('#second')]));
  return { at: 1000, reached: ['click #first'] };
});
stopScenario('while a page loads', { tab: { page: { loadMs: 60000 } } }, (world) => {
  world.model.push(turn('', [call('navigate', { url: 'https://b.test/' }), call('read_page', {})]));
  return { at: 2000, reached: [] };
});
stopScenario('while waiting to retry', {}, (world) => {
  world.model.push(fail(429, 'rate limited'));
  return { at: 1000, reached: [] };
});
stopScenario('while the sign-in waits on the user', {}, (world) => {
  world.model.push();
  return { at: 1000, reached: [], spec: { options: { signInOnLoginPage: () => waitOnClock(world, 60000).then(() => 'FSB signed in') } } };
});
stopScenario('during the report', {}, (world) => {
  world.model.push(turn('', [click('#one')]), after(3000, say('The report')));
  return { at: 1000, reached: ['click #one'], spec: { maxIterations: 2 } };
});

scenario('a reply that arrives while a stop is in progress is dropped', {}, async (t, world) => {
  const tab = world.addTab();
  tab.page.on.click = async () => { await waitOnClock(world, 600); return { success: true, hadEffect: true }; };
  // handleStopAutomation marks the session stopped first, then waits on the overlay before it cleans up.
  const slowStop = (id) => {
    const from = world.clock.now();
    world.clock.setTimeout(() => { world.activeSessions.get(id).status = 'stopped'; }, 500);
    world.clock.setTimeout(() => { world.cleanupSession(id); world.get('fsbBroadcastAutomationLifecycle')({ action: 'automationComplete', sessionId: id, outcome: 'stopped', reason: 'user_stopped', stopped: true }); }, 1500);
    return from;
  };
  const late = [
    ['a claim', after(1000, done('Finished just in time'))],
    ['a refusal', after(1000, turn('No.', [], { stop: STOPS.refuse[world.provider] }))],
    ['a claim after an action that was running when the stop began', turn('', [click('#slow'), call('complete_task', { summary: 'Clicked and done' })])],
    ['a late read and claim', after(1000, turn('', [call('get_page_snapshot', {}), call('complete_task', { summary: 'Late completion' })]))]
  ];
  for (const [what, reply] of late) {
    world.model.push(reply);
    const before = world.actions(tab.id).length;
    const id = world.go({ sessionId: 'session_' + what.split(' ')[1] + '_' + what.length, task: 'Task with ' + what });
    slowStop(id);
    await world.run();
    t.eq(world.terminals(id).map((m) => m.reason), ['user_stopped'], what + ': the stop is the only ending');
    if (what === 'a late read and claim') t.eq(world.actions(tab.id).slice(before), [], what + ': nothing in the late reply reaches the page');
  }
});

scenario('a tab closed during a model call ends the run at once', {}, async (t, world) => {
  world.addTab();
  world.model.push(after(3000, done('Finished')));
  const id = world.go({});
  let endedAt = null;
  world.started.then(() => { endedAt = world.clock.now(); });
  const startedAt = world.clock.now();
  // What the tabs.onRemoved handler does: send the terminal message, mark the session stopped, drop it. No abort.
  world.clock.setTimeout(() => {
    const session = world.activeSessions.get(id);
    world.get('fsbBroadcastAutomationLifecycle')({ action: 'automationComplete', sessionId: id, outcome: 'stopped', reason: 'tab_closed', stopped: true });
    session.status = 'stopped';
    world.activeSessions.delete(id);
  }, 500);
  await world.run();
  t.eq(world.terminals(id).map((m) => m.reason), ['tab_closed'], 'the handler\'s message is the only one');
  t.eq(endedAt - startedAt, 500, 'the run stops waiting on the model as soon as it hears that message');
});

scenario('a session closed by something else gets one terminal message', {}, async (t, world) => {
  world.addTab();
  world.model.push(after(3000, turn('', [click('#late')])));
  const id = world.go({});
  world.clock.setTimeout(() => { world.activeSessions.delete(id); }, 1000);
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.stopped], ['stopped', 'session_closed', true], 'reported as closed');
  t.eq(world.actions(), [], 'the late reply\'s click never ran');
});

scenario('a session ended by something that sends no message still gets one', {}, async (t, world) => {
  world.addTab();
  world.model.push(after(3000, turn('', [click('#late')])));
  const id = world.go({});
  // What handleCloseTab does: mark the session stopped and clean it up, with no terminal message.
  world.clock.setTimeout(() => { world.activeSessions.get(id).status = 'stopped'; world.cleanupSession(id); }, 1000);
  const startedAt = world.clock.now();
  await world.run();
  const end = only(t, world, id);
  t.eq([end.outcome, end.reason, end.at - startedAt], ['stopped', 'session_closed', 9000], 'after waiting 8 s for someone else to say so, the run says it');
  t.eq(world.actions(), [], 'nothing ran after the session was taken away');
});

// ---- one task per tab -----------------------------------------------------------------------
scenario('a second run on a busy tab is refused and the first is undisturbed', {}, async (t, world) => {
  const tab = world.addTab();
  world.model.push(after(5000, turn('', [click('#go')])), done('First finished'));
  const first = world.go({ task: 'First' });
  let second = null;
  world.clock.setTimeout(() => { second = world.go({ task: 'Second', sessionId: 'session_second', tabId: tab.id }); }, 1000);
  await world.run();
  const refused = only(t, world, second);
  t.eq([refused.action, refused.reason, refused.error], ['automationError', 'tab_busy', 'Another task is already running in this tab. Stop it, or wait for it to finish, then try again.'], 'the second run is refused with the reason');
  t.eq(only(t, world, first).result, 'First finished', 'the first run finishes normally');
  t.eq(world.model.requests.length, 2, 'the second run never called the model');
  t.eq(world.overlayEnds.filter((entry) => entry.at < world.terminals(first)[0].at).length, 0, 'the first run\'s overlay was not cleared by the second');
});

scenario('a run in another tab does not make this tab busy', {}, async (t, world) => {
  const one = world.addTab({ url: 'https://one.test/' });
  const two = world.addTab({ url: 'https://two.test/' });
  world.model.push(after(5000, done('First finished')), after(1000, done('Second finished')));
  const first = world.go({ task: 'First', tabId: one.id });
  let second = null;
  world.clock.setTimeout(() => { second = world.go({ task: 'Second', sessionId: 'session_two', tabId: two.id }); }, 1000);
  await world.run();
  t.eq([only(t, world, first).result, only(t, world, second).result], ['First finished', 'Second finished'], 'both run to the end');
  const busy = world.get('FsbLoop').tabBusy;
  const sessions = new Map([['a', { status: 'running', tabId: 5, _nextLoop: true }], ['b', { status: 'completed', tabId: 6, _nextLoop: true }], ['c', { status: 'running', tabId: 7 }]]);
  t.eq([busy(sessions, 5), busy(sessions, 5, 'a'), busy(sessions, 6), busy(sessions, 7), busy(sessions, 8)], [true, false, false, false, false], 'busy means: another session, running, in this tab, whose loop has started');
});

scenario('a tab the old loop is working in counts as busy', { checks: { terminals: false } }, async (t, world) => {
  const tab = world.addTab();
  world.newSession({ sessionId: 'session_old', tabId: tab.id, task: 'Old loop task', extra: { agentState: { iterationCount: 2 } } });
  const id = world.go({ sessionId: 'session_new', task: 'New', tabId: tab.id });
  await world.run();
  t.eq(only(t, world, id).reason, 'tab_busy', 'refused');
  t.eq(world.activeSessions.has('session_old'), true, 'the old session is left alone');
});

// ---- the restart marker ------------------------------------------------------------------------
scenario('a marker in session storage says what the run is doing', {}, async (t, world) => {
  const tab = world.addTab();
  const marker = () => H.clone(Object.values(world.chrome.storage.session.data).find((value) => value && value.action !== undefined) || null);
  const seen = {};
  tab.page.on.click = () => { seen.tool = marker(); seen.session = H.clone(world.activeSessions.get(seen.id)._inFlightAction); return { success: true, hadEffect: true }; };
  tab.page.on.readPage = () => { seen.read = marker(); return { success: true, text: 'text' }; };
  world.model.push(() => { seen.model = marker(); return turn('', [click('#pay'), call('read_page', {})]); }, done());
  seen.id = world.go({});
  await world.run();
  t.eq([seen.model.sessionId, seen.model.step, seen.model.action], [seen.id, 1, { phase: 'model' }], 'during the model call: the step being chosen');
  t.eq([seen.tool.step, seen.tool.action], [1, { phase: 'tool', tool: 'click', label: 'Clicking #pay' }], 'during an action: the action');
  t.eq(seen.session, { phase: 'tool', tool: 'click', label: 'Clicking #pay' }, 'the session carries the same for the MCP heartbeat');
  t.eq(seen.read.action, null, 'a read is not an action in flight');
  t.eq(Object.keys(world.chrome.storage.session.data).filter((key) => key.indexOf('fsb_run_') === 0), [], 'the marker is removed when the run ends');
});

// ---- after a worker restart -------------------------------------------------------------------------
const IN_FLIGHT = { phase: 'tool', tool: 'click', label: 'Clicking #pay' };
const RESTART_TEXT = 'The browser restarted the extension while "Clicking #pay" was in progress, so this run could not continue. That action may or may not have finished. Check the page before running the task again.';
const OLD_RESTART_TEXT = 'Session interrupted by service worker restart. Automation cannot resume.';

// Runs background.js's own restoreSessionsFromStorage against `sessionStorage`,
// as a freshly started service worker would.
async function restartWorker(env, sessionStorage) {
  const world = env.make({ files: ['utils/mcp-task-store.js'].concat(H.NEXT_FILES), session: sessionStorage });
  try {
    const stubs = {
      activeSessions: world.activeSessions, conversationSessions: new Map(), persistSession: world.persistSession,
      removePersistedSession: async (id) => world.chrome.storage.session.remove('session_' + id),
      restoreConversationSessions: async () => {}, restorePersistedMcpVisualSessions: async () => {}
    };
    for (const name of Object.keys(stubs)) world.setGlobal(name, stubs[name]);
    world.setGlobal('fsbPersistTerminalMessageToConversation', world.cut('fsbPersistTerminalMessageToConversation'));
    world.setGlobal('fsbRecordInterruptedRun', world.cut('fsbRecordInterruptedRun'));
    await world.cut('restoreSessionsFromStorage')();
    await world.run();
    return { lifecycle: world.lifecycle, session: H.clone(world.chrome.storage.session.data), local: H.clone(world.chrome.storage.local.data) };
  } finally { world.dispose(); }
}

scenario('after a worker restart the message names the action that was in flight', { wires: ['xai'], standalone: true }, async (t, env) => {
  // A run that is cut off in the middle of a click. Keep what session storage held at that moment.
  const first = env.make({ files: H.NEXT_FILES });
  let stored = null;
  let id = null;
  try {
    const tab = first.addTab();
    tab.page.on.click = () => new Promise(() => {});
    first.model.push(turn('', [click('#pay')]));
    id = first.startNext({ task: 'Pay the invoice', conversationId: 'conv_r', options: { driver: env.driver } });
    await first.persistSession(id, first.activeSessions.get(id));   // handleStartAutomation persists the session before the loop starts
    first.clock.setTimeout(() => { stored = H.clone(first.chrome.storage.session.data); first.userStop(id); }, 1000);
    await first.run();
  } finally { first.dispose(); }
  t.eq(stored['fsb_run_' + id].action, IN_FLIGHT, 'the marker names the click');
  // The MCP heartbeat had written a snapshot for this run, under the session id.
  stored.fsbRunTaskRegistry = { v: 1, records: { [id]: { task_id: id, agent_id: 'agent_7', status: 'in_progress', started_at: 1, last_heartbeat_at: 2, originating_mcp_call_id: 'mcp_1', target_tab_id: 100, current_step: 1, ai_cycle_count: 1, last_dom_hash: null, in_flight_action: null } } };
  const after = await restartWorker(env, stored);
  t.eq(after.lifecycle.map((m) => [m.action, m.sessionId, m.reason, m.stopped, m.result]), [['automationComplete', id, 'service_worker_restart', true, RESTART_TEXT]], 'one terminal message, naming the click');
  t.eq(after.local.fsbConversationMessages.byConv.conv_r.messages.map((m) => [m.role, m.content, m.sessionId, m.terminal]), [['assistant', RESTART_TEXT, id, true]], 'the same text is in the conversation log');
  const snapshot = after.session.fsbRunTaskRegistry.records[id];
  t.eq([snapshot.status, snapshot.in_flight_action, snapshot.agent_id, snapshot.final_result.sw_evicted, snapshot.final_result.message], ['partial', IN_FLIGHT, 'agent_7', true, RESTART_TEXT], 'the MCP task snapshot says what was in flight');
  t.eq(Object.keys(after.session).filter((key) => key.indexOf('fsb_run_') === 0), [], 'the marker is removed');
  t.eq(after.session['session_' + id].status, 'stopped', 'the session is stored as stopped, so the next wake says nothing');
});

scenario('without a marker the restart message is the old one', { wires: ['xai'], standalone: true }, async (t, env) => {
  const stored = { session_old_1: { sessionId: 'old_1', task: 'Old loop task', tabId: 100, status: 'running', startTime: 1, conversationId: 'conv_o', commandCount: 1 } };
  const after = await restartWorker(env, stored);
  t.eq(after.lifecycle.map((m) => [m.reason, m.result, m.outcomeDetails.summary]), [['service_worker_restart', OLD_RESTART_TEXT, OLD_RESTART_TEXT]], 'the old loop\'s text is unchanged');
  t.eq(after.local.fsbConversationMessages, undefined, 'and nothing is written to the conversation log');
});

scenario('the MCP task snapshot is written by session id and found by agent id', { wires: ['xai'], standalone: true }, async (t, env) => {
  if (env.loader !== loaders[0] || env.driver !== drivers[0]) return;   // does not depend on loader or driver
  const clock = H.createClock();
  const area = () => { const data = {}; return { data, get: async (keys) => { const out = {}; for (const key of [].concat(keys === null || keys === undefined ? Object.keys(data) : keys)) if (key in data) out[key] = H.clone(data[key]); return out; }, set: async (items) => { Object.assign(data, H.clone(items)); }, remove: async (keys) => { for (const key of [].concat(keys)) delete data[key]; } }; };
  const chrome = { runtime: { id: 'fsb-test', lastError: null, onMessage: { addListener() {}, removeListener() {} } }, storage: { session: area(), local: area() }, alarms: { create: async () => {}, clear: async () => true, getAll: async () => [] } };
  const activeSessions = new Map([['session_42', { iterationCount: 3, tabId: 5, _inFlightAction: IN_FLIGHT }]]);
  const context = vm.createContext({
    chrome, activeSessions, console: { log() {}, warn() {}, error() {}, info() {}, debug() {} }, EventTarget, CustomEvent, Promise, Math,
    Date: class extends Date { static now() { return clock.now(); } },
    WebSocket: class { constructor() { this.readyState = 0; } send() {} close() {} },
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    fsbAutomationLifecycleBus: new EventTarget(),
    dispatchMcpMessageRoute: async () => ({ success: true, sessionId: 'session_42', agentId: 'agent_7' })
  });
  vm.runInContext(H.readExtension('utils/mcp-task-store.js'), context);
  vm.runInContext(H.readExtension('ws/mcp-bridge-client.js', fault) + '\nthis.__client = mcpBridgeClient;', context);
  const client = context.__client;
  client._send = () => {};
  const flush = async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
  const record = () => (chrome.storage.session.data.fsbRunTaskRegistry || { records: {} }).records.session_42;
  const pending = client._handleStartAutomation({ task: 'Pay the invoice' }, 'mcp_1');
  await flush();
  t.eq([record().task_id, record().agent_id, record().status, record().in_flight_action], ['session_42', 'agent_7', 'in_progress', null], 'the first snapshot is keyed by session id and names the agent');
  clock.fireNext();   // the 30 s heartbeat
  await flush();
  t.eq([clock.now() % 60000, record().in_flight_action, record().current_step], [30000, IN_FLIGHT, 3], 'a heartbeat records the action in flight');
  const found = await client._handleGetTaskSnapshot({ agentId: 'agent_7' });
  t.eq([found.success, found.snapshot && found.snapshot.task_id, found.in_flight_action], [true, 'session_42', IN_FLIGHT], 'a lookup by agent id finds it, with the action in flight');
  t.eq((await client._handleGetTaskSnapshot({ agentId: 'agent_other' })).snapshot, null, 'another agent finds nothing');
  context.fsbAutomationLifecycleBus.dispatchEvent(new CustomEvent('automationComplete', { detail: { action: 'automationComplete', sessionId: 'session_42', outcome: 'success', result: 'Paid' } }));
  const settled = await pending;
  await flush();
  t.eq([settled.status, record().status, record().in_flight_action, record().agent_id], ['success', 'complete', null, 'agent_7'], 'the terminal snapshot clears it');
  t.eq((await client._handleGetTaskSnapshot({ agentId: 'agent_7' })).snapshot, null, 'a finished task is not returned for a later lookup by agent id');
});

scenario('background.js runs the new loop for every task', { wires: ['xai'], standalone: true }, async (t, env) => {
  if (env.loader !== loaders[0] || env.driver !== drivers[0]) return;   // reads source text only
  const source = H.readExtension('background.js', fault);
  t.ok(source.includes("importScripts('ai/tool-executor.js');\ntry { importScripts('ai/agent-loop-next.js'); } catch (e) {"), 'the loop is loaded after the tool executor, inside a try');
  t.eq([source.includes("'ai/agent-loop.js'"), /\brunAgentLoop\(/.test(source), source.includes('createSessionHooks')], [false, false, false], 'the old loop and its hook pipeline are gone');
  // fsbLoopEngine came back in the pi engine plan: 'pi' picks ai/agent-loop-pi.js,
  // anything else the next loop (tests/agent-loop-pi-e2e.test.js covers the pi side).
  t.ok(/const loopEngine = storedSettings\.fsbLoopEngine === 'pi' \? \(typeof FsbPiLoop === 'undefined' \? null : FsbPiLoop\) : FsbLoop;/.test(source), 'the next loop runs unless fsbLoopEngine is pi');
  const start = source.slice(source.indexOf('async function handleStartAutomation('), source.indexOf('async function handleStopAutomation('));
  t.ok(/if \(typeof FsbLoop === 'undefined' \|\| !FsbLoop \|\| typeof FsbLoop\.run !== 'function'\) \{\s+throw new Error\(/.test(start), 'a loop that did not load is refused, not replaced');
  t.ok(/source: source \|\| null\s+\};\s+Promise\.resolve\(loopEngine\.run\(sessionId, loopOptions\)\)/.test(start), 'every task runs the loop, told whether an MCP call waits on it');
  t.eq(/extractCompaniesFromTask/.test(start), false, 'no task is rewritten before the loop sees it');
  const guard = start.indexOf("if (typeof FsbLoop.tabBusy === 'function' && FsbLoop.tabBusy(activeSessions, targetTabId)) {\n      throw new Error(FsbLoop.BUSY_TEXT);");
  t.ok(guard > 0 && guard < start.indexOf('const sessionData = {'), 'a busy tab is refused before a session is created');
  t.eq(H.importOrder(H.NEXT_FILES).slice(-2), ['ai/tool-executor.js', 'ai/agent-loop-next.js'], 'load order');
  t.eq([source.includes("importScripts('ai/ai-integration.js');"), H.readExtension('ai/ai-integration.js').includes("importScripts('ai/ai-providers.js');"), H.readExtension('ai/ai-providers.js').includes("importScripts('ai/universal-provider.js');")], [true, true, true], 'the provider code the loop calls arrives through ai-integration.js, as the harness assumes');
});

// ---- loading ---------------------------------------------------------------------------------------
// These build their own worlds: the CommonJS loader shares one realm, so two
// of its worlds cannot be alive at once.
scenario('a module that fails to load leaves no half-defined loop', { wires: ['xai'], standalone: true }, async (t, env) => {
  const broken = env.make({ files: H.NEXT_FILES, overrides: { 'ai/loop-tools.js': (source) => 'throw new Error("planted load fault");\n' + source } });
  try {
    t.eq([broken.loadErrors.length, /planted load fault/.test(String(broken.loadErrors[0]))], [1, true], 'the guarded load failed');
    t.eq(broken.get('FsbLoop'), undefined, 'FsbLoop is not defined, so background.js refuses the task');
    t.eq(typeof broken.get('executeTool'), 'function', 'and the rest of the worker still loaded');
  } finally { broken.dispose(); }
});

scenario('four new globals, a small core, and nothing a service worker lacks', { wires: ['xai'], checks: { shape: false, terminals: false } }, async (t, world) => {
  if (world.loader === 'worker') {
    const without = H.createWorld({ loader: 'worker', provider: 'xai', files: H.BASE_FILES });
    try {
      const before = new Set(without.globalNames());
      t.eq(world.globalNames().filter((name) => !before.has(name)).sort(), ['FsbLoop', 'FsbLoopContext', 'FsbLoopProvider', 'FsbLoopTools'], 'exactly four new globals');
    } finally { without.dispose(); }
  }
  const source = (rel) => fs.readFileSync(path.join(H.EXTENSION_ROOT, rel), 'utf8');
  const lines = source('ai/agent-loop-next.js').split('\n').length - 1;
  t.ok(lines <= 450, 'the core is at most 450 lines (it is ' + lines + ')');
  const forbidden = [/\bwindow\.[A-Za-z_$]/, /\bdocument\.[A-Za-z_$]/, /\blocalStorage\b/, /\bXMLHttpRequest\b/, /\beval\(/, /new Function\(/, /^\s*(import|export)\s/m, /Promise\.withResolvers/, /Array\.fromAsync/, /\b(Object|Map)\.groupBy/, /\.(union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/, /\bprocess\.[a-z]/, /\bBuffer\./];
  for (const rel of NEW_FILES) {
    const code = source(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
    t.eq(forbidden.filter((pattern) => pattern.test(code)).map(String), [], rel + ' uses nothing a Chrome 116 service worker lacks');
    t.ok(/^\(function init\w+\(root\) \{\n {2}'use strict';/m.test(code.trim()), rel + ' is one function, so it adds no top-level names');
  }
});

// ---- runner -----------------------------------------------------------------------------------
async function runOne(s, loader, driver, provider) {
  const failures = [];
  const t = {
    ok: (condition, message) => { if (!condition) failures.push(message); },
    eq: (actual, expected, message) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push(message + ' (expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual) + ')'); }
  };
  const modelName = s.model !== undefined ? s.model : 'test-model-1';
  let world = null;
  try {
    if (s.standalone) {
      stray = failures;
      await s.run(t, { loader, driver, provider, modelName, make: (extra) => H.createWorld(Object.assign({ loader, provider, model: modelName, overrides: fault }, extra)) });
      return failures;
    }
    world = H.createWorld({ loader, provider, model: modelName, files: H.NEXT_FILES, local: s.local, cdp: s.cdp, overrides: fault });
    world.modelName = modelName;
    stray = failures;
    world.go = (spec) => {
      const id = world.startNext(Object.assign({}, spec, { options: Object.assign({ driver }, spec && spec.options) }));
      world.sessionsTab = world.activeSessions.get(id).tabId;
      return id;
    };
    if (world.loadErrors.length) throw world.loadErrors[0];
    await s.run(t, world);
    invariants(t, world, s);
  } catch (error) {
    failures.push('threw: ' + (error && error.stack ? error.stack.split('\n').slice(0, 4).join(' | ') : error));
  } finally {
    if (world) world.dispose();
  }
  return failures;
}

// An error nothing caught fails the scenario that was running instead of
// ending the whole suite.
let stray = null;
for (const event of ['unhandledRejection', 'uncaughtException']) {
  process.on(event, (error) => {
    const text = event + ': ' + (error && error.stack ? error.stack.split('\n').slice(0, 3).join(' | ') : error);
    if (stray) stray.push(text); else { process.stderr.write(text + '\n'); process.exit(1); }
  });
}

// A scenario that waits on something that never comes empties the event loop,
// and node would end with code 0 before the last scenario ran.
let finished = false;
process.on('beforeExit', () => {
  if (finished) return;
  process.stdout.write('\n=== The suite ended before its last scenario finished: a scenario waited on something that never came ===\n');
  process.exit(1);
});

(async () => {
  let passed = 0;
  let failed = 0;
  for (const s of scenarios) {
    for (const loader of loaders) {
      for (const driver of drivers) {
        for (const provider of s.wires) {
          const failures = await runOne(s, loader, driver, provider);
          const label = '[' + loader + '/' + driver + '/' + provider + '] ' + s.name;
          if (failures.length === 0) { passed += 1; if (process.env.FSB_VERBOSE) process.stdout.write('  PASS: ' + label + '\n'); } else { failed += 1; process.stdout.write('  FAIL: ' + label + '\n' + failures.map((f) => '        ' + f + '\n').join('')); }
        }
      }
    }
  }
  finished = true;
  // Exit once the output is written: to a pipe (the fault runner) writes are
  // asynchronous on macOS, and a long failure report would be cut short.
  process.stdout.write('\n=== Results: ' + passed + ' passed, ' + failed + ' failed (' + scenarios.length + ' scenarios; loaders: ' + loaders.join(', ') + '; drivers: ' + drivers.join(', ') + ') ===\n',
    () => process.exit(failed === 0 ? 0 : 1));
})();
