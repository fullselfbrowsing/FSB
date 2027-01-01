// What the spike has to answer: the seventeen rows, the commands that answer them, and the checks on the phone.

/** The ten apps of S4 (D-31), by the only names that a command, a line or the table has for them. The owner names the last three. */
export const APP_KEYS = ['settings', 'messages', 'mail', 'maps', 'appstore', 'photos', 'safari', 'owner_swiftui', 'owner_crossplatform', 'owner_game'];

/** The bundle ids of the first seven. `serve` hands them to the runner with `set_apps`, so no script and no line holds one. */
export const APPLE_APPS = {
  settings: 'com.apple.Preferences',
  messages: 'com.apple.MobileSMS',
  mail: 'com.apple.mobilemail',
  maps: 'com.apple.Maps',
  appstore: 'com.apple.AppStore',
  photos: 'com.apple.mobileslideshow',
  safari: 'com.apple.mobilesafari',
};

/** The four targets of a tap (D-21). */
const TAP_TARGETS = ['uikit_button', 'swiftui_row', 'safari_link', 'keyboard_key'];

/** The gestures of `act_series`, each with its targets and the calls that make it. Commands.swift holds the same lists. */
export const GESTURES = {
  tap_element: { targets: TAP_TARGETS, routes: ['public'] },
  tap_point: { targets: TAP_TARGETS, routes: ['public', 'private'] },
  long_press: { targets: ['long_press_target'], routes: ['public', 'private'] },
  swipe: { targets: ['swipe_target'], routes: ['public'] },
  drag: { targets: ['drop_zone'], routes: ['public'] },
  home: { targets: ['springboard'], routes: ['public'] },
  app_switcher: { targets: ['springboard'], routes: ['public'] },
  open_link: { targets: ['safari_page'], routes: ['public'] },
};

/** What one pair of gesture and route must reach on every target, unless the owner changes it (D-21). */
export const S7_BAR = { landed: 20, times: 20, targets: TAP_TARGETS };

/** The keys of `press_key`. Commands.swift holds the same list. */
export const KEYS = [
  'home', 'app_switcher', 'return', 'delete', 'space', 'tab', 'text_a', 'text_1', 'back_edge_swipe', 'back_button',
  'volume_up', 'volume_down', 'lock', 'action', 'camera',
];

/** The kinds of field and the ways of typing of `type_cell`, in the order in which `type_run` goes through them. Commands.swift holds the same lists. */
export const FIELDS = ['plain', 'multi', 'secure', 'web'];
export const METHODS = ['xctest_text', 'private_text', 'paste', 'key_taps'];

/** What `notify_wait` and `notify_timed` may press on the runner's own notification, and the four places where the phone is while one comes (D-23). */
export const PRESSES = ['none', 'allow', 'decline'];
export const CONDITIONS = ['in_hand', 'other_app', 'locked', 'face_down'];

/** The system surfaces of S17 (D-26). Commands.swift holds the same list, as it does the two above. */
export const SURFACES = ['permission_alert', 'notification_banner', 'notification_center', 'share_sheet', 'control_center', 'keyboard'];

/** What tells the runner that the phone is locked (S10), in the order in which it looks. System.swift holds the same list. */
export const LOCK_SIGNALS = ['lock_state', 'blanked_screen', 'protected_data', 'cover_sheet'];

/** The ways in which a file or a key goes between the two apps (S12). Sharing.swift holds the same list. */
export const DIRECTIONS = ['runner_to_app', 'app_to_runner'];

/** What iOS says of the phone's heat, the coolest first. Survival.swift holds the same list. */
export const THERMAL_STATES = ['nominal', 'fair', 'serious', 'critical'];

const runner = (...parts) => parts.map((part) => ({ part, by: 'runner' }));
const mac = (...parts) => parts.map((part) => ({ part, by: 'mac' }));
const owner = (...parts) => parts.map((part) => ({ part, by: 'owner' }));
const conditional = (...parts) => parts.map((part) => ({ part, by: 'conditional' }));

/**
 * The rows of the table, in the words of REQUIREMENTS.md, section "Device test".
 * `parts` lists what a row needs, and who gives it: `runner`, `owner`, `mac` or `conditional`. A part with `from` is filled
 * by the lines of another row's part.
 * This list holds the parts that SKELETON.md names. A later plan enters its own together with their cells.
 */
export const ROWS = [
  {
    id: 'S1',
    requirement: 'DT-S01',
    question: 'Whether a development-signed runner starts from its icon with no cable, and whether it starts from the Mac over Wi-Fi.',
    parts: [...runner('start', 'background', 'pairing_route'), ...mac('image_mount', 'journal')],
  },
  {
    id: 'S2',
    requirement: 'DT-S02',
    question: 'Whether the runner stays alive and answers through cable removal, app switches, lock and unlock, Low Power Mode and eight hours idle, and how much storage grew.',
    parts: [...runner('cable', 'app_switch', 'lock', 'low_power', 'long_run', 'storage', 'closed_app'), ...owner('storage_screen')],
  },
  {
    id: 'S3',
    requirement: 'DT-S03',
    question: "When iOS's banner is on screen, whether the phone is usable by hand under it, whether the runner can close and reopen the automation session without dying, and what holding both volume buttons does.",
    parts: [...runner('probe', 'cycle', 'volume_buttons'), ...owner('banner', 'by_hand')],
  },
  {
    id: 'S4',
    requirement: 'DT-S04',
    question: 'Read time (median and 90th percentile) and projected size on ten everyday apps, by the public call and by the private one.',
    parts: runner(...APP_KEYS, 'eager'),
  },
  {
    id: 'S5',
    requirement: 'DT-S05',
    question: 'Whether web content is in the tree for Safari and for web views inside apps.',
    parts: runner('fixture_webview', 'safari'),
  },
  {
    id: 'S6',
    requirement: 'DT-S06',
    question: 'Whether a content-keyed ref is the same for the same row after scroll-and-return in a recycled list.',
    parts: runner('same_key'),
  },
  {
    id: 'S7',
    requirement: 'DT-S07',
    question: 'The success count out of 20 for tap by element, tap by point, long press, swipe, drag, Home, the app switcher and opening a link, and whether a path of several points and the other `press_key` keys work.',
    parts: [
      ...runner(...Object.keys(GESTURES), 'tap_point_private', 'long_press_private', 'multi_point_path', ...KEYS.filter((key) => key !== 'lock').map((key) => `key_${key}`)),
      // No sitting presses it as a key: `lock_now` makes the same call and is followed by the owner's passcode.
      { part: 'lock', by: 'runner', from: { row: 'S10', part: 'lock' } },
    ],
  },
  {
    id: 'S8',
    requirement: 'DT-S08',
    question: 'For each of four field kinds and four scripts, which typing method delivers the exact text. The runs are made both within ten minutes of a restart and more than thirty minutes after one, because the fault is reported to hide after a restart.',
    parts: runner('early', 'late', 'after_eight_hours'),
  },
  {
    id: 'S9',
    requirement: 'DT-S09',
    question: 'The cost of a screenshot against a full read, as the change signal after an action.',
    parts: runner('cost'),
  },
  {
    id: 'S10',
    requirement: 'DT-S10',
    question: 'What can be read with the screen locked, whether the display can be woken, and how the runner can tell that the phone is locked.',
    parts: [...runner('signal', 'lock', 'read_locked', 'wake'), ...owner('display_woke')],
  },
  {
    id: 'S11',
    requirement: 'DT-S11',
    question: "Whether the runner can post a notification with Allow and Decline and receive the answer while another app is in front, which thread the answer arrives on, whether it arrives during an XCUITest call, and how FSB's own notification appears in the tree.",
    parts: runner('authorize', 'answer', 'own_tree', 'stale', ...CONDITIONS),
  },
  {
    id: 'S12',
    requirement: 'DT-S12',
    question: 'Whether the runner can be signed with an App Group and a shared Keychain group and share a file and a key with the app, on the paid team and on a free Apple ID, and whether loopback between the two works if not.',
    parts: [...mac('signing'), ...runner('probe', 'file', 'key', 'loopback'), ...conditional('resigned', 'resigned_free')],
  },
  {
    id: 'S13',
    requirement: 'DT-S13',
    question: 'Whether the Local Network alert appears for the runner, and whether a socket to the Mac holds for hours with a ping every 25 s after the runner leaves the foreground.',
    // The socket of the long run is the one that is held for hours.
    parts: [...runner('connect', 'wrong_pin'), { part: 'hold', by: 'runner', from: { row: 'S2', part: 'long_run' } }, ...owner('alert')],
  },
  {
    id: 'S14',
    requirement: 'DT-S14',
    question: 'Battery per hour idle and under a ten-minute scripted loop, and heat.',
    parts: [...runner('idle', 'loop'), ...owner('heat')],
  },
  {
    id: 'S15',
    requirement: 'DT-S15',
    question: `The steps and time to bring the runner back after a restart with the Mac nearby, whether the Mac remounts with no cable, whether iOS 27's "Pair with app" row exists and pairs, and whether a link from the app starts the runner as an icon tap does.`,
    parts: mac('remount_no_cable', 'connection'),
  },
  {
    id: 'S16',
    requirement: 'DT-S16',
    question: 'How the bundle id of the front app is found when FSB did not open it, which call opens an app by bundle id, and whether any list of apps exists.',
    parts: runner('front_app', 'switch_series', 'launch_app', 'app_list', 'probe_cost'),
  },
  {
    id: 'S17',
    requirement: 'DT-S17',
    question: "Which system surfaces can be read and touched: the system's own alerts, permission prompts, the share sheet, Control Center, Notification Center and the keyboard.",
    parts: runner(...SURFACES, 'auto_press'),
  },
];

const VALUE = ['value'];
const NOT_HERE = ['not_possible_on_simulator'];
const PARTLY = [...VALUE, ...NOT_HERE];
const PERHAPS = ['value', 'no_call_found'];

/** `part` stays null unless the command fills one part only. A late answer, whose step this harness never sent, has no other way to its cell. */
const command = (row, sim, { part = null, rehearsal_only = false } = {}) => ({ row, part, sim, rehearsal_only });
const rehearsalOnly = { rehearsal_only: true };

/** The command catalogue of SKELETON.md. `sim` lists the statuses the simulator may answer with (D-43). */
export const COMMANDS = {
  evidence: command('meta', VALUE),
  set_apps: command('meta', VALUE),
  open_fixture: command('meta', VALUE),
  fixture_state: command('meta', VALUE, rehearsalOnly),
  show_status: command('meta', VALUE),
  fail_on_purpose: command('meta', VALUE, rehearsalOnly),
  sleep: command('meta', VALUE),
  stop: command('meta', VALUE),

  start_report: command('S1', VALUE, { part: 'start' }),
  background_survival: command('S1', VALUE, { part: 'background' }),
  pairing_route: command('S1', PARTLY, { part: 'pairing_route' }),

  alive_sample: command('S2', VALUE),
  storage_sample: command('S2', VALUE, { part: 'storage' }),
  call_closed_app: command('S2', VALUE, { part: 'closed_app' }),
  long_run: command('S2', VALUE, { part: 'long_run' }),

  session_probe: command('S3', PERHAPS, { part: 'probe' }),
  session_cycle: command('S3', PERHAPS, { part: 'cycle' }),
  invalidation_watch: command('S3', NOT_HERE, { part: 'volume_buttons' }),

  read_tree: command('S4', VALUE, rehearsalOnly),
  read_series: command('S4', VALUE),
  web_content: command('S5', VALUE),
  stable_key: command('S6', VALUE, { part: 'same_key' }),

  act_series: command('S7', VALUE),
  multi_point_path: command('S7', VALUE, { part: 'multi_point_path' }),
  press_key: command('S7', PARTLY),

  type_cell: command('S8', VALUE, rehearsalOnly),
  type_run: command('S8', VALUE),
  screenshot_cost: command('S9', VALUE, { part: 'cost' }),

  lock_probe: command('S10', NOT_HERE, { part: 'signal' }),
  lock_now: command('S10', NOT_HERE, { part: 'lock' }),
  read_while_locked: command('S10', NOT_HERE, { part: 'read_locked' }),
  wake: command('S10', NOT_HERE, { part: 'wake' }),

  notify_authorize: command('S11', VALUE, { part: 'authorize' }),
  notify_post: command('S11', VALUE, { part: 'answer' }),
  notify_wait: command('S11', VALUE, { part: 'answer' }),
  notify_own_tree: command('S11', VALUE, { part: 'own_tree' }),
  notify_stale: command('S11', VALUE, { part: 'stale' }),
  notify_timed: command('S11', PARTLY),

  share_probe: command('S12', NOT_HERE, { part: 'probe' }),
  share_file: command('S12', NOT_HERE, { part: 'file' }),
  share_key: command('S12', NOT_HERE, { part: 'key' }),
  loopback_test: command('S12', VALUE, { part: 'loopback' }),

  wire_report: command('S13', VALUE, { part: 'connect' }),
  ping_hold: command('S13', VALUE, { part: 'hold', rehearsal_only: true }),
  wrong_pin_check: command('S13', VALUE, { part: 'wrong_pin' }),
  local_network_alert: command('S13', NOT_HERE, { part: 'alert' }),

  battery_sample: command('S14', NOT_HERE, { part: 'idle' }),
  loop_ten_minutes: command('S14', VALUE, { part: 'loop' }),

  front_app: command('S16', PERHAPS, { part: 'front_app' }),
  switch_series: command('S16', PERHAPS, { part: 'switch_series' }),
  launch_app: command('S16', PERHAPS, { part: 'launch_app' }),
  app_list_probe: command('S16', PERHAPS, { part: 'app_list' }),
  probe_cost: command('S16', PERHAPS, { part: 'probe_cost' }),

  surface_read: command('S17', VALUE),
  surface_touch: command('S17', VALUE),
  interruption_auto_press: command('S17', VALUE, { part: 'auto_press' }),
};

/** The checks that only the owner's iPhone can pass. DEVICE-GAP.md holds their state. */
export const P_CHECKS = [
  ['P0', 'RD-SPIKE', 'The signed spike installs on the iPhone, and its results file comes back with `devicectl`'],
  ['P1', 'DT-S01', 'Five starts recorded separately: the icon, the icon on a build Xcode installed, `devicectl` over Wi-Fi, a link, and alive after the first move to the background. The route for the pairing code'],
  ['P2', 'DT-S02', 'Alive and answering through cable removal, app switches, lock and unlock, Low Power Mode and eight hours. Free space and container size before and after'],
  ['P3', 'DT-S03', 'The banner, the phone used by hand under it, the session closed and reopened ten times, and both volume buttons'],
  ['P4', 'DT-S04', 'Read time (median and 90th percentile) and projected size on the ten apps, by the public and the private call'],
  ['P5', 'DT-S05', 'Web content in the tree: Safari, and a web view inside an app'],
  ['P6', 'DT-S06', 'The same key for the same row after scroll-and-return'],
  ['P7', 'DT-S07', '20 of 20 for each gesture and button, a path of several points, and the other keys'],
  ['P8', 'DT-S08', "Four field kinds by four scripts by each method, within ten minutes of a restart and more than thirty minutes after. The secure field's marker searched for in the log"],
  ['P9', 'DT-S09', 'The cost of a screenshot against a full read'],
  ['P10', 'DT-S10', 'What is readable when locked, the wake, and the lock signal'],
  ['P11', 'DT-S11', "A notification with two actions, the thread, an answer during an XCUITest call, a stale notification, the runner's own notification in the tree, and the owner's four timings"],
  ['P12', 'DT-S12', 'Signed with an App Group and a Keychain group, a file and a key shared both ways, again after a re-sign, a free Apple ID if the owner says so, and loopback if sharing fails'],
  ['P13', 'DT-S13', 'The Local Network alert, and the socket held for hours with a ping every 25 s'],
  ['P14', 'DT-S14', 'Battery per hour idle and under the ten-minute loop, and heat'],
  ['P15', 'DT-S15', 'Steps and time back after a restart, a remount with no cable, "Pair with app", and the link start'],
  ['P16', 'DT-S16', 'The right front app in 50 of 50 switches, the launch call, any list of apps, and the probe cost at 50, 200 and 500 ids'],
  ['P17', 'DT-S17', 'System alerts, permission prompts, the share sheet, Control Center, Notification Center and the keyboard, read and touched'],
  ['P18', 'DT-GO', "The owner's written go or no-go against the stop rules (S1, S2, S7, S8, S16)"],
].map(([id, requirement, check]) => ({ id, requirement, check }));
