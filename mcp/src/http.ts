import { randomUUID } from 'node:crypto';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createRuntime } from './runtime.js';
import { TOOL_MODE_PARAMETER, resolveToolMode, type ToolMode } from './compact/register.js';
import { AgentScope } from './agent-scope.js';
import { DELEGATION_ID_HEADER } from './agent-providers/runtime-files.js';
import { START_BROWSER_PARAMETER } from './browser-routing.js';
import type { WebSocketBridge } from './bridge.js';
import type { TaskQueue } from './queue.js';
import {
  NATIVE_HOST_HEALTH_PRODUCT,
  NATIVE_HOST_PROTOCOL_VERSION,
} from './native-host/constants.js';
import { FSB_MCP_VERSION } from './version.js';

const DELEGATION_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

type SessionContext = {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
};

type HttpServerOptions = {
  host: string;
  port: number;
  bridge: WebSocketBridge;
  queue: TaskQueue;
  // The browser a delegated run was started from. Its agent starts there.
  browserForDelegation?: (delegationId: string) => string | null;
  // The tool list of a session whose endpoint URL names none (?tools=compact).
  tools?: ToolMode;
};

type RunningHttpServer = {
  endpoint: string;
  healthEndpoint: string;
  markServeReady: () => void;
  /**
   * Advertise on /health that this process honors the installer's stop
   * request, so a refresh or uninstall asks it to leave instead of signalling.
   */
  advertiseStopRequests: () => void;
  /** MCP calls (POST and DELETE on /mcp) whose response has not finished yet. */
  activeRequestCount: () => number;
  close: () => Promise<void>;
};

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: Record<string, unknown>,
): void {
  if (!res.headersSent) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(payload, null, 2));
  }
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];

  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }

  if (chunks.length === 0) return undefined;

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return undefined;
  return JSON.parse(raw);
}

export function validateHttpBindHost(host: string): void {
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error('The FSB HTTP server only accepts a loopback --host (127.0.0.1, localhost, or ::1).');
  }
}

export async function startHttpServer(options: HttpServerOptions): Promise<RunningHttpServer> {
  validateHttpBindHost(options.host);
  const sessions = new Map<string, SessionContext>();
  let closed = false;
  let serveReady = false;
  let stopRequests = false;
  let activeRequests = 0;

  // A GET on /mcp is the client's standing notification stream and stays open
  // for the life of the session, so it is not a call in progress. Counting it
  // would keep the server from ever looking idle.
  const trackActiveRequest = (res: ServerResponse): void => {
    activeRequests += 1;
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      activeRequests -= 1;
    };
    res.once('finish', release);
    res.once('close', release);
  };

  const server = createHttpServer((req, res) => {
    void handleRequest(req, res).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, {
        jsonrpc: '2.0',
        error: { code: -32603, message: `Internal server error: ${message}` },
        id: null,
      });
    });
  });

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const address = server.address() as AddressInfo | null;
    const port = address?.port;
    const allowedHosts = new Set([
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      `[::1]:${port}`,
    ]);
    const rawHosts: string[] = [];
    let hasOrigin = false;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i]?.toLowerCase();
      if (name === 'host') rawHosts.push(req.rawHeaders[i + 1] ?? '');
      if (name === 'origin') hasOrigin = true;
    }
    if (rawHosts.length !== 1 || !allowedHosts.has(rawHosts[0].toLowerCase())
      || req.headers.host?.toLowerCase() !== rawHosts[0].toLowerCase() || hasOrigin) {
      sendJson(res, 403, { error: 'Forbidden Host or Origin' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    // Only the path is read; a fixed base keeps an IPv6 bind host from breaking URL parsing.
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        service: NATIVE_HOST_HEALTH_PRODUCT,
        version: FSB_MCP_VERSION,
        nativeHostProtocol: NATIVE_HOST_PROTOCOL_VERSION,
        serveReady,
        transport: 'streamable-http',
        bridgeMode: options.bridge.topology.mode,
        extensionConnected: options.bridge.topology.extensionConnected,
        extensionAttachment: options.bridge.topology.extensionAttachment,
        bridgeTopology: options.bridge.topology,
        hubConnected: options.bridge.topology.hubConnected,
        relayCount: options.bridge.topology.relayCount,
        activeHubInstanceId: options.bridge.topology.activeHubInstanceId,
        queuedMutationTools: options.queue.isRunning,
        sessions: sessions.size,
        ...(stopRequests ? { stopRequests: 1 } : {}),
      });
      return;
    }

    if (url.pathname !== '/mcp') {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    if (!req.method || !['GET', 'POST', 'DELETE'].includes(req.method)) {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, POST, DELETE, OPTIONS');
      res.end('Method Not Allowed');
      return;
    }

    if (req.method !== 'GET') trackActiveRequest(res);

    const sessionIdHeader = req.headers['mcp-session-id'];
    const sessionId = Array.isArray(sessionIdHeader) ? sessionIdHeader[0] : sessionIdHeader;
    const parsedBody = req.method === 'POST' ? await readJsonBody(req) : undefined;

    let context = sessionId ? sessions.get(sessionId) : undefined;

    if (!context) {
      if (req.method === 'POST' && !sessionId && isInitializeRequest(parsedBody)) {
        let transport!: StreamableHTTPServerTransport;
        const delegationIdHeader = req.headers[DELEGATION_ID_HEADER];
        const rawDelegationId = Array.isArray(delegationIdHeader)
          ? delegationIdHeader[0]
          : delegationIdHeader;
        const sessionAgentScope = typeof rawDelegationId === 'string'
          && DELEGATION_ID_PATTERN.test(rawDelegationId)
          ? new AgentScope({ environment: { FSB_DELEGATION_ID: rawDelegationId } })
          : undefined;
        // One server answers many sessions here, so a session cannot be told
        // where to start through the environment. A delegated run starts in
        // the profile whose side panel started it: the supervisor knows which,
        // by the run's id. A client that sends no such id may name its start
        // browser in the endpoint URL (/mcp?browser=chrome-4187c196), which is
        // how a provider whose MCP entry takes no headers is sent there.
        const startBrowser = sessionAgentScope
          ? options.browserForDelegation?.(rawDelegationId as string) ?? null
          : url.searchParams.get(START_BROWSER_PARAMETER);
        // A client may choose the compact tool list in its endpoint URL
        // (/mcp?tools=compact), as it chooses its start browser.
        const tools = resolveToolMode([url.searchParams.get(TOOL_MODE_PARAMETER), options.tools], (value) => {
          console.error(`[FSB MCP] ?${TOOL_MODE_PARAMETER}=${value} is not a tool list: use full or compact.`);
        });
        const runtime = createRuntime({
          bridge: options.bridge,
          queue: options.queue,
          agentScope: sessionAgentScope,
          tools,
        });

        transport = new StreamableHTTPServerTransport({
          enableJsonResponse: true,
          enableDnsRebindingProtection: true,
          allowedHosts: [...allowedHosts],
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newSessionId) => {
            sessions.set(newSessionId, { server: runtime.server, transport });
          },
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            sessions.delete(transport.sessionId);
          }
          // The session's agents end with it, so the tabs they opened become
          // orphans another agent may close.
          void runtime.agentScope.releaseAll(runtime.bridge, 'mcp-session-closed').catch(() => {});
        };

        if (startBrowser) runtime.agentScope.startIn(startBrowser);

        await runtime.server.connect(transport);
        await transport.handleRequest(req, res, parsedBody);
        return;
      }

      const statusCode = sessionId ? 404 : 400;
      sendJson(res, statusCode, {
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: sessionId
            ? `Unknown MCP session: ${sessionId}`
            : 'Missing session. Send an initialize request first.',
        },
        id: null,
      });
      return;
    }

    await context.transport.handleRequest(req, res, parsedBody);
  };

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;
  // Delegate to the address the listener owns, including when localhost resolves to IPv6.
  const endpointHost = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  const endpoint = `http://${endpointHost}:${address.port}/mcp`;
  const healthEndpoint = `http://${endpointHost}:${address.port}/health`;

  return {
    endpoint,
    healthEndpoint,
    markServeReady: () => {
      if (!closed) serveReady = true;
    },
    advertiseStopRequests: () => {
      if (!closed) stopRequests = true;
    },
    activeRequestCount: () => activeRequests,
    close: async () => {
      closed = true;
      serveReady = false;
      for (const [, context] of sessions) {
        await context.transport.close().catch(() => {});
      }
      sessions.clear();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    },
  };
}
