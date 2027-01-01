// The runner's messages and the Mac's labels that the tests start from.

/** The labels of a start that counts (D-13). */
export const COUNTING_LABELS = {
  launched_by: 'icon',
  install_method: 'devicectl-install',
  cable: 'detached',
  build_variant: 'default',
  sitting: 'first',
};

export const RUNNER_EVIDENCE = {
  environment: 'device',
  model: 'iPhone18,1',
  os_build: '24C64',
  runner_build: '7',
  configuration: 'Debug',
  start_method: 'bare',
  debugger: false,
  process_age_s: 41.5,
  minutes_since_restart: 12,
  screen_recording_active: false,
  frameworks_embedded: false,
  config_source: 'generated',
  low_power: false,
};

export const SIMULATOR_EVIDENCE = {
  ...RUNNER_EVIDENCE,
  environment: 'simulator',
  model: 'iPhone18,3',
  start_method: 'xcodebuild',
  minutes_since_restart: null,
  config_source: 'environment',
};

export const SIMULATOR_LABELS = {
  launched_by: 'xcodebuild-test',
  install_method: 'xcodebuild',
  cable: 'not_applicable',
  build_variant: 'default',
  sitting: 'rehearsal',
};

export const hello = (over = {}) => ({ cmd: 'hello', run: '0a1b2c3d', rseq: 0, evidence: RUNNER_EVIDENCE, ...over });

/** The answer to twenty taps, the example most tests use. */
export const answer = (over = {}) => ({
  id: 3,
  run: '0a1b2c3d',
  cmd: 'act_series',
  status: 'value',
  value: { gesture: 'tap_element', target: 'uikit_button', route: 'public', times: 20, landed: 20 },
  duration_ms: 7012.4,
  rseq: 4,
  evidence: RUNNER_EVIDENCE,
  ...over,
});
