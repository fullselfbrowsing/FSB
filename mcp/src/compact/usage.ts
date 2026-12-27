/**
 * How often each operation was used, from which the compact index decides
 * what to show up front (#223).
 *
 * An operation gets a signature line in its tool's description when it was
 * used in at least SIGNATURE_SHARE of the sessions counted: a line of about
 * 20 tokens pays for itself well below that share, and a bare name costs
 * almost nothing. Optional arguments are shown in the order of `args`, which
 * is by use, then in schema order, three at most.
 *
 * The counts are from the maintainer's Claude Code sessions that called FSB.
 * Regenerate the table with the command on its first line and paste it below;
 * nothing else in this file needs to change. Tool names and argument names
 * only: no argument values or results were read.
 */

export type OpUsage = Readonly<{ sessions: number; calls: number; args: readonly string[] }>;

/** The share of sessions an operation must be used in to get a signature line. */
export const SIGNATURE_SHARE = 0.02;

// node scripts/perf/tool-usage.mjs --ts --since 2026-12-03 --until 2026-12-21
export const USAGE_SESSIONS = 28;

export const OP_USAGE: Readonly<Record<string, OpUsage>> = Object.freeze({
  capture_screenshot: { sessions: 12, calls: 82, args: ['wait_ms', 'mode', 'viewport_height', 'viewport_width', 'device_mode', 'selector'] },
  check_box: { sessions: 3, calls: 7, args: ['selector'] },
  click: { sessions: 14, calls: 106, args: ['selector', 'text'] },
  click_at: { sessions: 1, calls: 1, args: ['x', 'y'] },
  close_tab: { sessions: 16, calls: 46, args: ['allow_active'] },
  complete_task: { sessions: 10, calls: 12, args: ['summary'] },
  drag_drop: { sessions: 1, calls: 2, args: ['sourceSelector', 'targetSelector'] },
  execute_js: { sessions: 16, calls: 192, args: ['code'] },
  get_attribute: { sessions: 1, calls: 1, args: ['attribute', 'selector'] },
  get_dom_snapshot: { sessions: 3, calls: 4, args: ['maxElements'] },
  get_logs: { sessions: 1, calls: 2, args: ['count'] },
  get_memory_stats: { sessions: 2, calls: 3, args: [] },
  get_page_snapshot: { sessions: 13, calls: 65, args: [] },
  get_session_detail: { sessions: 2, calls: 5, args: ['format', 'sessionId'] },
  get_session_replay: { sessions: 1, calls: 1, args: ['sessionId'] },
  get_task_status: { sessions: 1, calls: 1, args: [] },
  get_text: { sessions: 6, calls: 29, args: ['selector'] },
  get_trigger_status: { sessions: 1, calls: 1, args: ['trigger_id'] },
  go_back: { sessions: 3, calls: 7, args: [] },
  go_forward: { sessions: 1, calls: 2, args: [] },
  hover: { sessions: 2, calls: 3, args: ['selector'] },
  insert_text: { sessions: 1, calls: 1, args: ['text'] },
  invoke_capability: { sessions: 1, calls: 1, args: ['slug'] },
  list_browsers: { sessions: 21, calls: 70, args: [] },
  list_credentials: { sessions: 1, calls: 2, args: [] },
  list_sessions: { sessions: 6, calls: 9, args: ['limit'] },
  list_tabs: { sessions: 16, calls: 38, args: ['browser'] },
  list_triggers: { sessions: 2, calls: 3, args: ['include_terminal'] },
  navigate: { sessions: 15, calls: 82, args: ['url'] },
  open_tab: { sessions: 22, calls: 79, args: ['url', 'active', 'browser'] },
  pair_phone: { sessions: 3, calls: 17, args: ['mode'] },
  press_enter: { sessions: 1, calls: 1, args: ['selector'] },
  press_key: { sessions: 7, calls: 34, args: ['key', 'shift'] },
  read_page: { sessions: 13, calls: 84, args: ['full'] },
  refresh: { sessions: 2, calls: 3, args: [] },
  run_task: { sessions: 1, calls: 1, args: ['browser', 'task'] },
  scroll: { sessions: 3, calls: 15, args: ['direction', 'amount'] },
  scroll_at: { sessions: 1, calls: 3, args: ['deltaY', 'x', 'y', 'deltaX'] },
  scroll_to_bottom: { sessions: 1, calls: 1, args: [] },
  scroll_to_element: { sessions: 2, calls: 5, args: ['selector'] },
  scroll_to_top: { sessions: 2, calls: 2, args: [] },
  search: { sessions: 1, calls: 1, args: ['query'] },
  search_capabilities: { sessions: 2, calls: 8, args: ['query', 'topN'] },
  search_memory: { sessions: 1, calls: 1, args: ['query', 'topN'] },
  select_option: { sessions: 5, calls: 9, args: ['selector', 'value'] },
  set_attribute: { sessions: 1, calls: 1, args: ['attribute', 'selector', 'value'] },
  settings: { sessions: 3, calls: 3, args: ['key'] },
  stop_trigger: { sessions: 2, calls: 2, args: ['trigger_id'] },
  switch_tab: { sessions: 6, calls: 8, args: ['active', 'tabId'] },
  trigger: { sessions: 3, calls: 5, args: ['condition', 'detached', 'selector', 'rearm_on_fire', 'watch', 'timeout_ms'] },
  type_text: { sessions: 11, calls: 35, args: ['selector', 'text', 'clear_first'] },
});

/** Whether an operation is used often enough to be shown with its arguments. */
export function isInUse(name: string): boolean {
  const usage = Object.hasOwn(OP_USAGE, name) ? OP_USAGE[name] : null;
  return usage !== null && USAGE_SESSIONS > 0 && usage.sessions / USAGE_SESSIONS >= SIGNATURE_SHARE;
}

/** The arguments of an operation in the order they are used most. */
export function argumentsByUse(name: string): readonly string[] {
  return Object.hasOwn(OP_USAGE, name) ? OP_USAGE[name].args : [];
}
