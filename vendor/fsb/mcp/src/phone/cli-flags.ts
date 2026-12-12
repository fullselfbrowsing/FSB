/**
 * How the command line's three phone flags are read: --no-lan, --phone and
 * --usb.
 *
 * The entry point's argument parser is upstream's. It gives a flag `true`
 * only when nothing it can take as a value follows: `--flag=value` gives the
 * flag that text, and `--flag word` gives it the word and takes the word off
 * the line. So `--no-lan stdio` leaves `flags['no-lan'] === 'stdio'`, and a
 * test for `=== true` reads the flag as not given. Here a flag is on when it
 * was written, whatever it was given, unless it was written off with `false`.
 */

/** The commands the entry point knows. A flag that took one of these as its value took the command off the line. */
const COMMANDS: ReadonlySet<string> = new Set([
  'stdio',
  'serve',
  'http',
  'status',
  'doctor',
  'pair',
  'setup',
  'wait-for-extension',
  'help',
  'install',
  'uninstall',
]);

/** The three flags read here, as they are written after the two dashes. */
const PHONE_FLAGS = ['no-lan', 'phone', 'usb'] as const;

/** The commands on which --phone chooses what the command does. On a server it is accepted and ignored. */
const PHONE_COMMANDS: ReadonlySet<string> = new Set(['pair', 'install']);

/** What --phone may be given on those commands and still mean plain "on". */
const PLAIN_ON: ReadonlySet<unknown> = new Set([true, 'true', '1']);

export interface PhoneFlags {
  /** --no-lan: the Wi-Fi listener stays closed. */
  noLan: boolean;
  /** --phone: `pair` and `install` are about a phone. */
  phone: boolean;
  /** --usb: the code is for the cable. */
  usb: boolean;
  /**
   * One line for stderr when the command line cannot be what was meant, or
   * null. The caller prints it, does nothing else, and exits with status 2.
   */
  usage: string | null;
}

/** True when the flag was written and was not written off. Only a flag that was given counts. */
export function flagIsOn(flags: Readonly<Record<string, unknown>>, name: string): boolean {
  if (!Object.hasOwn(flags, name)) return false;
  const value = flags[name];
  return value !== false && value !== 'false';
}

function usageFor(command: string, flags: Readonly<Record<string, unknown>>): string | null {
  // Someone who asked for the help text gets the help text.
  if (command === 'help') return null;
  for (const name of PHONE_FLAGS) {
    if (!Object.hasOwn(flags, name)) continue;
    const value = flags[name];
    // `--no-lan serve` is read as --no-lan with the value "serve", and the
    // command is then the default, stdio. Starting the wrong server quietly
    // is worse than not starting.
    if (typeof value === 'string' && COMMANDS.has(value) && value !== command) {
      return `--${name} takes no value, so "${value}" after it was not read as the command. `
        + `Write the command first: fsb-mcp-server ${value} --${name}`;
    }
  }
  if (PHONE_COMMANDS.has(command) && flagIsOn(flags, 'phone') && !PLAIN_ON.has(flags.phone)) {
    // `pair --phone usb` would otherwise fall through to the browser's
    // diagnostic pairing code, which is not what was asked for.
    return `--phone takes no value. For a phone on the cable write: fsb-mcp-server ${command} --phone --usb`;
  }
  return null;
}

/** The phone flags of one command line, as upstream's parser left them. */
export function readPhoneFlags(command: string, flags: Readonly<Record<string, unknown>>): PhoneFlags {
  return {
    noLan: flagIsOn(flags, 'no-lan'),
    phone: flagIsOn(flags, 'phone'),
    usb: flagIsOn(flags, 'usb'),
    usage: usageFor(command, flags),
  };
}
