import {
  type Bridge,
  type DeliveryReport,
  type StandardSchemaV1,
  createBridge,
  createConcierge,
  defineAction,
} from '@full-self-browsing/concierge';

import { ACTS, Act, LIMITS, LINKS, LinkName, SUPPORT_QUESTIONS, pathOfPage } from './assistant-contract';

/* What the assistant can do on this website, run by Concierge, FSB's own library for
   letting an agent operate a web page. The model only ever names an action. The library
   checks its arguments, and it lets a link open only after the visitor, in a click of
   their own, agreed to exactly the link they were shown. */

/* A type, not an interface: the library takes plain data only, and can tell with this. */
export type OfferedLink = {
  readonly target: LinkName;
  readonly issueTitle?: string;
  readonly issueBody?: string;
};

/** What the bar does for the tour: it owns the router, the page and the card. */
export interface TourGuide {
  goTo(path: string, page: string, section?: number, heading?: string): Promise<boolean>;
  openQuestion(id: string): Promise<boolean>;
  /** Puts a link on the card, or takes it off again. */
  offer(link: OfferedLink | null): void;
  /** The address on the card right now. */
  offered(): string;
  openTab(url: string): boolean;
}

type SiteBridge = Bridge<{ [Name in Exclude<keyof TourGuide, 'offered'>]: TourGuide[Name] }, { offered: () => string }>;

export interface Tour {
  /** Does one thing the assistant asked for. False when it may not or could not. */
  perform(act: Act, turn: string, signal: AbortSignal): Promise<boolean>;
  /** The card with the offered link was shown in full, or was not. */
  delivered(turn: string, outcome: DeliveryReport['outcome']): void;
  /** The visitor pressed Open. */
  open(): Promise<'opened' | 'blocked' | 'refused'>;
}

export function linkUrl({ target, issueTitle, issueBody }: OfferedLink): string {
  const url = new URL(LINKS[target].url);
  if (issueTitle) url.searchParams.set('title', issueTitle);
  if (issueBody) url.searchParams.set('body', issueBody);
  return url.href;
}

/** A schema that reads a value or refuses it. Keys it does not name are dropped. */
function schema<T>(read: (value: Record<string, unknown>) => T | null): StandardSchemaV1<unknown, T> {
  return {
    '~standard': {
      version: 1,
      vendor: 'fsb',
      validate(value) {
        const result = value !== null && typeof value === 'object' ? read(value as Record<string, unknown>) : null;
        return result === null ? { issues: [{ message: 'Not something this website can do.' }] } : { value: result };
      },
    },
  };
}

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

const readLink = (value: Record<string, unknown>): OfferedLink | null => {
  const { target, issueTitle, issueBody } = value;
  if (typeof target !== 'string' || !Object.hasOwn(LINKS, target)) return null;
  const draft = target === 'newIssue';
  return {
    target: target as LinkName,
    ...(draft && isText(issueTitle, LIMITS.ISSUE_TITLE_CHARS) ? { issueTitle } : {}),
    ...(draft && isText(issueBody, LIMITS.ISSUE_BODY_CHARS) ? { issueBody } : {}),
  };
};

const LINK_SCHEMA = {
  type: 'object',
  properties: {
    target: { type: 'string', enum: Object.keys(LINKS) },
    issueTitle: { type: 'string', maxLength: LIMITS.ISSUE_TITLE_CHARS },
    issueBody: { type: 'string', maxLength: LIMITS.ISSUE_BODY_CHARS },
  },
  required: ['target'],
  additionalProperties: false,
} as const;

export function createTour(guide: TourGuide): Tour {
  const site = createBridge<SiteBridge>('fsb-site');
  site.register({
    actions: {
      goTo: (path, page, section, heading) => guide.goTo(path, page, section, heading),
      openQuestion: (id) => guide.openQuestion(id),
      offer: (link) => guide.offer(link),
      openTab: (url) => guide.openTab(url),
    },
    // Compared between the question and the answer to it: a yes counts only for this link.
    snapshot: { offered: () => guide.offered() },
  });
  const done = (ok: boolean) => (ok ? { ok, message: 'Done.' } : { ok, message: 'That is not on this website.' });

  const goToPage = defineAction({
    name: 'goToPage',
    description: 'Open a page of this website, and show one part of it.',
    schema: schema((value) => {
      const { page, section, heading } = value;
      if (!isText(page, 80) || pathOfPage(page) === null) return null;
      if (section !== undefined && !(Number.isInteger(section) && Number(section) >= 0 && Number(section) <= LIMITS.SECTION_MAX)) return null;
      return { page, section: section as number | undefined, heading: isText(heading, 200) ? heading : undefined };
    }),
    jsonSchema: {
      type: 'object',
      properties: { page: { type: 'string' }, section: { type: 'integer', minimum: 0, maximum: LIMITS.SECTION_MAX }, heading: { type: 'string' } },
      required: ['page'],
      additionalProperties: false,
    },
    redact: 'drop',
    bridge: site,
    effects: { readOnly: false, destructive: false, idempotent: true },
    handler: async ({ args, bridge }) => {
      const path = pathOfPage(args.page);
      return done(path !== null && (await bridge?.actions.goTo(path, args.page, args.section, args.heading)) === true);
    },
  });

  const openFaq = defineAction({
    name: 'openFaq',
    description: 'Open one question on the Support page.',
    schema: schema(({ id }) => ((SUPPORT_QUESTIONS as readonly unknown[]).includes(id) ? { id: id as string } : null)),
    jsonSchema: {
      type: 'object',
      properties: { id: { type: 'string', enum: [...SUPPORT_QUESTIONS] } },
      required: ['id'],
      additionalProperties: false,
    },
    redact: 'drop',
    bridge: site,
    effects: { readOnly: false, destructive: false, idempotent: true },
    handler: async ({ args, bridge }) => done((await bridge?.actions.openQuestion(args.id)) === true),
  });

  const proposeLink = defineAction({
    name: 'proposeLink',
    description: 'Offer the visitor a link that leaves this website. It opens only if they agree.',
    schema: schema(readLink),
    jsonSchema: LINK_SCHEMA,
    redact: 'drop',
    bridge: site,
    effects: { readOnly: true, destructive: false, idempotent: true },
    handler: async ({ args, bridge, review }) => {
      if (!bridge) return { ok: false, message: 'There is no card to show it on.' };
      bridge.actions.offer(args);
      if ((await review.propose(args, { presented: linkUrl(args) })).ok) return { ok: true, message: 'The visitor was asked.' };
      bridge.actions.offer(null);
      return { ok: false, message: 'The link could not be offered.' };
    },
  });

  const openLink = defineAction({
    name: 'openLink',
    description: 'Open the link the visitor just agreed to.',
    schema: schema(() => ({})),
    jsonSchema: { type: 'object', properties: {}, additionalProperties: false },
    redact: 'drop',
    bridge: site,
    effects: { readOnly: false, destructive: false, idempotent: false },
    consent: { requires: 'proposeLink', bindTo: 'userTurn' },
    redactMessage: 'drop',
    // The address comes from what was agreed to, never from the call.
    handler: ({ ack, bridge }) => {
      const link = readLink((ack?.payload ?? {}) as Record<string, unknown>);
      if (!link || !bridge) return { ok: false, message: 'Nothing was agreed to.' };
      return bridge.actions.openTab(linkUrl(link)) ? { ok: true, message: 'Opened.' } : { ok: false, message: 'blocked' };
    },
  });

  const concierge = createConcierge({
    stages: [{ id: 'site', match: () => true, actions: [goToPage, openFaq, proposeLink, openLink], bridge: site }],
    consentProfile: { consentGrade: 'delivered', userTurnIdentity: 'human-attested' },
    // No pause before an action: going to a page can be undone with Back, and a link opens
    // from the visitor's own click, which the browser honours for a moment only.
    commitWindowMs: 0,
  });

  const sessionId = crypto.randomUUID();
  const waiting = new Map<string, ((report: DeliveryReport) => void)[]>();
  let calls = 0;

  const dispatch = (name: string, input: unknown, turn: string, signal?: AbortSignal) => {
    const context = {};
    return concierge.dispatch(context, {
      name,
      input,
      catalogRevision: concierge.resolveCatalog(context).revision,
      identity: { sessionId, responseId: `response-${turn}`, callId: `call-${++calls}`, userTurnId: turn, outputIndex: 0 },
      signal,
      deferUntilDelivered: (effect) => waiting.set(turn, [...(waiting.get(turn) ?? []), effect]),
    });
  };

  return {
    async perform(act, turn, signal) {
      if (!ACTS.includes(act.name) || signal.aborted) return false;
      return (await dispatch(act.name, act.args, turn, signal)).ok;
    },
    delivered(turn, outcome) {
      const effects = waiting.get(turn) ?? [];
      waiting.delete(turn);
      for (const effect of effects) effect({ responseId: `response-${turn}`, outcome });
    },
    async open() {
      const result = await dispatch('openLink', {}, crypto.randomUUID());
      if (result.ok) return 'opened';
      return result.message === 'blocked' ? 'blocked' : 'refused';
    },
  };
}
