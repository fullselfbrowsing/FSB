import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { startPages } from '../harness/pages.mjs';

/** One request, with the answer whole. Every request closes its connection. */
function ask(port, path, { method = 'GET', host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const sent = request({ host, port, path, method, agent: false }, (answer) => {
      let body = '';
      answer.setEncoding('utf8').on('data', (text) => { body += text; }).on('end', () => resolve({ status: answer.statusCode, headers: answer.headers, body }));
    });
    sent.on('error', reject).end();
  });
}

async function withPages(body) {
  const pages = await startPages({ host: '127.0.0.1', port: 0 });
  try {
    return await body(pages);
  } finally {
    await pages.stop();
  }
}

test('each page has its heading and one link, to the other page, and no link asks for anything', () => withPages(async ({ port }) => {
  const { status, headers, body } = await ask(port, '/a');
  assert.equal(status, 200);
  assert.match(headers['content-type'], /^text\/html; charset=utf-8$/);
  const pages = [...body.matchAll(/<section id="(\w)"><h1>([^<]*)<\/h1><p><a href="([^"]*)">([^<]*)<\/a><\/p><\/section>/g)].map(([, ...found]) => found);
  // A page that comes late would make a tap on the link that landed look like one that missed.
  assert.deepEqual(pages, [['b', 'Spike page B', '#a', 'Spike link A'], ['a', 'Spike page A', '#b', 'Spike link B']]);
  assert.equal(body.match(/href=/g).length, 2);
  assert.equal((await ask(port, '/a')).body, body, 'the page is not the same every time');
  assert.doesNotMatch(body, /<script|src=|https?:/, 'the page loads something');
}));

test('the server counts how often the pages were asked for', () => withPages(async (pages) => {
  assert.equal(pages.visits, 0);
  for (const [path, more] of [['/b'], ['/c'], ['/a', { method: 'POST' }]]) await ask(pages.port, path, more);
  assert.equal(pages.visits, 0, 'something else counted');
  await ask(pages.port, '/a');
  await ask(pages.port, '/a');
  assert.equal(pages.visits, 2);
}));

test('any other path is 404', () => withPages(async ({ port }) => {
  for (const path of ['/', '/b', '/c', '/A', '/a/', '/a?b', '/a/../b', '/favicon.ico', '//a', '/%61']) {
    const { status, body } = await ask(port, path);
    assert.equal(status, 404, path);
    assert.ok(!body.includes(path) || path === '/', `the answer repeats ${path}`);
  }
}));

test('any other method is 405', () => withPages(async ({ port }) => {
  for (const method of ['POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS', 'PATCH']) {
    for (const path of ['/a', '/c']) {
      const { status, headers } = await ask(port, path, { method });
      assert.equal(status, 405, `${method} ${path}`);
      assert.equal(headers.allow, 'GET');
    }
  }
}));

test('the server binds to the given address only', async () => {
  await withPages(async ({ host, port }) => {
    assert.equal(host, '127.0.0.1');
    await assert.rejects(ask(port, '/a', { host: '::1' }), { code: 'ECONNREFUSED' });
  });
  for (const host of ['0.0.0.0', '::', '::0', 'localhost', undefined]) {
    await assert.rejects(startPages({ host, port: 0 }), /host must/, `${host}`);
  }
});

test('the ports of FSB are refused, and a stopped server is gone', async () => {
  for (const port of [7225, 7226, 7227]) await assert.rejects(startPages({ host: '127.0.0.1', port }), /belongs to FSB/);
  const { port, stop } = await startPages({ host: '127.0.0.1', port: 0 });
  await ask(port, '/a');
  await stop();
  await assert.rejects(ask(port, '/a'), { code: 'ECONNREFUSED' });
});
