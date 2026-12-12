import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startHarness, type Harness } from '../src/harness.ts';
import { attachFrontDoor } from '../src/front-door.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const clientId = 'https://agent.example/oauth-client';

process.env.FSB_OIDC_COOKIE_KEYS = 'test-cookie-key-not-committed';

function pkce(): { verifier: string; challenge: string } {
  const value = randomBytes(32).toString('base64url');
  return { verifier: value, challenge: createHash('sha256').update(value).digest('base64url') };
}

function mergeCookies(jar: Map<string, string>, response: Response): void {
  for (const line of response.headers.getSetCookie?.() ?? []) {
    const pair = line.split(';', 1)[0] ?? '';
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}

function cookieHeader(jar: Map<string, string>): string {
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join('; ');
}

async function follow(url: string, jar: Map<string, string>): Promise<{ status: number; url: string; body: string; location: string | null }> {
  let current = url;
  for (let hop = 0; hop < 8; hop += 1) {
    const response = await fetch(current, { redirect: 'manual', headers: { cookie: cookieHeader(jar) } });
    mergeCookies(jar, response);
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      const next = new URL(location, current);
      if (next.pathname === '/callback' && next.port !== new URL(current).port) {
        return { status: response.status, url: next.toString(), body: '', location: next.toString() };
      }
      current = next.toString();
      continue;
    }
    return { status: response.status, url: current, body: await response.text(), location };
  }
  throw new Error('too many redirects');
}

async function accessToken(harness: Harness): Promise<string> {
  const resource = `${harness.url}/mcp`;
  const redirectUri = `http://127.0.0.1:${21000 + Math.floor(Math.random() * 10000)}/callback`;
  const proof = pkce();
  const jar = new Map<string, string>();
  const authorize = new URL('/oauth/auth', harness.url);
  authorize.searchParams.set('client_id', clientId);
  authorize.searchParams.set('redirect_uri', redirectUri);
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('scope', 'openid');
  authorize.searchParams.set('code_challenge', proof.challenge);
  authorize.searchParams.set('code_challenge_method', 'S256');
  authorize.searchParams.set('resource', resource);
  authorize.searchParams.set('state', 'wires');
  const consent = await follow(authorize.toString(), jar);
  const action = consent.body.match(/action="([^"]+)"/)?.[1];
  assert.ok(action);
  const confirm = await fetch(new URL(action, consent.url), {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: cookieHeader(jar), 'content-type': 'application/x-www-form-urlencoded' },
    body: 'confirm=yes',
  });
  mergeCookies(jar, confirm);
  const confirmed = await follow(new URL(confirm.headers.get('location') ?? '', consent.url).toString(), jar);
  const code = new URL(confirmed.location ?? confirmed.url).searchParams.get('code');
  assert.ok(code);
  const exchanged = await fetch(`${harness.url}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: proof.verifier,
      resource,
    }),
  });
  const token = (await exchanged.json()) as { access_token?: string };
  assert.equal(typeof token.access_token, 'string');
  return token.access_token!;
}

function toolNames(text: string): string[] {
  const payload = text.includes('\ndata:')
    ? text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim()).find((line) => line.startsWith('{')) ?? text
    : text;
  const parsed = JSON.parse(payload) as { result?: { tools?: Array<{ name: string }> } };
  return (parsed.result?.tools ?? []).map((tool) => tool.name);
}

function initializeBody(protocolVersion: string, id: number) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'wires', version: '0' },
    },
  };
}

describe('mcp wires', { concurrency: false }, () => {
  test('the front door is mounted and the clone pin stays 1.32.2', () => {
    assert.equal(typeof attachFrontDoor, 'function');
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'vendor/fsb/mcp/package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    assert.equal(pkg.dependencies?.['@modelcontextprotocol/sdk'], '1.32.2');
    assert.equal(pkg.dependencies?.['@modelcontextprotocol/server'], undefined);
  });

  test('GET /mcp without a bearer is 401', async () => {
    const harness = await startHarness();
    try {
      const response = await fetch(`${harness.url}/mcp`);
      assert.equal(response.status, 401);
      assert.match(response.headers.get('www-authenticate') ?? '', /invalid_token/);
    } finally {
      await harness.close();
    }
  });

  test('a claim-less initialize is sessionful and 2026-07-28 is not', async () => {
    const harness = await startHarness();
    try {
      const token = await accessToken(harness);
      const legacy = await fetch(`${harness.url}/mcp`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(initializeBody('2025-06-18', 1)),
      });
      const legacyText = await legacy.text();
      assert.notEqual(legacy.status, 405);
      assert.equal(/<html|cannot get /i.test(legacyText), false);
      assert.ok(legacy.headers.get('mcp-session-id'), 'session arm');
      assert.equal(legacyText.includes('2026-07-28'), false);

      const modern = await fetch(`${harness.url}/mcp`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify(initializeBody('2026-07-28', 2)),
      });
      const modernText = await modern.text();
      assert.notEqual(modern.status, 405);
      assert.equal(/<html|cannot get /i.test(modernText), false);
      assert.equal(modern.headers.get('mcp-session-id'), null);
      assert.match(modernText, /2026-07-28/);

      const sessionId = legacy.headers.get('mcp-session-id');
      assert.ok(sessionId);
      const legacyList = await fetch(`${harness.url}/mcp`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-session-id': sessionId,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }),
      });
      const legacyListText = await legacyList.text();
      assert.notEqual(legacyList.status, 500);
      const legacyNames = toolNames(legacyListText);

      const modernList = await fetch(`${harness.url}/mcp`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
          'mcp-method': 'tools/list',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/list',
          params: {
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientCapabilities': {},
              'io.modelcontextprotocol/clientInfo': { name: 'wires', version: '0' },
            },
          },
        }),
      });
      const modernListText = await modernList.text();
      assert.notEqual(modernList.status, 500);
      const modernNames = toolNames(modernListText);
      assert.deepEqual(modernNames, legacyNames);
      assert.equal(modernNames.includes('ping'), true);
      assert.equal(modernNames.includes('run_task'), true);

      const malformed = await fetch(`${harness.url}/mcp`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/list',
          params: { _meta: { 'io.modelcontextprotocol/protocolVersion': 'not-a-revision' } },
        }),
      });
      assert.notEqual(malformed.status, 500);
      assert.equal((await malformed.text()).includes('<html'), false);
    } finally {
      await harness.close();
    }
  });
});
