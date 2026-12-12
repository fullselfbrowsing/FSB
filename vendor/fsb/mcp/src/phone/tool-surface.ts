import { phoneDisconnectedWording } from './wording.js';
import { PHONE_TOOLS } from './parity-tools.js';

export const HIDDEN_PHONE_TOOLS = [
  'hover',
  'drop_file',
  'upload_file',
  'execute_js',
  'set_attribute',
  'fill_sheet',
  'read_sheet',
  'search',
  'go_forward',
  'refresh',
] as const;

export const LATER_PHONE_TOOLS = [
  'run_task',
  'stop_task',
  'get_task_status',
  'get_site_guides',
] as const;

export const PHONE_ALLOWLIST = [
  'click',
  'double_click',
  'double_click_at',
  'click_and_hold',
  'click_at',
  'drag',
  'scroll_at',
  'type_text',
  'clear_input',
  'insert_text',
  'press_enter',
  'check_box',
  'focus',
  'select_text_range',
  'scroll',
  'go_back',
  'get_page_snapshot',
  'read_page',
  'get_text',
  'get_attribute',
  'complete_task',
  'partial_task',
  'fail_task',
  'start_visual_session',
  'end_visual_session',
  'drag_variable_speed',
  'drag_drop',
  'press_key',
  'select_option',
  'right_click',
  'scroll_to_top',
  'scroll_to_bottom',
  'scroll_to_element',
  'navigate',
  'list_tabs',
  'open_tab',
  'switch_tab',
  'close_tab',
  'get_dom_snapshot',
  'capture_screenshot',
  ...PHONE_TOOLS.map((tool) => tool.name),
] as const;

const hidden = new Set<string>(HIDDEN_PHONE_TOOLS);
const later = new Set<string>(LATER_PHONE_TOOLS);
const allow = new Set<string>(PHONE_ALLOWLIST);

const remoteLong = new Set<string>(['run_task', 'stop_task', 'get_task_status']);

export function isPhoneAdvertised(name: string): boolean {
  return allow.has(name) && !hidden.has(name) && !later.has(name);
}

export function isRemoteAdvertised(name: string): boolean {
  if (remoteLong.has(name)) return true;
  return isPhoneAdvertised(name);
}

export function advertisedPhoneTools(registered: readonly string[]): string[] {
  return registered.filter((name) => isPhoneAdvertised(name));
}

export function phoneDispatch(
  name: string,
): { success: false; errorCode: 'TOOL_ABSENT' } | { forward: true } {
  if (!isPhoneAdvertised(name)) {
    return { success: false, errorCode: 'TOOL_ABSENT' };
  }
  return { forward: true };
}

export { phoneDisconnectedWording };
