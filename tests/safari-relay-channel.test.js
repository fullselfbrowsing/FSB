/** Native transport message framing and channel selection. */
'use strict';


let passed = 0;
let failed = 0;
function passAssert(cond, msg) {
  if (cond) { passed++; console.log('  PASS:', msg); }
  else { failed++; console.error('  FAIL:', msg); }
}

// --- 1. the transport -------------------------------------------------------
function fakePort() {
  const port = {
    posts: [],
    listeners: [],
    postMessage(msg) { port.posts.push(JSON.parse(JSON.stringify(msg))); },
    onMessage: { addListener(fn) { port.listeners.push(fn); } },
    onDisconnect: { addListener() {} },
    disconnect() {},
    deliver(msg) { port.listeners.forEach((fn) => fn(msg)); }
  };
  return port;
}

let lastPort = null;
globalThis.chrome = {
  runtime: {
    connectNative() { lastPort = fakePort(); return lastPort; },
    getURL: () => 'safari-web-extension://11111111-2222-3333-4444-555555555555/'
  }
};
const { FsbNativeBridgeSocket } = require('../extension/ws/mcp-native-transport.js');

function exercise(opts) {
  const socket = new FsbNativeBridgeSocket(opts);
  const port = lastPort;
  port.deliver({ v: 1, t: 'opened', maxFrameBytes: 64 });   // small ceiling forces chunking
  socket.send('short');
  socket.send('x'.repeat(200));
  socket.close();
  return { socket, port };
}

console.log('\n=== 1. every message names its channel ===');
{
  const { socket, port } = exercise({ url: 'ws://localhost:7225' });
  const kinds = port.posts.map((m) => m.t);
  passAssert(['open', 'poll', 'frame', 'chunk', 'close'].every((k) => kinds.includes(k)),
    'open, poll, frame, chunk and close were all sent (' + Array.from(new Set(kinds)).join(',') + ')');
  passAssert(socket.channel === 'mcp' && port.posts.every((m) => m.ch === 'mcp'), 'default channel is mcp, on every message');
}
{
  const { socket, port } = exercise({ url: 'wss://dashboard.example/ws?key=k&role=extension', channel: 'relay' });
  passAssert(socket.channel === 'relay' && port.posts.every((m) => m.ch === 'relay'), 'relay channel on every message');
  const open = port.posts.find((m) => m.t === 'open');
  passAssert(open && open.url === 'wss://dashboard.example/ws?key=k&role=extension', 'the relay URL goes to the host');
  passAssert(open && /^safari-web-extension:\/\//.test(open.origin || ''), 'with the extension Origin');
}
{
  const { socket } = exercise({ url: 'ws://localhost:7225', channel: 'bogus' });
  passAssert(socket.channel === 'mcp', 'an unknown channel falls back to mcp');
}

console.log('\n---');
console.log('passed:', passed, 'failed:', failed);
if (failed > 0) process.exit(1);
