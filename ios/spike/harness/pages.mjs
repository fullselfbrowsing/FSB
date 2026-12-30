// The two pages that the runner opens in Safari (S5, S7). They are fixed text: no request reaches a file or changes anything.
import { createServer } from 'node:http';
import { checkAddress } from './wss.mjs';

const page = (name, other) => `<section id="${name.toLowerCase()}"><h1>Spike page ${name}</h1><p><a href="#${other.toLowerCase()}">Spike link ${other}</a></p></section>`;

/**
 * Both pages are in one document, which shows page A until a link leads to the other. A tap on a link asks for nothing,
 * because a page that comes late would make a tap that landed look like one that missed.
 */
const PAGES = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Spike pages</title>
<style>#b:not(:target), #b:target ~ #a { display: none }</style></head>
<body>${page('B', 'A')}${page('A', 'B')}</body>
</html>
`;

/** Serves the pages at `/a` on one address. Gives the port, any free one for 0, how often they were asked for, and `stop`. */
export async function startPages({ host, port }) {
  checkAddress(host, port);
  let visits = 0;
  const server = createServer((request, response) => {
    request.resume();
    const plain = { 'content-type': 'text/plain; charset=utf-8' };
    if (request.method !== 'GET') response.writeHead(405, { ...plain, allow: 'GET' }).end('Only GET\n');
    else if (request.url !== '/a') response.writeHead(404, plain).end('No such page\n');
    else {
      visits += 1;
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(PAGES);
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
