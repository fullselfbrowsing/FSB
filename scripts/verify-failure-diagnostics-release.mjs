import { pathToFileURL } from 'node:url';

const production = 'https://full-selfbrowsing.com';

async function checkReceiver(origin, request) {
  // Deliberately invalid, so readiness checks cannot create diagnostic counts.
  const response = await request(new URL('/api/telemetry/failures/v1', origin), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 400 && /^application\/json\b/i.test(response.headers.get('content-type') || '')) {
    const body = await response.json().catch(() => null);
    if (body?.error === 'invalid_failure_batch' && Object.keys(body).length === 1) return;
  }
  throw new Error('The production failure diagnostics receiver did not return its v1 validation response.');
}

async function checkDisclosure(origin, request) {
  const response = await request(new URL('/privacy', origin), {
    headers: { Accept: 'text/html', 'Accept-Language': 'en' },
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get('content-type') || '')) {
    throw new Error('The production English privacy page is unavailable.');
  }
  // The English privacy route is prerendered. Look for the disclosure in the
  // actual paragraph, avoiding strings in hydration data, scripts or comments.
  const html = (await response.text())
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const paragraphs = {};
  const policyParagraph = /(<p\b(?=[^>]*\s+id\s*=\s*["']failure-diagnostics-(disclosure|hosting)["'])[^>]*>)([\s\S]*?)<\/p\s*>/gi;
  for (const [, tag, id, content] of html.matchAll(policyParagraph)) {
    if (/\shidden(?:\s|=|>)|\saria-hidden\s*=\s*["']true["']/i.test(tag)) continue;
    paragraphs[id] = content.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/\s+/g, ' ');
  }
  const { disclosure = '', hosting = '' } = paragraphs;
  if (!disclosure.includes('Failure diagnostics are on by default.') || !disclosure.includes('daily counts for 90 days')) {
    throw new Error('The production privacy page must disclose default-on failure diagnostics and 90-day retention.');
  }
  if (!/Fly\.io/i.test(hosting) || !/client IP addresses/i.test(hosting) || !hosting.includes('up to 60 days')) {
    throw new Error('The production privacy page must disclose the hosting provider’s sampled client IP retention.');
  }
}

export async function verifyFailureDiagnosticsRelease(origin = production, request = fetch) {
  const checks = await Promise.allSettled([checkReceiver(origin, request), checkDisclosure(origin, request)]);
  const errors = checks.filter(check => check.status === 'rejected').map(check => check.reason.message);
  if (errors.length) throw new Error(errors.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await verifyFailureDiagnosticsRelease(process.argv[2]);
    console.log('Failure diagnostics receiver and privacy disclosure are ready.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
