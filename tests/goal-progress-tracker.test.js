/**
 * Unit tests for ai/goal-progress-tracker.js + integration with detectStuck()
 *
 * Phase 227-02: validates the windowed unique-state-vector tracker that
 * fires reasonCode=stuck_no_goal_progress when actions vary but no
 * semantic progress is made (e.g. open/close dropdown loop with varying
 * selectors that bypasses the action-repetition detector).
 *
 * Run: node tests/goal-progress-tracker.test.js
 */

'use strict';

const {
  GoalProgressTracker,
  getOverrideThreshold,
  TASK_TYPE_THRESHOLDS
} = require('../extension/ai/goal-progress-tracker.js');
const { detectStuck } = require('../extension/ai/agent-loop.js');
const { STUCK_REASONS } = require('../extension/ai/turn-result.js');

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log('  PASS:', msg);
  } else {
    failed++;
    console.error('  FAIL:', msg);
  }
}

function assertEqual(actual, expected, msg) {
  assert(
    actual === expected,
    msg + ' (expected: ' + JSON.stringify(expected) + ', got: ' + JSON.stringify(actual) + ')'
  );
}

// ---------------------------------------------------------------------------
// Tracker behavior
// ---------------------------------------------------------------------------

console.log('\n--- Test 1: new GoalProgressTracker starts empty ---');
{
  const t = new GoalProgressTracker();
  assertEqual(t.urls.size, 0, 'urls set is empty');
  assertEqual(t.focusedElements.size, 0, 'focusedElements set is empty');
  assertEqual(t.actionOutcomes.size, 0, 'actionOutcomes set is empty');
  assertEqual(t.lastGrowthIteration, 0, 'lastGrowthIteration starts at 0');
}

console.log('\n--- Test 2: record() updates lastGrowthIteration on any new signal ---');
{
  const t = new GoalProgressTracker();
  t.record({ iteration: 1, url: 'https://a.test/' });
  assertEqual(t.lastGrowthIteration, 1, 'new url updates lastGrowthIteration');
  t.record({ iteration: 2, url: 'https://a.test/', focusedElementId: '#btn' });
  assertEqual(t.lastGrowthIteration, 2, 'new focused element updates lastGrowthIteration');
  t.record({ iteration: 3, url: 'https://a.test/', focusedElementId: '#btn', actionOutcomeKey: 'click:ok:fx' });
  assertEqual(t.lastGrowthIteration, 3, 'new outcome key updates lastGrowthIteration');
  // No new signal -> no growth
  t.record({ iteration: 4, url: 'https://a.test/', focusedElementId: '#btn', actionOutcomeKey: 'click:ok:fx' });
  assertEqual(t.lastGrowthIteration, 3, 'no new signal leaves lastGrowthIteration unchanged');
}

console.log('\n--- Test 3: hasProgressed returns true while currentIteration - lastGrowth < windowSize ---');
{
  const t = new GoalProgressTracker();
  t.record({ iteration: 1, url: 'https://a.test/' });
  assertEqual(t.hasProgressed(1, 8), true, 'hasProgressed(1,8) true at growth iteration');
  assertEqual(t.hasProgressed(8, 8), true, 'hasProgressed(8,8) still true at boundary (8-1<8)');
  assertEqual(t.hasProgressed(9, 8), false, 'hasProgressed(9,8) false once gap reaches windowSize');
}

console.log('\n--- Test 4: 8 iterations of identical (url, focused, outcome) -> hasProgressed false ---');
{
  const t = new GoalProgressTracker();
  for (let i = 1; i <= 8; i++) {
    t.record({ iteration: i, url: 'https://a.test/', focusedElementId: '#x', actionOutcomeKey: 'click:ok:fx' });
  }
  // First record (iteration 1) added all three signals; iterations 2-8 add nothing.
  assertEqual(t.lastGrowthIteration, 1, 'lastGrowthIteration stuck at first growth');
  assertEqual(t.hasProgressed(9, 8), false, 'after 8 stagnant iterations, hasProgressed(9,8) false');
}

console.log('\n--- Test 5: new URL after stagnation resets the no-progress window ---');
{
  const t = new GoalProgressTracker();
  for (let i = 1; i <= 7; i++) {
    t.record({ iteration: i, url: 'https://a.test/', focusedElementId: '#x', actionOutcomeKey: 'click:ok:fx' });
  }
  assertEqual(t.lastGrowthIteration, 1, 'stagnant after first record');
  t.record({ iteration: 8, url: 'https://b.test/', focusedElementId: '#x', actionOutcomeKey: 'click:ok:fx' });
  assertEqual(t.lastGrowthIteration, 8, 'new url at iteration 8 resets growth pointer');
  assertEqual(t.hasProgressed(8, 8), true, 'hasProgressed true again after url reset');
}

console.log('\n--- Test 6: getOverrideThreshold per task type ---');
{
  assertEqual(getOverrideThreshold('form_fill'), 16, 'form_fill -> 16');
  assertEqual(getOverrideThreshold('form'), 16, 'form alias -> 16');
  assertEqual(getOverrideThreshold('data_entry'), 12, 'data_entry -> 12');
  assertEqual(getOverrideThreshold('search'), 8, 'unknown task type -> default 8');
  assertEqual(getOverrideThreshold(null), 8, 'null task type -> default 8');
  assertEqual(getOverrideThreshold(undefined), 8, 'undefined task type -> default 8');
}

console.log('\n--- Test 7: toJSON / fromJSON round-trip ---');
{
  const t = new GoalProgressTracker();
  t.record({ iteration: 1, url: 'https://a.test/' });
  t.record({ iteration: 2, url: 'https://b.test/', focusedElementId: '#x', actionOutcomeKey: 'click:ok:fx' });
  const json = t.toJSON();
  assert(Array.isArray(json.urls) && json.urls.length === 2, 'toJSON serialises urls as array');
  assert(Array.isArray(json.focusedElements) && json.focusedElements.length === 1, 'toJSON serialises focusedElements');
  assert(Array.isArray(json.actionOutcomes) && json.actionOutcomes.length === 1, 'toJSON serialises actionOutcomes');
  assertEqual(json.lastGrowthIteration, 2, 'toJSON preserves lastGrowthIteration');

  const t2 = GoalProgressTracker.fromJSON(json);
  assertEqual(t2.urls.size, 2, 'fromJSON rehydrates urls set');
  assertEqual(t2.focusedElements.size, 1, 'fromJSON rehydrates focusedElements set');
  assertEqual(t2.actionOutcomes.size, 1, 'fromJSON rehydrates actionOutcomes set');
  assertEqual(t2.lastGrowthIteration, 2, 'fromJSON preserves lastGrowthIteration');
  // round-trip is functionally equivalent
  assertEqual(t2.hasProgressed(3, 8), true, 'rehydrated tracker reports progress correctly');
}

// ---------------------------------------------------------------------------
// detectStuck integration (Task 2 behaviors)
// ---------------------------------------------------------------------------

function makeSession(extra) {
  var s = {
    agentState: {
      consecutiveNoChangeCount: 0,
      actionFingerprints: [],
      stuckWarningCount: 0,
      iterationCount: 0
    },
    actionHistory: [],
    iterationCount: 0
  };
  if (extra) {
    Object.keys(extra).forEach(function (k) { s[k] = extra[k]; });
  }
  return s;
}

// Build varying-selector mutation results that DO NOT trigger action-repetition
// (each iteration uses a different selector so the fingerprint changes) and DO
// NOT change url/outcome class -- the canonical PROMPT-10 dropdown loop pattern.
function varyingDropdownResultsAt(iter) {
  // alternating selectors so the (tool, target) fingerprint differs each iter
  var selector = (iter % 2 === 0) ? '#dropdown-open' : '#dropdown-close';
  return [{
    callId: 'c-' + iter,
    name: 'click',
    args: { selector: selector },
    result: { success: true, hadEffect: true }
  }];
}

console.log('\n--- Integration Test 1: varying-selector loop fires stuck_no_goal_progress ---');
{
  const session = makeSession();
  let outcome = null;
  for (let i = 1; i <= 12; i++) {
    session.agentState.iterationCount = i;
    session.iterationCount = i;
    session.lastKnownUrl = 'https://app.test/page';
    outcome = detectStuck(session, varyingDropdownResultsAt(i));
  }
  assertEqual(outcome.isStuck, true, 'varying-selector dropdown loop reported as stuck');
  assertEqual(
    outcome.reasonCode,
    STUCK_REASONS.NO_GOAL_PROGRESS,
    'reasonCode = NO_GOAL_PROGRESS (action-repetition did NOT fire because selectors varied)'
  );
  assert(
    typeof outcome.hint === 'string' && outcome.hint.indexOf('stuck_no_goal_progress') !== -1,
    'hint mentions stuck_no_goal_progress'
  );
}

console.log('\n--- Integration Test 2: action-repetition wins precedence over no-goal-progress ---');
{
  // Same selector every iteration -> action-repetition force-stops at iteration 5.
  const session = makeSession();
  let outcome = null;
  for (let i = 1; i <= 6; i++) {
    session.agentState.iterationCount = i;
    session.iterationCount = i;
    session.lastKnownUrl = 'https://app.test/page';
    outcome = detectStuck(session, [{
      callId: 'c-' + i,
      name: 'click',
      args: { selector: '#dropdown' },
      result: { success: true, hadEffect: true }
    }]);
  }
  // After 6 iterations of identical fingerprint, action-repetition wins.
  assertEqual(
    outcome.reasonCode,
    STUCK_REASONS.ACTION_REPETITION,
    'reasonCode = ACTION_REPETITION (more specific signal wins)'
  );
}

console.log('\n--- Integration Test 3: new URL between iterations resets no-progress counter ---');
{
  const session = makeSession();
  // 7 iterations of stagnation
  for (let i = 1; i <= 7; i++) {
    session.agentState.iterationCount = i;
    session.iterationCount = i;
    session.lastKnownUrl = 'https://app.test/page';
    detectStuck(session, varyingDropdownResultsAt(i));
  }
  // Iteration 8: new URL -> growth -> not stuck by no-progress
  session.agentState.iterationCount = 8;
  session.iterationCount = 8;
  session.lastKnownUrl = 'https://app.test/different';
  const outcome = detectStuck(session, varyingDropdownResultsAt(8));
  assert(
    outcome.reasonCode !== STUCK_REASONS.NO_GOAL_PROGRESS,
    'new URL prevents NO_GOAL_PROGRESS fire'
  );
}

console.log('\n--- Integration Test 4: form_fill task-type override raises threshold to 16 ---');
{
  const session = makeSession({ taskType: 'form_fill' });
  let outcome = null;
  // At iteration 12 a default-windowed (8) tracker would already fire,
  // but form_fill override (16) should keep us OK.
  for (let i = 1; i <= 12; i++) {
    session.agentState.iterationCount = i;
    session.iterationCount = i;
    session.lastKnownUrl = 'https://app.test/form';
    outcome = detectStuck(session, varyingDropdownResultsAt(i));
  }
  assert(
    outcome.reasonCode !== STUCK_REASONS.NO_GOAL_PROGRESS,
    'form_fill override prevents NO_GOAL_PROGRESS fire at iteration 12'
  );
}

console.log('\n--- Integration Test 5: PASS-style varied-progress task does not false-positive ---');
{
  const session = makeSession();
  // Each iteration: new URL + new selector -> tracker keeps growing
  let outcome = null;
  for (let i = 1; i <= 12; i++) {
    session.agentState.iterationCount = i;
    session.iterationCount = i;
    session.lastKnownUrl = 'https://app.test/page-' + i;
    outcome = detectStuck(session, [{
      callId: 'c-' + i,
      name: 'click',
      args: { selector: '#unique-' + i },
      result: { success: true, hadEffect: true }
    }]);
  }
  assert(
    outcome.reasonCode !== STUCK_REASONS.NO_GOAL_PROGRESS,
    'normal varied task never trips stuck_no_goal_progress'
  );
}

console.log('\n--- Test 8: the service worker sees the threshold helper ---');
{
  // A worker realm: `self` is the global, and there is no `window` or `module`.
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const trackerSource = fs.readFileSync(path.join(__dirname, '../extension/ai/goal-progress-tracker.js'), 'utf8');
  const agentLoopSource = fs.readFileSync(path.join(__dirname, '../extension/ai/agent-loop.js'), 'utf8');
  const worker = vm.createContext({});
  vm.runInContext('var self = this;', worker);
  vm.runInContext(trackerSource, worker);
  assertEqual(typeof worker.getGoalProgressOverrideThreshold, 'function', 'getGoalProgressOverrideThreshold is a worker global');
  assertEqual(typeof worker.GoalProgressTracker, 'function', 'GoalProgressTracker is a worker global');
  // The lookup agent-loop.js does at load time, run in that realm.
  const at = agentLoopSource.indexOf('var _al_getGoalProgressOverrideThreshold');
  assert(at >= 0, 'found the threshold lookup in agent-loop.js');
  const end = agentLoopSource.indexOf('});', at);
  assert(end > at, 'found the end of the threshold lookup');
  vm.runInContext('var _al_goalProgress;\n' + agentLoopSource.slice(at, end + 3), worker);
  assertEqual(worker._al_getGoalProgressOverrideThreshold('form'), 16, 'agent-loop.js resolves the form window to 16 in the worker');

  // A page realm keeps the window attachment and gains nothing on self.
  const page = vm.createContext({});
  vm.runInContext('var window = this; var self = { marker: true };', page);
  vm.runInContext(trackerSource, page);
  assertEqual(typeof page.getGoalProgressOverrideThreshold, 'function', 'page realm still attaches to window');
  assertEqual(page.self.getGoalProgressOverrideThreshold, undefined, 'page realm does not also attach to self');
}

console.log('\n--- Integration Test 6: a form task gets the form window when no task type is set ---');
{
  // Runs the alternating-dropdown loop (no goal progress after iteration 2)
  // and returns the first iteration that reports NO_GOAL_PROGRESS, or null.
  const firstNoProgress = (session, iterations) => {
    for (let i = 1; i <= iterations; i++) {
      session.agentState.iterationCount = i;
      session.iterationCount = i;
      session.lastKnownUrl = 'https://app.test/form';
      const outcome = detectStuck(session, varyingDropdownResultsAt(i));
      if (outcome.reasonCode === STUCK_REASONS.NO_GOAL_PROGRESS) return i;
    }
    return null;
  };

  // Tasks that ask to fill in or submit a form, including phrasings the prompt
  // builder's classifier files under shopping, career, gaming or email.
  const formTasks = [
    'Fill out the contact form with my details',
    'Fill out the contact form with my name, email and phone number',
    'Complete the checkout form with my shipping address',
    'Fill out the order form for 3 items',
    'Apply to this job and fill in all the fields',
    'Fill in the display name field',
    'Submit the signup form',
    'Please sign up for the newsletter',
    'Create an account using the sign-up page',
    'Submitting the survey is the last step',
    'FORMS: there are two of them on this page'
  ];
  for (const task of formTasks) {
    assertEqual(firstNoProgress(makeSession({ task: task }), 12), null, 'form window (no stop by iteration 12): ' + JSON.stringify(task));
  }

  // Tasks that only contain "form" or "fill" inside another word keep 8.
  const otherTasks = [
    'Search for wireless headphones',
    'Get the information from this page',
    'Summarize the performance review document',
    'Go to the platform settings page',
    'Change the date format to ISO',
    'Find the refill price',
    'Book a flight to Boston'
  ];
  for (const task of otherTasks) {
    const firedAt = firstNoProgress(makeSession({ task: task }), 12);
    assert(firedAt !== null && firedAt <= 10, 'default window (fired at ' + firedAt + '): ' + JSON.stringify(task));
  }

  // No task text, or a task that is not a string, keeps the default.
  assert(firstNoProgress(makeSession({}), 12) !== null, 'no task: default window');
  assert(firstNoProgress(makeSession({ task: { text: 'fill the form' } }), 12) !== null, 'a non-string task: default window');

  // An assigned task type is used as is.
  assertEqual(firstNoProgress(makeSession({ task: 'Search for wireless headphones', taskType: 'form_fill' }), 12), null, 'an assigned session.taskType wins over the task text');
  const assigned = firstNoProgress(makeSession({ task: 'Fill out the contact form', taskType: 'search' }), 12);
  assert(assigned !== null && assigned <= 10, 'an assigned non-form type keeps 8 even for form words (fired at ' + assigned + ')');

  // A follow-up command replaces session.task on the same session, and the
  // window follows it. The last growth was at iteration 2, so with the form
  // window nothing is reported before iteration 18; with 8 it would be at once.
  const followUp = makeSession({ task: 'Search for wireless headphones' });
  assert(firstNoProgress(followUp, 12) !== null, 'the first command keeps the default window');
  followUp.task = 'Now fill out the contact form';
  let reported = null;
  for (let i = 13; i <= 17 && reported === null; i++) {
    followUp.agentState.iterationCount = i;
    followUp.iterationCount = i;
    if (detectStuck(followUp, varyingDropdownResultsAt(i)).reasonCode === STUCK_REASONS.NO_GOAL_PROGRESS) reported = i;
  }
  assertEqual(reported, null, 'after the task changes to a form task, the same session gets the form window');

  // The check leaves nothing behind on the session.
  const plain = makeSession({ task: 'Fill out the contact form' });
  firstNoProgress(plain, 1);
  assertEqual(Object.keys(plain).filter((k) => /task/i.test(k)).sort().join(','), 'task', 'no task-type field is added to the session');
}

console.log('\n=== Results: ' + passed + ' passed, ' + failed + ' failed ===');
process.exit(failed > 0 ? 1 : 0);
