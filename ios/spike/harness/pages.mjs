// The two pages that the runner opens in Safari (S5). They are fixed text: no request reaches a file or changes anything.
import { createServer } from 'node:http';
import { checkAddress } from './wss.mjs';

const page = (name, other) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Spike page ${name}</title></head>
<body><h1>Spike page ${name}</h1><p><a href="/${other.toLowerCase()}">Spike link ${other}</a></p></body>
</html>
`;

const PAGES = new Map([['/a', page('A', 'B')], ['/b', page('B', 'A')]]);

/** Serves the pages on one address. Gives the port, any free one for 0, how often `/a` was asked for, and `stop`. */
export async function startPages({ host, port }) {
  checkAddress(host, port);
  let visits = 0;
  const server = createServer((request, response) => {
    request.resume();
    const body = PAGES.get(request.url);
    const plain = { 'content-type': 'text/plain; charset=utf-8' };
    if (request.method !== 'GET') response.writeHead(405, { ...plain, allow: 'GET' }).end('Only GET\n');
    else if (body === undefined) response.writeHead(404, plain).end('No such page\n');
    else {
      if (request.url === '/a') visits += 1;
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(body);
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server.off('error', reject)));
  });
  return {
    host,
    port: server.address().port,
    get visits() {
      return visits;
    },
    stop: () => new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    }),
  };
}
