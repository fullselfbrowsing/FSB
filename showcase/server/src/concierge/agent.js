'use strict';

/**
 * Answers one question: search, ask the model, carry out what it asks for, repeat.
 *
 * The search runs before the first round, so most questions take a single round. The
 * model may look further up (search_site, read_page), which runs here, and may ask the
 * browser to show something (go_to_page, offer_link), which is checked here and then
 * sent on as an `act`. The browser checks it again and decides. Words that were spoken may
 * not be meant for it at all (not_for_me): then the result is `ignored`.
 *
 * emit(event, data) receives `step`, `text` and `act`. The result holds no content of
 * the conversation, only what the ledger needs.
 */

const { CONTRACT } = require('./contract');
const { buildMessages, passageText, toolDefinitions } = require('./prompt');
const { streamRound } = require('./upstream');

const { LIMITS, LINKS, SUPPORT_QUESTIONS } = CONTRACT;
const MAX_ROUNDS = 3;
const MAX_ANSWER_TOKENS = 380;
// Rough but on the high side: English text and JSON take about four characters a token.
const CHARS_PER_TOKEN = 3;
const NOTHING_FOUND = 'I could not find that on this website. You can ask the project on GitHub.';
// The model may write the name of this tool instead of calling it.
const NOT_FOR_ME = 'not_for_me';

/** The answer as plain text: no markdown, no reasoning, no tool call written as text. */
function plainAnswer(raw) {
  let text = raw.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '');
  const markup = text.search(/<\/?(?:tool|function|think|\|)|<｜|\[TOOL/i);
  if (markup >= 0) text = text.slice(0, markup);
  return text
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/^\s{0,3}(?:#{1,6}|[-*•])\s+/gm, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, LIMITS.ANSWER_CHARS);
}

function parseArguments(text) {
  try {
    const value = JSON.parse(text || '{}');
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch (_error) {
    return null;
  }
}

const inRange = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const line = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** The upper bound of what one question may cost, held while it runs. */
function questionBoundUsd(config) {
  const promptTokens = 12000;
  return (MAX_ROUNDS * (promptTokens * config.maxUsdPerMtokIn + MAX_ANSWER_TOKENS * config.maxUsdPerMtokOut)) / 1e6;
}

async function answerQuestion({ config, knowledge, question, history, pageId, section = null, spoken = false, signal, fetchImpl, emit }) {
  const page = pageId === null ? null : knowledge.page(pageId);
  // A short follow-up ("and on Safari?") is searched together with what it follows.
  const last = history[history.length - 1];
  const query = last && question.length < 60 ? `${question} ${last.q}` : question;
  // What the model has read, the latest search first: it names the heading to show.
  const seen = knowledge.search(query, { page: pageId });
  // "What is this?" names nothing to search for, so the part on screen goes along as well.
  const here = section === null || seen.some((entry) => entry.page === pageId && entry.section === section) ? null : knowledge.passageAt(pageId, section);
  if (here) seen.push(here);
  const messages = buildMessages({ knowledge, question, history, page, section, spoken, passages: seen });
  const tools = toolDefinitions(knowledge, { spoken });
  const totals = { rounds: 0, promptTokens: 0, completionTokens: 0, costUsd: 0, costKnown: true, capUsd: 0 };
  const acted = new Set();
  let answer = '';

  const account = (usage, billed) => {
    totals.rounds += 1;
    if (!billed) return;
    const promptTokens = usage.promptTokens ?? Math.ceil(JSON.stringify(messages).length / CHARS_PER_TOKEN);
    const completionTokens = usage.completionTokens ?? MAX_ANSWER_TOKENS;
    totals.promptTokens += promptTokens;
    totals.completionTokens += completionTokens;
    const bound = (promptTokens * config.maxUsdPerMtokIn + completionTokens * config.maxUsdPerMtokOut) / 1e6;
    if (usage.costUsd === null) totals.costKnown = false;
    totals.costUsd += usage.costUsd ?? bound;
    totals.capUsd += usage.costUsd ?? bound;
  };

  /** Runs one tool call. `note` is what the model reads about it, `looked` that it got text to use. */
  const run = (call) => {
    const args = parseArguments(call.arguments);
    if (args === null) return { note: 'The arguments were not valid JSON.' };
    if (call.name === 'search_site') {
      const words = line(args.query, LIMITS.QUERY_CHARS);
      if (!words) return { note: 'The query is empty.' };
      emit('step', { step: 'searching' });
      const found = knowledge.search(words, { page: pageId });
      seen.unshift(...found);
      return { note: passageText(found), looked: true };
    }
    if (call.name === 'read_page') {
      const read = typeof args.page === 'string' ? knowledge.readPage(args.page, inRange(args.part, 100) ? args.part : 0) : null;
      if (!read) return { note: 'There is no such page.' };
      emit('step', { step: 'reading', title: read.title });
      return { note: `${read.title}, part ${read.part} of ${read.parts - 1}\n${read.text}`, looked: true };
    }
    if (call.name === 'go_to_page') {
      if (!knowledge.pageIds.includes(args.page)) return { note: 'There is no such page.' };
      if (acted.has('go')) return { note: 'The visitor is already being taken to a page.' };
      acted.add('go');
      if (args.page === 'support' && SUPPORT_QUESTIONS.includes(args.question)) {
        emit('act', { name: 'openFaq', args: { id: args.question } });
        return { note: 'The visitor is being shown that question.' };
      }
      const target = knowledge.page(args.page);
      const top = Math.min(LIMITS.SECTION_MAX, target.sections.length - 1);
      const onPage = seen.filter((entry) => entry.page === args.page);
      // A number the page does not have: the best passage from that page knows its own. So
      // does no number on a page of views, which has no top to go to.
      const to = inRange(args.section, top) ? args.section : args.section === undefined && !target.views ? 0 : onPage[0]?.section ?? 0;
      const passage = onPage.find((entry) => entry.section === to && entry.heading.includes(': '));
      const heading = passage ? passage.heading.slice(passage.heading.indexOf(': ') + 2) : target.sections[to] || '';
      emit('act', { name: 'goToPage', args: { page: args.page, section: to, heading: heading.slice(0, 160) } });
      return { note: 'The visitor is being taken there.' };
    }
    if (call.name === 'offer_link') {
      if (!LINKS.includes(args.target)) return { note: 'There is no such link.' };
      if (acted.has('link')) return { note: 'The visitor is already being asked about a link.' };
      acted.add('link');
      const title = args.target === 'newIssue' ? line(args.issue_title, LIMITS.ISSUE_TITLE_CHARS) : '';
      const body = args.target === 'newIssue' && typeof args.issue_body === 'string' ? args.issue_body.trim().slice(0, LIMITS.ISSUE_BODY_CHARS) : '';
      emit('act', { name: 'proposeLink', args: { target: args.target, ...(title ? { issueTitle: title } : {}), ...(body ? { issueBody: body } : {}) } });
      return { note: 'The visitor is being asked. It opens only if they agree.' };
    }
    return { note: 'There is no such tool.' };
  };

  for (let round = 1; round <= MAX_ROUNDS; round += 1) {
    const final = round === MAX_ROUNDS;
    const result = await streamRound({
      config, messages, tools, signal, fetchImpl,
      toolChoice: final ? 'none' : 'auto',
      maxTokens: MAX_ANSWER_TOKENS,
      onText: (raw) => {
        const text = plainAnswer(raw);
        if (!text || text === answer || (spoken && NOT_FOR_ME.startsWith(text))) return;
        answer = text;
        emit('text', { text });
      },
    });
    account(result.usage, result.ok || result.billed);
    if (!result.ok) return { outcome: result.reason, upstreamStatus: result.upstreamStatus, ...totals };
    const calls = final ? [] : result.toolCalls.map((call, at) => ({ ...call, id: call.id || `call_${round}_${at}` }));
    if (spoken && !acted.size && (calls.some((call) => call.name === NOT_FOR_ME) || plainAnswer(result.text).startsWith(NOT_FOR_ME))) {
      return { outcome: 'ok', ignored: true, upstreamStatus: 200, ...totals };
    }
    const notes = calls.map((call) => ({ call, ...run(call) }));
    const looked = notes.some((note) => note.looked);
    // Showing something is no reason for another round when the answer is there already.
    if (!calls.length || (!looked && answer)) break;
    if (looked && answer) {
      // "Let me look that up" is not the answer.
      answer = '';
      emit('text', { text: '' });
    }
    messages.push({
      role: 'assistant',
      content: result.text || null,
      tool_calls: calls.map((call) => ({ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments || '{}' } })),
    });
    for (const { call, note } of notes) messages.push({ role: 'tool', tool_call_id: call.id, content: note });
    emit('step', { step: 'answering' });
  }
  if (!answer && !acted.size) emit('text', { text: NOTHING_FOUND });
  return { outcome: 'ok', upstreamStatus: 200, ...totals };
}

module.exports = { answerQuestion, plainAnswer, questionBoundUsd, MAX_ROUNDS, MAX_ANSWER_TOKENS, NOTHING_FOUND };
