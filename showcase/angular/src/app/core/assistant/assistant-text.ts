import type { VoiceEnd } from './assistant-voice';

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
  quote: (words: string) => `“${words}”`,
  voice: 'Voice',
  mic: 'Speak instead of typing',
  micFirst:
    "The mic stays on until you end it or leave this tab. What you say goes through FSB's server to OpenRouter, which turns it into text. FSB's server keeps neither the recording nor the text. Nothing is sent while you are silent. To end it, say goodbye or press the red square.",
  micStart: 'Start listening',
  micStop: 'Stop listening',
  micAllow: 'Allow the microphone',
  micOff: 'The mic is off',
  listening: 'Listening',
  sayAgain: 'That did not come through. Say it again.',
  pressOpen: 'Press Open to go there',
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

/** Why the microphone is off. Two of the reasons are the bar's own. */
export type MicOff = VoiceEnd | 'left' | 'not_for_me';

export function micText(why: MicOff): string {
  switch (why) {
    case 'denied':
      return "The microphone is blocked. Allow it for this website in your browser, or for the browser in your system's settings, then press the mic again.";
    case 'no_mic':
      return 'No microphone was found. Connect or enable an input device, then try again.';
    case 'busy':
      return 'The microphone is busy or unavailable. Close other recording apps, then try again.';
    case 'mic_lost':
      return 'The microphone was disconnected, so the mic is off.';
    case 'quiet':
      return 'The mic is off after 5 minutes of quiet.';
    case 'left':
      return 'The mic went off when you left this tab.';
    case 'not_for_me':
      return 'The mic is off, because what it heard did not seem to be for FSB. Press the mic to go on.';
    case 'failing':
      return 'Your speech could not be turned into text three times in a row, so the mic is off. Check your connection, then try again.';
    case 'too_fast':
      return 'That was a lot of speech at once, so the mic is off. Try again in a minute.';
    case 'daily_limit':
      return 'The mic is off, because you have used it as much as one person can in a day. You can still type your questions.';
    case 'spend_cap_reached':
      return 'The mic is off, because the assistant has reached its limit for now. The answers on Support and the GitHub issues are still there.';
    case 'unavailable':
      return 'The mic does not work at the moment. You can still type your questions.';
    case 'failed':
      return 'The microphone could not be started. Try again.';
  }
}
