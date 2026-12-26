// Microphone permission status and recovery actions for the control panel.
// The feature toggle is persisted by options.js; Chrome remains the authority
// for the extension origin's actual microphone permission. In Safari the
// microphone belongs to FSB's Mac app, and NativeMicSettingsController shows
// what macOS says about it and tests it.

(() => {
  'use strict';

  const PERMISSION_PAGE = 'ui/microphone-permission.html';
  const MICROPHONE_SETTINGS_URL = 'chrome://settings/content/microphone';

  function setHidden(element, hidden) {
    if (element) element.hidden = hidden;
  }

  function setButtonLabel(button, label) {
    if (!button) return;
    const labelElement = button.querySelector?.('span');
    if (labelElement) labelElement.textContent = label;
    else button.textContent = label;
  }

  class VoiceInputSettingsController {
    constructor(options = {}) {
      this.statusElement = options.statusElement || null;
      this.detailElement = options.detailElement || null;
      this.permissionButton = options.permissionButton || null;
      this.settingsButton = options.settingsButton || null;
      this.permissions = options.permissions || globalThis.navigator?.permissions || null;
      this.mediaDevices = options.mediaDevices || globalThis.navigator?.mediaDevices || null;
      this.tabs = options.tabs || globalThis.chrome?.tabs || null;
      this.runtime = options.runtime || globalThis.chrome?.runtime || null;
      this.onError = typeof options.onError === 'function' ? options.onError : () => {};

      this.permissionStatus = null;
      this.permissionState = 'checking';
      this._permissionChangeHandler = null;
      this._initialized = false;
    }

    init() {
      if (!this._initialized) {
        this._initialized = true;
        this.permissionButton?.addEventListener('click', () => {
          void this.openPermissionPage();
        });
        this.settingsButton?.addEventListener('click', () => {
          void this.openChromeSettings();
        });
      }
      return this.refreshPermissionStatus();
    }

    async refreshPermissionStatus() {
      if (typeof this.mediaDevices?.getUserMedia !== 'function') {
        this._render('unavailable');
        return this.permissionState;
      }

      if (typeof this.permissions?.query !== 'function') {
        this._render(
          'prompt',
          'Chrome will confirm microphone access on the FSB permission page.'
        );
        return this.permissionState;
      }

      this._render('checking');
      try {
        const status = await this.permissions.query({ name: 'microphone' });
        this._watchPermissionStatus(status);
        this._render(status?.state);
      } catch (_error) {
        this._render(
          'prompt',
          'Chrome will confirm microphone access on the FSB permission page.'
        );
      }
      return this.permissionState;
    }

    async handleSavedChange(previousEnabled, nextEnabled) {
      if (previousEnabled !== false || nextEnabled !== true) return false;
      const state = await this.refreshPermissionStatus();
      if (state === 'granted' || state === 'unavailable') return false;
      await this.openPermissionPage();
      return true;
    }

    async openPermissionPage() {
      if (typeof this.tabs?.create !== 'function' || typeof this.runtime?.getURL !== 'function') {
        this.onError('Chrome could not open the FSB microphone permission page');
        return false;
      }
      try {
        await this.tabs.create({
          url: this.runtime.getURL(PERMISSION_PAGE),
          active: true
        });
        return true;
      } catch (_error) {
        this.onError('Chrome could not open the FSB microphone permission page');
        return false;
      }
    }

    async openChromeSettings() {
      if (typeof this.tabs?.create !== 'function') {
        this.onError('Open chrome://settings/content/microphone to manage microphone access');
        return false;
      }
      try {
        await this.tabs.create({ url: MICROPHONE_SETTINGS_URL, active: true });
        return true;
      } catch (_error) {
        this.onError('Open chrome://settings/content/microphone to manage microphone access');
        return false;
      }
    }

    _watchPermissionStatus(status) {
      if (this.permissionStatus && this._permissionChangeHandler) {
        this.permissionStatus.removeEventListener?.('change', this._permissionChangeHandler);
      }
      this.permissionStatus = status || null;
      this._permissionChangeHandler = () => this._render(this.permissionStatus?.state);
      this.permissionStatus?.addEventListener?.('change', this._permissionChangeHandler);
    }

    _render(rawState, detailOverride = '') {
      const state = ['granted', 'prompt', 'denied', 'unavailable', 'checking'].includes(rawState)
        ? rawState
        : 'prompt';
      const presentation = {
        checking: {
          label: 'Checking microphone permission…',
          detail: 'Chrome manages the extension-wide microphone grant.',
          permissionAction: '',
          showSettings: false
        },
        granted: {
          label: 'Microphone permission: Allowed',
          detail: 'FSB can use this grant in its bar on every website.',
          permissionAction: '',
          showSettings: true
        },
        prompt: {
          label: 'Microphone permission: Setup required',
          detail: 'Allow access once for the FSB extension; Chrome remembers the choice.',
          permissionAction: 'Enable microphone',
          showSettings: false
        },
        denied: {
          label: 'Microphone permission: Blocked',
          detail: 'Review the recovery instructions or remove FSB from Chrome’s blocked list.',
          permissionAction: 'Review microphone access',
          showSettings: true
        },
        unavailable: {
          label: 'Microphone permission: Unavailable',
          detail: 'This browser does not provide microphone access to extension pages.',
          permissionAction: '',
          showSettings: false
        }
      }[state];

      this.permissionState = state;
      if (this.statusElement) {
        this.statusElement.dataset.state = state;
        this.statusElement.textContent = presentation.label;
      }
      if (this.detailElement) {
        this.detailElement.textContent = detailOverride || presentation.detail;
      }
      setButtonLabel(this.permissionButton, presentation.permissionAction);
      setHidden(this.permissionButton, !presentation.permissionAction);
      setHidden(this.settingsButton, !presentation.showSettings);
    }
  }

  // Safari. FSB hears through its Mac app there (utils/native-mic.js), and
  // macOS grants that app the microphone, not the browser. The worker tells the
  // state over a port and, on request, listens for ten seconds and sends a
  // level about ten times a second. Sound never reaches this page.
  const NATIVE_PORT = 'fsb-mic-test';
  // By what macOS says: the dot's colour (the states of the Chrome panel), the
  // label and the line under it. A Mac that forbids the microphone reads as off.
  const NATIVE_STATES = Object.freeze({
    granted: {
      state: 'granted',
      label: 'Microphone: allowed',
      detail: 'In Safari, FSB hears through its Mac app. macOS grants the microphone once, for every website.'
    },
    undetermined: {
      state: 'prompt',
      label: 'Microphone: not asked yet',
      detail: 'macOS asks once when FSB first listens. Test the microphone to answer now.'
    },
    denied: {
      state: 'denied',
      label: 'Microphone: off for FSB',
      detail: 'Turn it on in System Settings, under Privacy & Security, then Microphone. The FSB app has a button for it.'
    },
    unknown: {
      state: 'unavailable',
      label: "Microphone: FSB's app did not answer",
      detail: 'Open the FSB app once, then reload this page.'
    }
  });
  const NATIVE_LINES = Object.freeze({
    checking: 'Checking microphone permission…',
    test: 'Test microphone',
    listening: 'Listening. Say something.',
    heard: 'The microphone works.',
    silent: 'FSB heard nothing. Check the input in System Settings, under Sound.',
    unfinished: 'The microphone test did not finish.'
  });

  class NativeMicSettingsController {
    /**
     * @param {Object} options
     *   statusElement, detailElement   the two lines of the permission panel
     *   testButton                     its first button, which becomes "Test microphone"
     *   hide                           what only Chrome's panel needs
     *   write(node, english)           options.js fsbUiSet: the line in the user's language
     *   connect()                      a port named NATIVE_PORT to the worker
     *   document
     */
    constructor(options = {}) {
      this.statusElement = options.statusElement || null;
      this.detailElement = options.detailElement || null;
      this.testButton = options.testButton || null;
      this.hide = Array.isArray(options.hide) ? options.hide : [];
      this.write = typeof options.write === 'function'
        ? options.write
        : (node, english) => { if (node) node.textContent = english; };
      this.connect = typeof options.connect === 'function' ? options.connect : null;
      this.document = options.document || globalThis.document || null;

      this.port = null;
      this.permission = 'checking';
      this.testing = false;
      this.result = '';
      this.meter = null;
      this.level = null;
      this._initialized = false;
    }

    init() {
      if (this._initialized) return;
      this._initialized = true;
      for (const element of this.hide) setHidden(element, true);
      if (this.detailElement && this.document) {
        // The level of a test, under the two lines. A picture of what the
        // status line says in words, so assistive technology skips it.
        this.meter = this.document.createElement('span');
        this.meter.className = 'voice-mic-meter';
        this.meter.hidden = true;
        this.meter.setAttribute('aria-hidden', 'true');
        this.level = this.document.createElement('span');
        this.level.className = 'voice-mic-level';
        this.meter.append(this.level);
        this.detailElement.after(this.meter);
        // A test's result appears in this line, so it is announced like the state.
        this.detailElement.setAttribute('aria-live', 'polite');
      }
      this.write(this.testButton?.querySelector?.('span') || this.testButton, NATIVE_LINES.test);
      this.testButton?.addEventListener('click', () => this.test());
      // The user comes back from System Settings with the microphone on or off.
      this.document?.addEventListener?.('visibilitychange', () => {
        if (!this.document.hidden && !this.testing) this._ask({ type: 'status' });
      });
      this._render();
      this._ask({ type: 'status' });
    }

    test() {
      if (this.testing) return;
      this.testing = true;
      this.result = '';
      this._render();
      if (!this._ask({ type: 'start' })) this._finish(NATIVE_LINES.unfinished);
    }

    /** Sends on the port, opening one first. A new port tells the state by itself. */
    _ask(message) {
      if (!this.connect) { this._state('unknown'); return false; }
      try {
        if (!this.port) {
          const port = this.connect();
          this.port = port;
          port.onMessage.addListener((answer) => { if (this.port === port) this._answer(answer); });
          port.onDisconnect.addListener(() => {
            if (this.port !== port) return;
            this.port = null;
            // The worker closes a port it does not serve, or was unloaded.
            if (this.testing) this._finish(NATIVE_LINES.unfinished);
            else if (this.permission === 'checking') this._state('unknown');
          });
          if (message.type === 'status') return true;
        }
        this.port.postMessage(message);
        return true;
      } catch (_error) {
        this.port = null;
        this._state('unknown');
        return false;
      }
    }

    _answer(answer) {
      if (!answer || typeof answer !== 'object') return;
      if (answer.type === 'status') this._state(answer.ok === true ? answer.permission : 'unknown');
      else if (!this.testing) return;
      else if (answer.type === 'listening') { this.result = NATIVE_LINES.listening; this._render(); }
      else if (answer.type === 'level') this._level(answer.level);
      else if (answer.type === 'done') this._finish(answer.heard === true ? NATIVE_LINES.heard : NATIVE_LINES.silent);
      // macOS said no: the state that follows says so better than a failed test.
      else if (answer.type === 'failed') this._finish(['denied', 'restricted'].includes(answer.why) ? '' : NATIVE_LINES.unfinished);
      else if (answer.type === 'ended') this._finish(NATIVE_LINES.unfinished);
    }

    _state(permission) {
      this.permission = permission === 'restricted' ? 'denied'
        : (Object.prototype.hasOwnProperty.call(NATIVE_STATES, permission) ? permission : 'unknown');
      this._render();
    }

    _finish(line) {
      this.testing = false;
      this.result = line;
      this._level(0);
      this._render();
    }

    _level(value) {
      if (!this.level) return;
      const level = Math.min(1, Math.max(0, Number(value) || 0));
      this.level.style.width = Math.round(level * 100) + '%';
    }

    _render() {
      const known = NATIVE_STATES[this.permission];
      if (this.statusElement) {
        this.statusElement.dataset.state = known ? known.state : 'checking';
        this.write(this.statusElement, known ? known.label : NATIVE_LINES.checking);
      }
      // A test's line stays under the state until the next test.
      if (this.detailElement) this.write(this.detailElement, this.result || (known ? known.detail : NATIVE_STATES.granted.detail));
      const listening = this.testing && this.result === NATIVE_LINES.listening;
      setHidden(this.meter, !listening);
      if (this.testButton) {
        // Nothing to test without the app, and macOS will not ask again once it is off.
        setHidden(this.testButton, !known || this.permission === 'unknown' || this.permission === 'denied');
        this.testButton.disabled = this.testing;
      }
    }
  }

  // Why continuous voice mode cannot be switched on, by the reason of
  // FsbVoiceModels.continuous (utils/voice-models.js).
  const CONTINUOUS_LINES = Object.freeze({
    voice_off: 'Turn on microphone voice input first.',
    no_key: 'Needs an OpenRouter API key or Complimentary Credits. Add your key in API Configuration.',
    no_speech_model: 'OpenRouter does not offer Whisper large v3 turbo right now, and this mode needs it.',
    no_loop_model: 'OpenRouter does not offer Nemotron 3.5 Lightning right now, and this mode needs it.',
    key_refused: 'OpenRouter refused your API key. Check the key and its credit. FSB tries it again within a few hours.',
    unchecked: 'Waiting for OpenRouter to say whether it offers both models.'
  });

  /**
   * Greys the switch out, with a line that says why, or gives it back. It keeps
   * its own setting meanwhile: a key that comes back brings the mode back.
   * @param {Object} options - { toggle, line, voiceOn, models: FsbVoiceModels, stored, now, trial, write(line, english) };
   *   trial: true while the free trial can be used, which then stands in for a key
   */
  function renderContinuous({ toggle, line, voiceOn, models, stored, now, trial, write }) {
    if (!toggle || !line || !models) return;
    const keys = Object.fromEntries(models.SERVICES.map((service) => [service, stored[models.KEY_FIELDS[service]]]));
    const { ok, reason } = models.continuous({ voiceOn, keys, state: stored[models.STORAGE_KEY], now, trial: trial === true });
    toggle.disabled = !ok;
    toggle.closest('.modern-toggle').classList.toggle('is-disabled', !ok);
    line.hidden = ok;
    if (!ok) write(line, CONTINUOUS_LINES[reason]);
  }

  globalThis.FSBVoiceInputSettings = Object.freeze({
    VoiceInputSettingsController,
    NativeMicSettingsController,
    NATIVE_PORT,
    NATIVE_STATES,
    NATIVE_LINES,
    renderContinuous,
    CONTINUOUS_LINES,
    PERMISSION_PAGE,
    MICROPHONE_SETTINGS_URL
  });
})();
