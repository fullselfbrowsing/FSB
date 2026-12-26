'use strict';

/**
 * The website assistant's server side: configuration, search, the answer loop against a
 * fake model, the microphone's recordings, the per-IP and spending limits, and what is
 * (not) stored and logged.
 */

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const server = path.join(root, 'showcase', 'server');
const Database = require(path.join(server, 'node_modules', 'better-sqlite3'));
const express = require(path.join(server, 'node_modules', 'express'));
const { initializeDatabase } = require(path.join(server, 'src/db/schema.js'));
const { CONTRACT } = require(path.join(server, 'src/concierge/contract.js'));
const { loadConciergeConfig, OPENROUTER_URL, DEFAULT_MODEL } = require(path.join(server, 'src/concierge/config.js'));
const { CONTRACT: TRIAL } = require(path.join(server, 'src/trial/contract.js'));
const { loadTrialConfig } = require(path.join(server, 'src/trial/config.js'));
const { createKnowledge, loadKnowledge } = require(path.join(server, 'src/concierge/knowledge.js'));
const { createFigures } = require(path.join(server, 'src/concierge/figures.js'));
const { systemPrompt, toolDefinitions } = require(path.join(server, 'src/concierge/prompt.js'));
const { plainAnswer, questionBoundUsd, NOTHING_FOUND } = require(path.join(server, 'src/concierge/agent.js'));
const ledger = require(path.join(server, 'src/concierge/ledger.js'));
const createConciergeRouter = require(path.join(server, 'src/routes/concierge.js'));
const createPublicStatsRouter = require(path.join(server, 'src/routes/public-stats.js'));
const Queries = require(path.join(server, 'src/db/queries.js'));
const activeTracker = require(path.join(server, 'src/telemetry/active-tracker.js'));
const taskTokens = require(path.join(server, 'src/telemetry/task-tokens.js'));
const { createGlobalJsonParser } = require(path.join(server, 'src/middleware/global-json-parser.js'));
const facts = require(path.join(server, 'src/concierge/facts.json'));

const KEY = 'sk-test-0123456789';
const QUIET = { log() {}, warn() {} };
const INDEX = {
  v: 1,
  pages: [
    { id: 'home', path: '/', title: 'Home', depth: true, sections: ['Give your agent a real browser.', 'Works with the agents you already run'] },
    { id: 'support', path: '/support', title: 'Support', depth: true, sections: ['Support', 'Common Issues'] },
    { id: 'privacy', path: '/privacy', title: 'Privacy Policy', depth: true, sections: ['Privacy Policy', 'What FSB can read'] },
    { id: 'release-notes', path: '/release-notes', title: 'Release notes', note: 'the latest version is 1.0.0', depth: false, sections: ['1.0.0', '0.9.95'] },
    {
      id: 'stats', path: '/stats', title: 'Public usage statistics', depth: false, sections: ['Stars', 'Commits', 'Active now', 'Tokens', 'Popular'],
      views: ['stars-cumulative', 'commits-cumulative', 'fsb-active-now', 'fsb-tokens', 'fsb-popular-mcp'],
    },
  ],
  docs: [{ id: 'doc-clients', title: 'Setup for each AI client', url: 'https://github.com/x' }],
  chunks: [
    { p: 'home', h: 'Give your agent a real browser.', s: 0, x: 'FSB hands your agent the Chrome you are already signed into.' },
    { p: 'support', h: 'Common Issues: Extension not connecting', s: 1, x: 'Reload the extension and run the doctor command.' },
    { p: 'privacy', h: 'What FSB can read: Usage statistics', s: 1, x: 'FSB sends anonymous usage statistics by default.' },
    { p: 'doc-clients', h: 'Setup for each AI client: Zed', s: 0, x: 'Zed reads its context servers from settings.json.' },
    { p: 'stats', h: 'Stats: Stars', s: 0, x: 'How many GitHub stars the repository has, over time.' },
    { p: 'stats', h: 'Stats: Commits', s: 1, x: 'How many commits the repository has, over time.' },
    { p: 'stats', h: 'Stats: Active now', s: 2, x: 'A globe with the places where installs were last seen.' },
    { p: 'stats', h: 'Stats: Tokens', s: 3, x: 'How many tokens tasks used, over time.' },
    { p: 'stats', h: 'Stats: Popular', s: 4, x: 'Which agents people use.' },
  ],
};

const env = (more = {}) => ({ CONCIERGE_ENABLED: 'true', CONCIERGE_API_KEY: KEY, ...more });

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

test('the assistant is off until it is switched on and there is a key', () => {
  assert.equal(loadConciergeConfig({}, { log: QUIET }).status, 'disabled');
  assert.equal(loadConciergeConfig({ CONCIERGE_ENABLED: 'yes', CONCIERGE_API_KEY: KEY }, { log: QUIET }).status, 'disabled');
  // Jev's key is for Jev alone, and the trial's switch is not the assistant's.
  const without = loadConciergeConfig({ CONCIERGE_ENABLED: 'true', JEV_API_KEY: KEY }, { log: QUIET });
  assert.deepEqual([without.status, without.problems], ['not_configured', ['TRIAL_API_KEY']]);
  assert.equal(loadConciergeConfig({ TRIAL_ENABLED: 'true', TRIAL_API_KEY: KEY }, { log: QUIET }).status, 'disabled');
  const ok = loadConciergeConfig(env(), { log: QUIET });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.upstreamUrl, OPENROUTER_URL);
  assert.deepEqual([ok.model, ok.fallbackModel], [DEFAULT_MODEL, null]);
});

test('it runs on the free trial\'s model and key unless it is given its own', () => {
  const lines = [];
  const log = { log: (line) => lines.push(line), warn: (line) => lines.push(line) };
  const load = (more) => loadConciergeConfig({ CONCIERGE_ENABLED: 'true', TRIAL_API_KEY: KEY, ...more }, { log });
  assert.equal(DEFAULT_MODEL, TRIAL.CHAT_MODEL);

  const shared = load();
  assert.deepEqual([shared.status, shared.apiKey, shared.model, shared.fallbackModel], ['ok', KEY, TRIAL.CHAT_MODEL, null]);
  assert.match(lines[0], /key=TRIAL_API_KEY$/);
  const trial = loadTrialConfig({ TRIAL_ENABLED: 'true', TRIAL_API_KEY: KEY, TRIAL_CHAT_MODEL: 'vendor/next' }, { log: QUIET });
  assert.equal(load({ TRIAL_CHAT_MODEL: 'vendor/next' }).model, trial.chatModel, 'one setting changes the model of both');
  // The money stays apart: neither ceiling moves the other.
  assert.deepEqual([shared.monthlyUsdCap, load({ TRIAL_MONTHLY_USD_CAP: '3' }).monthlyUsdCap], [15, 15]);

  const own = load({ CONCIERGE_API_KEY: 'sk-own-0123456789', CONCIERGE_MODEL: 'vendor/own', TRIAL_CHAT_MODEL: 'vendor/next' });
  assert.deepEqual([own.apiKey, own.model], ['sk-own-0123456789', 'vendor/own']);
  // A setting of its own that is wrong is named, not passed over for the trial's.
  assert.deepEqual(load({ CONCIERGE_API_KEY: 'short' }).problems, ['CONCIERGE_API_KEY']);
  assert.deepEqual(load({ TRIAL_API_KEY: 'short', TRIAL_CHAT_MODEL: 'no slash' }).problems, ['TRIAL_CHAT_MODEL', 'TRIAL_API_KEY']);
  assert.ok(lines.every((line) => !line.includes(KEY) && !line.includes('sk-own')));
});

test('its microphone runs on the trial\'s speech model, and "none" takes it away', () => {
  const load = (more) => loadConciergeConfig(env(more), { log: QUIET });
  assert.deepEqual([load().speechModel, load().speechUrl], [TRIAL.SPEECH_MODEL, 'https://openrouter.ai/api/v1/audio/transcriptions']);
  assert.equal(load({ TRIAL_SPEECH_MODEL: 'openai/whisper-next' }).speechModel, 'openai/whisper-next');
  assert.equal(load({ TRIAL_SPEECH_MODEL: 'openai/whisper-next', CONCIERGE_SPEECH_MODEL: 'openai/whisper-own' }).speechModel, 'openai/whisper-own');
  const without = load({ CONCIERGE_SPEECH_MODEL: 'none' });
  assert.deepEqual([without.status, without.speechModel], ['ok', null]);
  assert.deepEqual(load({ CONCIERGE_SPEECH_MODEL: 'vendor/ears' }).problems, ['CONCIERGE_SPEECH_MODEL']);
  assert.equal(load({ CONCIERGE_UPSTREAM_URL: 'http://127.0.0.1:9/v1' }).speechUrl, 'http://127.0.0.1:9/v1/audio/transcriptions');
});

test('the key never shows, and a bad value is named but not quoted', () => {
  const lines = [];
  const log = { log: (line) => lines.push(line), warn: (line) => lines.push(line) };
  const config = loadConciergeConfig(env(), { log });
  assert.equal(config.apiKey, KEY);
  assert.ok(!JSON.stringify(config).includes(KEY) && !require('node:util').inspect(config).includes(KEY));
  loadConciergeConfig(env({ CONCIERGE_MODEL: 'secret model' }), { log });
  assert.match(lines[1], /config invalid: CONCIERGE_MODEL$/);
  assert.ok(lines.every((line) => !line.includes(KEY) && !line.includes('secret model')));
});

test('only OpenRouter is an upstream; a loopback fake is refused in production', () => {
  const at = (url, more) => loadConciergeConfig(env({ CONCIERGE_UPSTREAM_URL: url, ...more }), { log: QUIET }).status;
  assert.equal(at('http://127.0.0.1:9/v1'), 'ok');
  assert.equal(at('http://127.0.0.1:9/v1', { NODE_ENV: 'production' }), 'not_configured');
  assert.equal(at('https://example.com/v1'), 'not_configured');
  assert.equal(at(`${OPENROUTER_URL}/`), 'not_configured');
});

test('limits out of range fall back to the defaults', () => {
  const config = loadConciergeConfig(env({ CONCIERGE_IP_PER_DAY: '-4', CONCIERGE_DAILY_USD_CAP: 'lots', CONCIERGE_MONTHLY_USD_CAP: '20', CONCIERGE_FALLBACK_MODEL: 'none' }), { log: QUIET });
  assert.deepEqual([config.ipPerDay, config.dailyUsdCap, config.monthlyUsdCap, config.fallbackModel], [100, 1, 20, null]);
});

// ---------------------------------------------------------------------------
// Knowledge and prompt
// ---------------------------------------------------------------------------

const knowledge = createKnowledge(INDEX, facts);

test('the search finds an answer under the words a visitor uses', () => {
  const first = (question) => knowledge.search(question)[0].heading;
  assert.match(first('is there an iphone app?'), /iPhone/);
  assert.match(first('how much does it cost'), /cost/);
  assert.match(first('does it run on firefox'), /Firefox/);
  assert.match(first('is there a safari version'), /Safari/);
  assert.match(first('who made this'), /Who made FSB/);
  assert.match(first('what is fsb'), /What is FSB/);
  assert.match(first('the extension is not connecting'), /not connecting|Extension not connecting/);
  assert.match(first('zed settings.json'), /Zed/);
  assert.deepEqual(knowledge.search('qqqqzzzz'), []);
});

test('every curated answer points at a page and section that exist in the built site', () => {
  const pages = new Set(['home', 'android', 'about', 'support', 'privacy', 'release-notes', 'legal']);
  for (const fact of facts) {
    assert.ok(fact.h && fact.x && fact.x.length <= 700, fact.h);
    assert.ok(fact.page === undefined || pages.has(fact.page), `${fact.h}: ${fact.page}`);
    assert.ok(!/\b\d+ (?:MCP )?tools\b/.test(fact.x), `${fact.h} hard-codes a tool count`);
  }
});

test('a question carries a few passages, never the site', () => {
  const prompt = systemPrompt(knowledge);
  const big = createKnowledge({ ...INDEX, chunks: Array.from({ length: 900 }, (_, at) => ({ p: 'home', h: 'Browser', s: 0, x: `browser ${at} ${'word '.repeat(140)}` })) }, facts);
  assert.equal(systemPrompt(big), prompt, 'more text on the site does not grow the prompt');
  const passages = big.search('browser');
  assert.ok(passages.length <= 5 && passages.map((p) => p.text).join('').length < 4000);
  assert.ok(prompt.length + JSON.stringify(toolDefinitions(knowledge)).length < 6000);
});

test('the views of Stats are sections like any other, the first one too', () => {
  assert.match(systemPrompt(knowledge), /\nstats: Public usage statistics \(sections: 0 Stars; 1 Commits; 2 Active now; 3 Tokens; 4 Popular\)/);
  assert.match(systemPrompt(knowledge), /\nsupport: Support \(sections: 1 Common Issues\)/);
  assert.match(systemPrompt(knowledge), /\nrelease-notes: Release notes, the latest version is 1\.0\.0\n/);
  assert.deepEqual([knowledge.search('where is the globe?')[0].page, knowledge.search('where is the globe?')[0].section], ['stats', 2]);
});

test('a number on Stats is read when someone asks, on any page', () => {
  let stars = 215;
  const live = createKnowledge(INDEX, facts, { figures: (view) => (view === 'stars-cumulative' ? `${stars} stars in total.` : '') });
  const answer = (question) => live.search(question, { page: 'support' })[0].text;
  assert.equal(answer('how many stars are there'), 'How many GitHub stars the repository has, over time. Right now: 215 stars in total.');
  stars = 216;
  assert.match(answer('how many stars are there'), /Right now: 216 stars in total\.$/);
  assert.match(live.readPage('stats').text, /Right now: 216 stars in total\.\s+Stats: Commits\nHow many commits/);
  assert.equal(live.readPage('stats').text.match(/Right now/g).length, 1, 'a view without a figure says nothing');
});

test('the numbers are the ones the page itself is sent, under the same rules', async () => {
  const db = new Database(':memory:');
  initializeDatabase(db);
  const queries = new Queries(db);
  const app = express();
  app.use('/api/public-stats', createPublicStatsRouter(db, queries));
  const listener = http.createServer(app);
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
  const page = async (address) => (await fetch(`http://127.0.0.1:${listener.address().port}/api/public-stats/${address}`)).json();
  const HOUR = 60 * 60 * 1000;
  const now = Date.now();
  const ago = (hours) => new Date(now - hours * HOUR).toISOString();
  try {
    const empty = createFigures({ queries });
    for (const view of [...INDEX.pages.at(-1).views, 'no-such-view', 'constructor']) assert.equal(empty(view), '', view);

    queries.upsertGithubCacheRow('stars', JSON.stringify([ago(24 * 40), ago(24 * 20), ago(30), ago(2)].map((at) => ({ starred_at: at }))), null, now, 200, null, null);
    queries.upsertGithubCacheRow('commits', JSON.stringify([ago(1), ago(5), ago(24 * 50)].map((date, at) => ({ sha: `c${at}`, commit: { author: { date }, committer: { date } } }))), null, now, 200, null, null);
    const install = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
    const today = new Date(now).toISOString().slice(0, 10);
    for (const n of [1, 2, 3]) {
      queries.upsertRollupDailyRow(install(n), today, 10, 5, 2, 1);
      queries.insertTelemetryEventRow(`e${n}`, install(n), now - HOUR, n === 3 ? 'Codex' : 'Claude', 'm', 10, 5, 2, 'periodic', 'hash', now - HOUR);
      activeTracker.recordSeen(install(n), n, now, 'hash', 2);
    }
    queries.upsertGlobalAggregateV2.run(today, 3, 30, 15, 6, '[]', '[]', '[]', now, 2, 3);
    const receipt = { client: 'Claude', task_type: 'fsb_only', source: 'measured', cached: null, estimator_version: null, low: null, high: null };
    const minute = Math.floor(now / 60000) * 60000;
    taskTokens.record(db, { ...receipt, install_uuid: install(1), task_id: 'a', tokens: 4_200_000, completed_minute: minute - 40 * HOUR }, 'hash', now);
    taskTokens.record(db, { ...receipt, install_uuid: install(1), task_id: 'b', tokens: 1_250_000, completed_minute: minute - HOUR }, 'hash', now);

    const figures = createFigures({ queries });
    const [stars, commits, headline] = [await page('github/stars'), await page('github/commits'), await page('global')];
    assert.deepEqual([stars.total, commits.total, commits.last_30_days], [4, 3, 2]);
    assert.equal(figures('stars-cumulative'), '4 stars in total, 2 more than seven days ago.');
    assert.equal(figures('commits-cumulative'), '3 commits in total, 2 of them in the last 30 days.');
    assert.deepEqual([headline.active_users_now, headline.active_agents_now, headline.users_365d], [3, 6, 3]);
    assert.equal(figures('fsb-active-now'), `3 users active, 6 agents at work, 3 users in the past 365 days, ${headline.agent_days_since_active_v2} agent-days.`);
    assert.deepEqual([headline.session_tokens.cumulative.tokens, headline.session_tokens.last_24h.tokens], [5_450_000, 1_250_000]);
    assert.match(figures('fsb-tokens'), /^5\.5 million tokens since [A-Z][a-z]+ \d+, \d{4}, 1\.3 million of them in the last 24 hours\.$/);
    assert.equal(figures('fsb-popular-mcp'), `users of each in the last 7 days: ${headline.popular_mcp_clients.map(({ label, uniq }) => `${label} ${uniq}`).join(', ')}.`);

    // A day later nothing of it is quoted any more, as the page shows none of it then.
    const later = createFigures({ queries, now: () => now + 25 * HOUR });
    assert.equal(later('stars-cumulative') + later('commits-cumulative') + later('fsb-tokens') + later('fsb-popular-mcp'), '');
    // A history with gaps says so, and a broken row says nothing.
    queries.upsertGithubCacheRow('commits', JSON.stringify([{ sha: 'c', commit: { author: { date: ago(1) }, committer: { date: ago(1) } } }]), null, now, 200, null, null, false);
    assert.equal(createFigures({ queries })('commits-cumulative'), 'at least 1 commits in total, at least 1 of them in the last 30 days.');
    queries.upsertGithubCacheRow('stars', '{oops', null, now, 200, null, null);
    assert.equal(createFigures({ queries })('stars-cumulative'), '');
    db.close();
    assert.equal(createFigures({ queries })('fsb-tokens'), '', 'a database that fails costs the figure, not the answer');
  } finally {
    activeTracker._resetForTest();
    await new Promise((resolve) => { listener.closeAllConnections(); listener.close(resolve); });
  }
});

test('no index means no assistant, and one line in the log', () => {
  const lines = [];
  assert.equal(loadKnowledge([path.join(root, 'nowhere.json')], { log: { warn: (line) => lines.push(line) } }), null);
  assert.equal(lines.length, 1);
});

test('answers are plain text', () => {
  assert.equal(plainAnswer('**Yes.** See [the guide](https://x.y) and run `npx fsb`.'), 'Yes. See the guide and run npx fsb.');
  assert.equal(plainAnswer('<think>hmm</think>It is free.'), 'It is free.');
  assert.equal(plainAnswer('It is free.<tool_call>{"name":"x"}'), 'It is free.');
  assert.equal(plainAnswer('## Title\n- one\n- two'), 'Title\none\ntwo');
  assert.equal(plainAnswer('x'.repeat(5000)).length, CONTRACT.LIMITS.ANSWER_CHARS);
});

// ---------------------------------------------------------------------------
// The route
// ---------------------------------------------------------------------------

/** What Whisper says of a clip, in OpenRouter's shape. */
const heard = (text, more = {}) => Response.json({ text, language: 'english', segments: [{ id: 0, text, no_speech_prob: 0.01, avg_logprob: -0.2, tokens: [1, 2] }], usage: { seconds: 10, cost: 0.00011 }, ...more });

/** A model that plays back rounds, each a list of stream chunks. `speech` answers the clips. */
function fakeModel(rounds, speech = () => heard('Is it free?')) {
  const requests = [];
  const recordings = [];
  const queue = [...rounds];
  const fetchImpl = async (url, init) => {
    if (url.endsWith('/audio/transcriptions')) {
      recordings.push({ url, headers: init.headers, form: init.body });
      return speech(init);
    }
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const round = queue.length > 1 ? queue.shift() : queue[0];
    if (round.silent) return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('left'))));
    if (round.status) return new Response(round.body ?? '', { status: round.status });
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(': OPENROUTER PROCESSING\n\n'));
        for (const chunk of round.chunks) controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
        if (round.hang) return;
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
  return { fetchImpl, requests, recordings };
}

const says = (...parts) => parts.map((content) => ({ choices: [{ delta: { content } }] }));
const calls = (name, args, id = 'c1', index = 0) => {
  const json = JSON.stringify(args);
  return [
    { choices: [{ delta: { tool_calls: [{ index, id, function: { name, arguments: json.slice(0, 5) } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index, function: { arguments: json.slice(5) } }] } }] },
  ];
};
const ends = (cost = 0.0003, finish = 'stop') => [{ choices: [{ delta: {}, finish_reason: finish }] }, { choices: [], usage: { prompt_tokens: 2500, completion_tokens: 60, ...(cost === null ? {} : { cost }) } }];

/** A recording as the page sends it: silence, for what is in it is the fake's business. */
function clip(seconds, { rate = 16000, channels = 1, bits = 16 } = {}) {
  const samples = Buffer.alloc(Math.round(seconds * 32000));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + samples.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(channels, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * channels * bits / 8, 28);
  head.writeUInt16LE(channels * bits / 8, 32);
  head.writeUInt16LE(bits, 34);
  head.write('data', 36);
  head.writeUInt32LE(samples.length, 40);
  return Buffer.concat([head, samples]);
}

async function start(rounds, { more = {}, now, known = knowledge, production = false, speech } = {}) {
  const db = new Database(':memory:');
  initializeDatabase(db);
  const model = fakeModel(rounds, speech);
  const lines = [];
  const log = { log: (line) => lines.push(line), warn: (line) => lines.push(line) };
  const app = express();
  app.set('trust proxy', 1);
  app.use(createGlobalJsonParser());
  const config = loadConciergeConfig(env(more), { log: QUIET });
  app.use('/api/concierge', createConciergeRouter({ db, config, knowledge: known, fetchImpl: model.fetchImpl, now, log, production }));
  const listener = http.createServer(app);
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${listener.address().port}`;
  const ask = (body, { ip = '203.0.113.7', origin = base, signal, type = 'application/json' } = {}) => fetch(`${base}/api/concierge/ask`, {
    method: 'POST',
    headers: { 'Content-Type': type, 'X-Forwarded-For': ip, ...(origin === null ? {} : { Origin: origin }) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    signal,
  });
  const say = (recording = clip(1), { ip = '203.0.113.7', origin = base, type = 'audio/wav' } = {}) => fetch(`${base}/api/concierge/speech`, {
    method: 'POST', headers: { 'Content-Type': type, 'X-Forwarded-For': ip, ...(origin === null ? {} : { Origin: origin }) }, body: recording,
  });
  const status = async () => (await fetch(`${base}/api/concierge/status`)).json();
  const close = () => new Promise((resolve) => { listener.closeAllConnections(); listener.close(() => { db.close(); resolve(); }); });
  return { db, base, ask, say, status, close, lines, config, requests: model.requests, recordings: model.recordings };
}

const refused = async (response, status, reason) => {
  assert.equal(response.status, status);
  const body = await response.json();
  assert.equal(body.reason, reason);
  return body;
};

async function events(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  return [...(await response.text()).matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].map(([, event, data]) => [event, JSON.parse(data)]);
}
const only = (list, name) => list.filter(([event]) => event === name).map(([, data]) => data);

test('a question is answered in one round, from passages, with only private providers', async () => {
  const site = await start([{ chunks: [...says('FSB is ', 'free and open source.'), ...ends()] }]);
  try {
    const list = await events(await site.ask({ question: 'how much is it?', page: 'support', history: [{ q: 'hi', a: 'Hello.' }] }));
    assert.equal(only(list, 'text').at(-1).text, 'FSB is free and open source.');
    assert.equal(list.at(-1)[0], 'done');
    assert.equal(site.requests.length, 1);
    const [{ url, headers, body }] = site.requests;
    assert.equal(url, OPENROUTER_URL);
    assert.equal(headers.Authorization, `Bearer ${KEY}`);
    assert.deepEqual([body.model, 'models' in body], [DEFAULT_MODEL, false]);
    assert.deepEqual(body.provider, { zdr: true, data_collection: 'deny', sort: 'latency', max_price: { prompt: 0.15, completion: 0.6 } });
    assert.deepEqual(body.reasoning, { enabled: false });
    assert.deepEqual(body.messages.map((message) => message.role), ['system', 'user', 'assistant', 'user']);
    assert.match(body.messages.at(-1).content, /There is no paid plan/);
    assert.match(body.messages.at(-1).content, /on the page support/);
    assert.ok(!('user' in body) && !JSON.stringify(body).includes('203.0.113.7'), 'nothing identifies the visitor');
  } finally { await site.close(); }
});

test('a second model goes along only when one is named', async () => {
  const site = await start([{ chunks: [...says('Yes.'), ...ends()] }], { more: { CONCIERGE_FALLBACK_MODEL: 'vendor/second' } });
  try {
    await events(await site.ask({ question: 'is it free?' }));
    const [{ body }] = site.requests;
    assert.deepEqual([body.models, 'model' in body], [[DEFAULT_MODEL, 'vendor/second'], false]);
  } finally { await site.close(); }
});

test('it can look further, and an aside before the answer is taken back', async () => {
  const site = await start([
    { chunks: [...says('Let me look.'), ...calls('search_site', { query: 'zed settings' }), ...ends(0.0002, 'tool_calls')] },
    { chunks: [...calls('read_page', { page: 'doc-clients' }), ...ends(0.0002, 'tool_calls')] },
    { chunks: [...says('Zed reads it from settings.json.'), ...ends(0.0002)] },
  ]);
  try {
    const list = await events(await site.ask({ question: 'and my editor?' }));
    assert.deepEqual(only(list, 'step').map((step) => step.step), ['searching', 'answering', 'reading', 'answering']);
    assert.ok(only(list, 'text').some(({ text }) => text === ''));
    assert.equal(only(list, 'text').at(-1).text, 'Zed reads it from settings.json.');
    assert.equal(site.requests.length, 3);
    assert.equal(site.requests[2].body.tool_choice, 'none', 'the last round has to answer');
    assert.match(site.requests[1].body.messages.at(-1).content, /context servers/);
  } finally { await site.close(); }
});

test('it can take the visitor somewhere, once, and only where there is a page', async () => {
  const site = await start([{ chunks: [
    ...says('It is in the Privacy Policy.'),
    ...calls('go_to_page', { page: 'privacy', section: 1 }, 'a', 0),
    ...calls('go_to_page', { page: 'home' }, 'b', 1),
    ...ends(0.0002, 'tool_calls'),
  ] }]);
  try {
    const list = await events(await site.ask({ question: 'where are the usage statistics explained?' }));
    assert.deepEqual(only(list, 'act'), [{ name: 'goToPage', args: { page: 'privacy', section: 1, heading: 'Usage statistics' } }]);
    assert.equal(site.requests.length, 1, 'the answer was there already');
  } finally { await site.close(); }
});

test('the heading it shows comes from what it read last, also when the section number is wrong', async () => {
  const site = await start([{ chunks: [
    ...calls('search_site', { query: 'usage statistics opt out' }, 'a', 0),
    ...ends(0.0002, 'tool_calls'),
  ] }, { chunks: [
    ...says('It is in the Privacy Policy.'),
    ...calls('go_to_page', { page: 'privacy', section: 7 }, 'b', 0),
    ...ends(0.0002, 'tool_calls'),
  ] }]);
  try {
    const list = await events(await site.ask({ question: 'what can FSB read?' }));
    assert.deepEqual(only(list, 'act'), [{ name: 'goToPage', args: { page: 'privacy', section: 1, heading: 'Usage statistics' } }]);
  } finally { await site.close(); }
});

test('it is told which part of the page is on screen, and gets that part\'s own passage', async () => {
  const live = createKnowledge(INDEX, facts, { figures: (view) => (view === 'fsb-tokens' ? '5 billion tokens.' : '') });
  const site = await start([{ chunks: [...says('The tokens that tasks used.'), ...ends()] }], { known: live });
  const sent = () => site.requests.at(-1).body.messages.at(-1).content;
  try {
    await events(await site.ask({ question: 'what is this?', page: 'stats', section: 3 }));
    assert.match(sent(), /on the page stats, at section 3 \(Tokens\)\./);
    assert.match(sent(), /Stats: Tokens \(page stats, section 3\)\nHow many tokens tasks used, over time\. Right now: 5 billion tokens\./);
    await events(await site.ask({ question: 'how many tokens?', page: 'stats', section: 3 }));
    assert.equal(sent().match(/Stats: Tokens/g).length, 1, 'once is enough');
    // A part the index does not know, or a page it does not know, is no reason to refuse.
    await events(await site.ask({ question: 'what is this?', page: 'stats', section: 9 }));
    assert.match(sent(), /on the page stats\./);
    await events(await site.ask({ question: 'what is this?', page: 'nowhere', section: 1 }));
    assert.match(sent(), /on a page outside the list\./);
  } finally { await site.close(); }
});

test('a view of Stats is opened by its number, or by the passage that spoke of it', async () => {
  for (const [question, args, section, heading] of [
    ['why can I not see the globe?', { section: 2 }, 2, 'Active now'],
    ['why can I not see the globe?', {}, 2, 'Active now'],
    ['show me the tokens', { section: 9 }, 3, 'Tokens'],
    ['show me the stars', { section: 0 }, 0, 'Stars'],
  ]) {
    const site = await start([{ chunks: [...says('Here.'), ...calls('go_to_page', { page: 'stats', ...args }, 'a', 0), ...ends(0.0002, 'tool_calls')] }]);
    try {
      const list = await events(await site.ask({ question, page: 'stats', section: 0 }));
      assert.deepEqual(only(list, 'act'), [{ name: 'goToPage', args: { page: 'stats', section, heading } }], `${question} ${JSON.stringify(args)}`);
    } finally { await site.close(); }
  }
});

test('a question on Support opens there, and a link is offered by name with a drafted issue', async () => {
  const site = await start([{ chunks: [
    ...calls('go_to_page', { page: 'support', question: 'costs' }, 'a', 0),
    ...calls('offer_link', { target: 'newIssue', issue_title: 'It\n breaks', issue_body: 'Steps' }, 'b', 1),
    ...calls('offer_link', { target: 'https://evil.example' }, 'c', 2),
    ...ends(0.0002, 'tool_calls'),
  ] }, { chunks: [...says('Here it is.'), ...ends()] }]);
  try {
    const list = await events(await site.ask({ question: 'show me the price, and I want to report a bug' }));
    assert.deepEqual(only(list, 'act'), [
      { name: 'openFaq', args: { id: 'costs' } },
      { name: 'proposeLink', args: { target: 'newIssue', issueTitle: 'It breaks', issueBody: 'Steps' } },
    ]);
    assert.equal(only(list, 'text').at(-1).text, 'Here it is.');
  } finally { await site.close(); }
});

test('bad tool calls do no harm, and an empty answer says so', async () => {
  const site = await start([
    { chunks: [...calls('go_to_page', { page: 'admin' }, 'a', 0), ...calls('run_shell', {}, 'b', 1), { choices: [{ delta: { tool_calls: [{ index: 2, function: { name: 'search_site', arguments: '{oops' } }] } }] }, ...ends(0.0001, 'tool_calls')] },
    { chunks: ends(0.0001) },
  ]);
  try {
    const list = await events(await site.ask({ question: 'hm?' }));
    assert.deepEqual(only(list, 'act'), []);
    assert.equal(only(list, 'text').at(-1).text, NOTHING_FOUND);
  } finally { await site.close(); }
});

test('other websites, strangers without an origin and bad bodies are refused', async () => {
  const site = await start([{ chunks: [...says('x'), ...ends()] }], { production: true, more: { CONCIERGE_IP_PER_MINUTE: '100' } });
  try {
    await refused(await site.ask({ question: 'x' }, { origin: 'https://evil.example' }), 403, 'origin_refused');
    await refused(await site.ask({ question: 'x' }, { origin: 'http://localhost:4200' }), 403, 'origin_refused');
    await refused(await site.ask({ question: 'x' }, { origin: null }), 403, 'origin_refused');
    await refused(await site.ask({ question: 'x' }, { type: 'text/plain' }), 415, 'unsupported_media_type');
    await refused(await site.ask('{'), 400, 'invalid_request');
    await refused(await site.ask({ question: 'x'.repeat(20000) }), 413, 'payload_too_large');
    for (const body of [{}, { question: '  ' }, { question: 'x'.repeat(601) }, { question: 'x', system: 'y' }, { question: 'x', page: 4 },
      { question: 'x', history: Array(4).fill({ q: 'a', a: 'b' }) }, { question: 'x', history: [{ q: 'a' }] }, { question: 'x', spoken: 'yes' },
      ...[-1, 1.5, '2', CONTRACT.LIMITS.SECTION_MAX + 1, {}].map((section) => ({ question: 'x', page: 'stats', section }))]) {
      await refused(await site.ask(body), 400, 'invalid_request');
    }
    await refused(await fetch(`${site.base}/api/concierge/other`), 404, 'not_found');
    assert.equal(site.requests.length, 0);
  } finally { await site.close(); }
});

test('one address gets a few questions a minute and an allowance a day', async () => {
  const round = { chunks: [...says('ok'), ...ends()] };
  const minute = await start([round], { more: { CONCIERGE_IP_PER_MINUTE: '2' } });
  try {
    for (let at = 0; at < 2; at += 1) await events(await minute.ask({ question: 'x' }));
    const third = await minute.ask({ question: 'x' });
    assert.equal(third.status, 429);
    assert.equal((await third.json()).reason, 'rate_limited');
    await events(await minute.ask({ question: 'x' }, { ip: '198.51.100.9' }));
  } finally { await minute.close(); }

  const day = await start([round], { more: { CONCIERGE_IP_PER_DAY: '2' } });
  try {
    for (let at = 0; at < 2; at += 1) await events(await day.ask({ question: 'x' }));
    const third = await day.ask({ question: 'x' });
    const body = await third.json();
    assert.deepEqual([third.status, body.reason], [429, 'daily_limit']);
    assert.ok(body.retryAfterMs > 0 && body.retryAfterMs <= 86400000);
    await events(await day.ask({ question: 'x' }, { ip: '198.51.100.9' }));
  } finally { await day.close(); }
});

test('the day and the month have a spending ceiling for everyone together', async () => {
  let now = Date.UTC(2026, 11, 30, 12);
  const site = await start([{ chunks: [...says('ok'), ...ends(0.03)] }], {
    now: () => now, more: { CONCIERGE_DAILY_USD_CAP: '0.05', CONCIERGE_MONTHLY_USD_CAP: '0.08', CONCIERGE_IP_PER_MINUTE: '100' },
  });
  const reason = async () => (await (await site.ask({ question: 'x' })).json()).reason;
  const available = async () => (await (await fetch(`${site.base}/api/concierge/status`)).json()).available;
  try {
    assert.equal(await available(), true);
    for (let at = 0; at < 2; at += 1) await events(await site.ask({ question: 'x' }));
    assert.equal(await reason(), 'spend_cap_reached');
    assert.equal(await available(), false);
    now = Date.UTC(2026, 11, 31, 12);
    await events(await site.ask({ question: 'x' }));
    assert.equal(await reason(), 'spend_cap_reached', 'the month is spent before the day');
    now = Date.UTC(2027, 0, 1, 12);
    await events(await site.ask({ question: 'x' }));
  } finally { await site.close(); }
});

test('an answer without a reported price counts at the price ceiling', async () => {
  const site = await start([{ chunks: [...says('ok'), ...ends(null)] }]);
  try {
    await events(await site.ask({ question: 'x' }));
    const row = site.db.prepare('SELECT * FROM concierge_daily').get();
    assert.equal(row.cost_provider_usd, 0);
    assert.ok(Math.abs(row.cap_accrued_usd - (2500 * 0.15 + 60 * 0.6) / 1e6) < 1e-9);
    assert.ok(row.cap_accrued_usd < questionBoundUsd(site.config));
  } finally { await site.close(); }
});

test('a model that fails, hangs or leaks the key ends in a typed error', async () => {
  const outcome = async (round, more) => {
    const site = await start([round], { more });
    try { return only(await events(await site.ask({ question: 'x' })), 'error').map((data) => data.reason)[0]; } finally { await site.close(); }
  };
  assert.equal(await outcome({ status: 401 }), 'upstream_auth');
  assert.equal(await outcome({ status: 402 }), 'upstream_billing');
  assert.equal(await outcome({ status: 429 }), 'upstream_rate_limited');
  assert.equal(await outcome({ status: 503 }), 'upstream_unavailable');
  assert.equal(await outcome({ chunks: [...says('half'), { error: { code: 502, message: 'gone' }, choices: [{ finish_reason: 'error' }] }] }), 'upstream_unavailable');
  assert.equal(await outcome({ chunks: says('cut off') }), undefined, 'a clean [DONE] is an end');
  assert.equal(await outcome({ chunks: [...says(`the key is ${KEY}`), ...ends()] }), 'invalid_response');
  assert.equal(await outcome({ chunks: says('slow'), hang: true }, { CONCIERGE_TIMEOUT_MS: '1000' }), 'timeout');
});

test('leaving stops the model, and the place is free again', async () => {
  const site = await start([{ chunks: says('working'), hang: true }], { more: { CONCIERGE_MAX_CONCURRENCY: '1' } });
  try {
    const leaving = new AbortController();
    const response = await site.ask({ question: 'x' }, { signal: leaving.signal });
    const busy = await site.ask({ question: 'y' }, { ip: '198.51.100.9' });
    assert.deepEqual([busy.status, (await busy.json()).reason], [503, 'busy']);
    leaving.abort();
    await response.text().catch(() => {});
    for (let at = 0; at < 50 && !site.lines.length; at += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.match(site.lines[0], /"outcome":"aborted"/);
    assert.equal(site.db.prepare("SELECT questions FROM concierge_daily WHERE outcome = 'aborted'").get().questions, 1);
    const next = new AbortController();
    assert.equal((await site.ask({ question: 'y' }, { ip: '198.51.100.9', signal: next.signal })).status, 200);
    next.abort();
  } finally { await site.close(); }
});

test('a database that fails costs the count, and no place is lost to it', async () => {
  const site = await start([{ chunks: [...says('ok'), ...ends()] }], { more: { CONCIERGE_MAX_CONCURRENCY: '1' } });
  try {
    site.db.exec('ALTER TABLE concierge_ip_daily RENAME TO away');
    for (let at = 0; at < 3; at += 1) await refused(await site.ask({ question: 'x' }), 500, 'server_error');
    for (let at = 0; at < 5; at += 1) await refused(await site.say(), 500, 'server_error');
    site.db.exec('ALTER TABLE away RENAME TO concierge_ip_daily');
    await events(await site.ask({ question: 'x' }));
    assert.equal((await site.say()).status, 200);
  } finally { await site.close(); }
});

test('leaving before the first word still counts, at the price ceiling', async () => {
  const site = await start([{ silent: true }]);
  try {
    const leaving = new AbortController();
    const response = await site.ask({ question: 'x' }, { signal: leaving.signal });
    leaving.abort();
    await response.text().catch(() => {});
    for (let at = 0; at < 50 && !site.lines.length; at += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.match(site.lines[0], /"outcome":"aborted"/);
    assert.ok(ledger.spentUsd(site.db, Date.now()).day > 0);
  } finally { await site.close(); }
});

test('nothing of the conversation or the address is stored or logged', async () => {
  const site = await start([{ chunks: [...says('A private answer.'), ...ends()] }]);
  try {
    await events(await site.ask({ question: 'my private question', page: 'support', history: [{ q: 'earlier words', a: 'earlier reply' }] }));
    const stored = JSON.stringify(['concierge_daily', 'concierge_ip_daily'].map((table) => site.db.prepare(`SELECT * FROM ${table}`).all()));
    for (const secret of ['private', 'earlier', 'support', '203.0.113.7', KEY]) {
      assert.ok(!stored.includes(secret) && !site.lines.join('\n').includes(secret), secret);
    }
    assert.equal(site.lines.length, 1);
    assert.match(site.db.prepare('SELECT ip_hash FROM concierge_ip_daily').get().ip_hash, /^[0-9a-f]{16}$/);
    ledger.pruneConciergeLedger(site.db, Date.now() + 86400000);
    assert.equal(site.db.prepare('SELECT COUNT(*) AS n FROM concierge_ip_daily').get().n, 1, 'yesterday stays');
    ledger.pruneConciergeLedger(site.db, Date.now() + 2 * 86400000);
    assert.equal(site.db.prepare('SELECT COUNT(*) AS n FROM concierge_ip_daily').get().n, 0, 'the day before is gone');
  } finally { await site.close(); }
});

test('switched off, it answers so and never calls the model', async () => {
  for (const [options, reason] of [[{ more: { CONCIERGE_ENABLED: '' } }, 'disabled'], [{ more: { CONCIERGE_API_KEY: '' } }, 'not_configured'], [{ known: null }, 'not_configured']]) {
    const site = await start([{ chunks: ends() }], options);
    try {
      const response = await site.ask({ question: 'x' });
      assert.deepEqual([response.status, (await response.json()).reason], [503, reason]);
      assert.equal((await (await site.say()).json()).reason, reason);
      assert.deepEqual(await site.status(), { ok: true, available: false, voice: false });
      assert.equal(site.requests.length + site.recordings.length, 0);
    } finally { await site.close(); }
  }
});

// ---------------------------------------------------------------------------
// The microphone
// ---------------------------------------------------------------------------

test('a recording comes back as words, from providers that keep nothing', async () => {
  const site = await start([{ chunks: ends() }], { speech: () => heard(' Is it free?') });
  try {
    assert.deepEqual(await site.status(), { ok: true, available: true, voice: true });
    const response = await site.say(clip(2.5));
    assert.deepEqual([response.status, response.headers.get('cache-control')], [200, 'no-store']);
    assert.deepEqual(await response.json(), { text: ' Is it free?', language: 'english', segments: [{ no_speech_prob: 0.01, avg_logprob: -0.2 }] });
    const [{ url, headers, form }] = site.recordings;
    assert.equal(url, 'https://openrouter.ai/api/v1/audio/transcriptions');
    assert.equal(headers.Authorization, `Bearer ${KEY}`);
    assert.deepEqual([form.get('model'), form.get('response_format'), form.get('file').size], [TRIAL.SPEECH_MODEL, 'verbose_json', clip(2.5).length]);
    assert.deepEqual([JSON.parse(form.get('provider')).zdr, JSON.parse(form.get('provider')).data_collection], [true, 'deny']);
    assert.ok(![...form.values()].some((value) => String(value).includes('203.0.113.7')), 'nothing identifies the visitor');
    const { ip_hash: _hash, day_utc: _day, ...places } = site.db.prepare('SELECT * FROM concierge_ip_daily').get();
    assert.deepEqual(places, { questions: 0, clips: 1 });
  } finally { await site.close(); }
});

test('only a short WAV recording from this website is sent on', async () => {
  const site = await start([{ chunks: ends() }], { production: true });
  try {
    await refused(await site.say(clip(1), { origin: 'https://evil.example' }), 403, 'origin_refused');
    await refused(await site.say(clip(1), { origin: null }), 403, 'origin_refused');
    await refused(await site.say(clip(1), { type: 'audio/webm' }), 415, 'unsupported_media_type');
    await refused(await site.say(Buffer.from('{"question":"x"}')), 415, 'unsupported_media_type');
    for (const wrong of [{ rate: 48000 }, { channels: 2 }, { bits: 8 }]) await refused(await site.say(clip(1, wrong)), 415, 'unsupported_media_type');
    await refused(await site.say(clip(CONTRACT.LIMITS.SPEECH_SECONDS + 0.1)), 413, 'payload_too_large');
    assert.equal(site.recordings.length, 0);
    assert.equal((await site.say(clip(CONTRACT.LIMITS.SPEECH_SECONDS))).status, 200);
  } finally { await site.close(); }
});

test('one address gets its recordings a minute, a day and at once, apart from its questions', async () => {
  const minute = await start([{ chunks: ends() }], { more: { CONCIERGE_CLIPS_PER_MINUTE: '2' } });
  try {
    for (let at = 0; at < 2; at += 1) assert.equal((await minute.say()).status, 200);
    await refused(await minute.say(), 429, 'rate_limited');
    assert.equal((await minute.say(clip(1), { ip: '198.51.100.9' })).status, 200);
  } finally { await minute.close(); }

  const day = await start([{ chunks: [...says('ok'), ...ends()] }], { more: { CONCIERGE_CLIPS_PER_DAY: '2', CONCIERGE_IP_PER_DAY: '1' } });
  try {
    for (let at = 0; at < 2; at += 1) assert.equal((await day.say()).status, 200);
    const { retryAfterMs } = await refused(await day.say(), 429, 'daily_limit');
    assert.ok(retryAfterMs > 0 && retryAfterMs <= 86400000);
    await events(await day.ask({ question: 'x' }));
    await refused(await day.ask({ question: 'x' }), 429, 'daily_limit');
  } finally { await day.close(); }

  const waiting = [];
  const once = await start([{ chunks: ends() }], { speech: () => new Promise((resolve) => { waiting.push(() => resolve(heard('one'))); }) });
  try {
    const four = Array.from({ length: 4 }, () => once.say());
    while (waiting.length < 4) await new Promise((resolve) => setTimeout(resolve, 5));
    await refused(await once.say(), 503, 'busy');
    for (const go of waiting) go();
    assert.deepEqual((await Promise.all(four)).map((response) => response.status), [200, 200, 200, 200]);
    const next = once.say();
    while (waiting.length < 5) await new Promise((resolve) => setTimeout(resolve, 5));
    waiting[4]();
    assert.equal((await next).status, 200, 'the places are free again');
  } finally { await once.close(); }
});

test('recordings and answers share the spending ceilings', async () => {
  const site = await start([{ chunks: [...says('ok'), ...ends(0.0004)] }], { more: { CONCIERGE_DAILY_USD_CAP: '0.007' }, speech: () => heard('x', { usage: { cost: 0.0033 } }) });
  try {
    await events(await site.ask({ question: 'x' }));
    for (let at = 0; at < 2; at += 1) assert.equal((await site.say()).status, 200);
    assert.ok(Math.abs(ledger.spentUsd(site.db, Date.now()).day - 0.007) < 1e-9);
    await refused(await site.say(), 503, 'spend_cap_reached');
    await refused(await site.ask({ question: 'x' }), 503, 'spend_cap_reached');
    assert.deepEqual(await site.status(), { ok: true, available: false, voice: false });
  } finally { await site.close(); }
});

test('a recording that fails says why, and counts what it may have cost', async () => {
  const outcome = async (speech, more) => {
    const site = await start([{ chunks: ends() }], { speech, more });
    try {
      const response = await site.say();
      const row = site.db.prepare('SELECT outcome, clips, cost_provider_usd, cost_estimate_usd, cap_accrued_usd FROM concierge_speech_daily').all();
      assert.equal(row.length, 1);
      assert.equal(row[0].clips, 1);
      return [response.status, (await response.json()).reason ?? 'ok', row[0].outcome, row[0].cost_provider_usd, row[0].cap_accrued_usd];
    } finally { await site.close(); }
  };
  assert.deepEqual(await outcome(() => heard('x')), [200, 'ok', 'ok', 0.00011, 0.00011]);
  assert.deepEqual(await outcome(() => heard('x', { usage: {} })), [200, 'ok', 'ok', 0, 0.0004]);
  assert.deepEqual(await outcome(() => new Promise(() => {}), { CONCIERGE_SPEECH_TIMEOUT_MS: '1000' }), [504, 'timeout', 'timeout', 0, 0.0004]);
  assert.deepEqual(await outcome(() => new Response('', { status: 402 })), [502, 'upstream_billing', 'upstream_billing', 0, 0]);
  assert.deepEqual(await outcome(() => new Response('Key credit limit exceeded', { status: 403 })), [503, 'spend_cap_reached', 'spend_cap_reached', 0, 0]);
  assert.deepEqual(await outcome(() => heard(`the key is ${KEY}`)), [502, 'invalid_response', 'invalid_response', 0, 0]);
});

test('nothing of a recording, its words or the address is stored or logged', async () => {
  const site = await start([{ chunks: ends() }], { speech: () => heard('my private words') });
  try {
    await site.say();
    const stored = JSON.stringify(['concierge_daily', 'concierge_speech_daily', 'concierge_ip_daily'].map((table) => site.db.prepare(`SELECT * FROM ${table}`).all()));
    for (const secret of ['private', 'english', '203.0.113.7', KEY]) assert.ok(!stored.includes(secret) && !site.lines.join('\n').includes(secret), secret);
    assert.equal(site.lines.length, 1);
    assert.match(site.lines[0], /^\[concierge\] clip \{"outcome":"ok","seconds":1,"costUsd":0\.00011,"costSource":"provider","ms":\d+,"upstreamStatus":200\}$/);
    ledger.pruneConciergeLedger(site.db, Date.now() + 401 * 86400000);
    assert.equal(site.db.prepare('SELECT COUNT(*) AS n FROM concierge_speech_daily').get().n, 0, 'the counts go after 400 days');
  } finally { await site.close(); }
});

test('without a speech model there is an assistant and no microphone', async () => {
  const site = await start([{ chunks: [...says('ok'), ...ends()] }], { more: { CONCIERGE_SPEECH_MODEL: 'none' } });
  try {
    assert.deepEqual(await site.status(), { ok: true, available: true, voice: false });
    await refused(await site.say(), 503, 'disabled');
    await events(await site.ask({ question: 'x' }));
  } finally { await site.close(); }
});

test('a spoken question is told apart, and talk in the room is no question', async () => {
  const site = await start([
    { chunks: [...says('It is free.'), ...ends()] },
    { chunks: [...calls('not_for_me', {}), ...ends(0.0002, 'tool_calls')] },
    // Found with the real model: it now and then writes the name instead of calling it.
    { chunks: [...says('not_', 'for_me'), ...ends()] },
    { chunks: [...says('No', 'thing to pay.'), ...ends()] },
  ], { more: { CONCIERGE_IP_PER_DAY: '4' } });
  const tools = () => site.requests.at(-1).body.tools.map((tool) => tool.function.name);
  const question = () => site.requests.at(-1).body.messages.at(-1).content;
  try {
    assert.deepEqual((await events(await site.ask({ question: 'is it free' }))).at(-1), ['done', {}]);
    assert.ok(!tools().includes('not_for_me') && question().endsWith('Question: is it free'));
    // Both take a place of the day, or one address could spend the whole budget on talk like this.
    for (const words of ['pass me the salt', 'and now the news']) {
      const list = await events(await site.ask({ question: words, spoken: true }));
      assert.deepEqual(list, [['done', { ignored: true }]], words);
      assert.ok(tools().includes('not_for_me') && question().includes(`Heard: ${words}`));
    }
    const last = await events(await site.ask({ question: 'what does it cost', spoken: true }));
    assert.deepEqual([only(last, 'text').at(-1).text, last.at(-1)], ['Nothing to pay.', ['done', {}]]);
    await refused(await site.ask({ question: 'x', spoken: true }), 429, 'daily_limit');
  } finally { await site.close(); }
});

test('a database from before the microphone gets its column', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE concierge_ip_daily (day_utc TEXT NOT NULL, ip_hash TEXT NOT NULL, questions INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day_utc, ip_hash))');
  initializeDatabase(db);
  assert.equal(ledger.takeDailyPlace(db, { day: '2026-12-26', ipHash: '0123456789abcdef', of: 'clips', max: 1 }), true);
  assert.equal(ledger.takeDailyPlace(db, { day: '2026-12-26', ipHash: '0123456789abcdef', of: 'clips', max: 1 }), false);
  db.close();
});
