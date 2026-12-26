import { readFileSync } from 'node:fs';

// The words the Android app sends with its refusals, and the reasons its
// protected session ends with, read from the app itself (android/). The tests
// run them through this server's own formatter, so a change on either side that
// the other cannot carry fails here.

const APP = '../../android/app/src/main/java/com/fullselfbrowsing/phone/';
const source = (path: string): string => readFileSync(new URL(APP + path, import.meta.url), 'utf8');

const LITERAL = '"((?:[^"\\\\]|\\\\.)*)"';
const WORDS = `Words\\(\\s*${LITERAL},\\s*${LITERAL},?\\s*\\)`;
const plain = (literal: string): string => literal.replace(/\\(.)/g, (_, char: string) => char);

export type PhoneWords = Readonly<{ why: string; next: string }>;

const table = source('act/ResultWords.kt');

/** What the app says for each code it refuses with. */
export const PHONE_WORDS: ReadonlyArray<PhoneWords & Readonly<{ code: string }>> =
  [...table.matchAll(new RegExp(`"([A-Za-z][A-Za-z_-]*)" to ${WORDS}`, 'g'))]
    .map(([, code, why, next]) => ({ code, why: plain(why), next: plain(next) }));

/** How many codes the table declares, so an entry the pattern above cannot read is noticed. */
export const PHONE_WORDS_DECLARED = (table.match(/"[A-Za-z][A-Za-z_-]*" to Words\(/g) ?? []).length;

/** The words that go with no single code, or stand in for a code's own: GENERAL, OWN_SCREEN, LOCKED_NO_PIN and so on. */
export const PHONE_GENERAL_WORDS: Readonly<Record<string, PhoneWords>> = Object.fromEntries(
  [...table.matchAll(new RegExp(`val ([A-Z_]+) = ${WORDS}`, 'g'))]
    .map(([, name, why, next]) => [name, { why: plain(why), next: plain(next) }]),
);

const session = source('session/SessionEnd.kt');

/** The frame a phone reports an interrupted session with. */
export const PHONE_SESSION_FRAME = session.match(/const val FRAME = "([^"]+)"/)?.[1];

/** Every reason the app ends a protected session with. */
export const PHONE_SESSION_REASONS: readonly string[] =
  [...session.matchAll(/^\s+[A-Z_]+\("([a-z_]+)", Kind\.[A-Z]+\)[,;]?$/gm)].map((match) => match[1]);
