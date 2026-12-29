import './bridge-test-home.js';
import assert from 'node:assert/strict';
import { connect, createServer } from 'node:net';
import { describe, test } from 'node:test';
import { probeListener } from '../src/phone/lan-start.js';

// bridge-test-home.ts keeps every test, and every CLI child a test starts with
// it as a preload, off the ports a real FSB server on this computer uses.
describe('test port guard', () => {
  test('a dial to a real server port fails at once and reaches nothing', async () => {
    const started = Date.now();
    for (const port of [7225, 7226, 7227, 7228]) {
      assert.equal(await probeListener(port), false, `port ${port}`);
    }
    assert.ok(Date.now() - started < 1_000);
    const error = await new Promise<NodeJS.ErrnoException>((resolve) => {
      connect({ port: 7228, host: '127.0.0.1' }).once('error', resolve);
    });
    assert.equal(error.code, 'ECONNREFUSED');
  });

  test('a listen on a real server port fails as a port in use', async () => {
    for (const port of [7225, 7227, 7228]) {
      const server = createServer();
      const error = await new Promise<NodeJS.ErrnoException>((resolve) => {
        server.once('error', resolve);
        server.listen(port, '127.0.0.1');
      });
      assert.equal(error.code, 'EADDRINUSE', `port ${port}`);
      assert.equal(server.listening, false);
    }
  });

  test('a port the system picks still listens and answers', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as { port: number };
    assert.ok(port > 0);
    assert.equal(await probeListener(port), true);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
