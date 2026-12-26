/* The assistant answers in English only, so its bar appears only on the English site
   and its words stay out of the translation catalogs. */

export const TEXT = {
  ask: 'Ask about FSB',
  followUp: 'Ask a follow-up',
  steerHint: 'Add or change something',
  label: 'Ask the FSB assistant',
  about: 'Concierge',
  aboutLabel: 'About Concierge',
  history: 'Earlier questions',
  noHistory: 'Nothing asked yet',
  untilReload: 'Until you leave',
  send: 'Send',
  steer: 'Steer',
  stop: 'Stop',
  answer: 'AI answer',
  source: 'From this site',
  thinking: 'Thinking',
  searching: 'Searching the site',
  asking: 'Asking before opening a link',
  done: 'Done',
  stopped: 'Stopped',
  here: 'Here it is.',
  open: 'Open',
  notNow: 'Not now',
  opened: 'Opened in a new tab',
  leftClosed: 'Left closed',
  consentNote: 'Nothing leaves this page before you agree.',
  blocked: 'Your browser blocked the new tab. Use this link:',
  reading: (title: string) => `Reading ${title}`,
  goingTo: (page: string) => `Going to ${page}`,
  opening: (question: string) => `Opening "${question}"`,
  openLink: (link: string) => `Open ${link} in a new tab?`,
  draft: (title: string) => `With a draft titled "${title}". You can change it before you post it.`,
} as const;

/** What the visitor reads when no answer came. */
export function problemText(reason: string): string {
  switch (reason) {
    case 'rate_limited':
      return 'That was a lot of questions at once. Try again in a minute.';
    case 'daily_limit':
      return 'You have asked all the questions one person can ask in a day. The answers on Support and the GitHub issues are still there.';
    case 'spend_cap_reached':
      return 'The assistant has reached its limit for now. The answers on Support and the GitHub issues are still there.';
    case 'busy':
      return 'The assistant is busy. Try again in a moment.';
    case 'offline':
      return 'The connection dropped. Try again.';
    case 'timeout':
      return 'That took too long. Try again, or ask in fewer words.';
    default:
      return 'Something went wrong. Try again.';
  }
}
