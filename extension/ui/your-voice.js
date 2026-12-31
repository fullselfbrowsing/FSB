// Whom voice input listens to, and the page Your voice, where the user has
// their voice learnt and deletes it.
//
// Neither is a setting that Save writes (utils/voice-print-store.js says why):
// a choice is kept the moment it is made. The microphone is not heard here but
// in the offscreen document. The worker tells over a port how much of the voice
// is learnt, and no sound reaches this page.

(() => {
  'use strict';

  const PORT = 'fsb-voice-setup';
  const SECTION = 'your-voice';
  // A page that has been out of sight for so long is not read from any more.
  const HIDDEN_MS = 15000;
  // A recording reports every five seconds or sooner (offscreen/voice-host.js), and
  // the worker gives the microphone ten to open. After this long nobody is there.
  const SILENT_MS = 15000;

  // What this file writes, by its key in the catalogs.
  const LINES = Object.freeze({
    panel_listen_starter_note: "FSB learns the voice that starts, on this computer and only until voice ends. Once it knows that voice, it ignores others where it can tell them apart. With browser speech recognition it can't tell voices apart. Anyone can still stop a task with a short word.",
    panel_listen_me_note: "FSB listens only to the voice you saved. It ignores everyone else, and now and then you: just say it again. It's a filter, not a lock: now and then somebody else gets through, a recording of your voice can pass, and anyone who uses this computer can turn it off here. Anyone can still stop a task with a short word.",
    panel_listen_me_no_model: "This version of FSB can't tell voices apart, so it hears nobody. Choose Everyone to use voice.",
    lang_voice_no_voice: "FSB can't check your voice, so it hears nobody. Record your voice.",
    lang_voice_no_engine_me: "With Only me, FSB needs your own key or Complimentary Credits to hear you. Browser speech recognition can't tell voices apart.",
    panel_voice_saved: 'Saved',
    panel_voice_not_saved: 'Not saved',
    panel_voice_record: 'Record my voice',
    panel_voice_record_again: 'Record again',
    panel_voice_starting: 'Turning on the microphone…',
    panel_voice_read: 'Read this aloud',
    panel_voice_learned: '$SHARE$ done',
    panel_voice_done: 'FSB knows your voice now and listens only to you.',
    panel_voice_deleted: 'Your voice is deleted. FSB listens to everyone now.',
    panel_voice_unreadable: "FSB can't read your saved voice. Record it again.",
    panel_voice_held: "Enterprise mode is on, so FSB can't record your voice.",
    panel_voice_needs_mic: 'FSB needs your microphone for this. Allow it in the tab FSB opened, then record your voice.',
    panel_voice_mic_lost: 'The microphone was disconnected. Connect it and try again.',
    panel_voice_failed: "That didn't work. Try again, alone and in a quieter room.",
    panel_voice_broken: "FSB couldn't start telling voices apart. Try again, or restart your browser.",
    panel_voice_not_kept: "This browser couldn't save your voice. Try again.",
    entry_mic_none: 'No microphone was found. Connect or enable an input device, then try again.',
    entry_mic_busy: 'The microphone is busy or unavailable. Close other recording apps, then try again.'
  });

  // Why a recording came to nothing, in the worker's words.
  const WHY = Object.freeze({
    denied: 'panel_voice_needs_mic',
    no_mic: 'entry_mic_none',
    busy: 'entry_mic_busy',
    mic_lost: 'panel_voice_mic_lost',
    mixed: 'panel_voice_failed',
    broken: 'panel_voice_broken',
    not_kept: 'panel_voice_not_kept',
    off: 'panel_voice_held'
  });

  const ELEMENTS = Object.freeze({
    who: 'voiceWho', choosing: 'voiceListenChoice', select: 'voiceListenTo', note: 'voiceListenToNote', open: 'yourVoiceOpen', openState: 'yourVoiceOpenState',
    back: 'yourVoiceBack', title: 'yourVoiceTitle', told: 'yourVoiceTold', idle: 'yourVoiceIdle', state: 'yourVoiceState', standing: 'yourVoiceStanding', how: 'yourVoiceHow',
    record: 'yourVoiceRecord', everyone: 'yourVoiceEveryone', remove: 'yourVoiceDelete',
    reading: 'yourVoiceReading', readTitle: 'yourVoiceReadTitle', sentences: 'yourVoiceSentences', meter: 'yourVoiceMeter', level: 'yourVoiceLevel', share: 'yourVoiceShare', cancel: 'yourVoiceCancel'
  });

  class YourVoiceController {
    /**
     * @param {Object} options
     *   prints              FsbVoicePrints
     *   tells()             resolves with whether this build can tell voices apart
     *   hears()             resolves with whether "Only me" has an engine to hear the user with
     *   hearsBy             the stored keys that decide it
     *   held()              whether Enterprise mode keeps voice input off
     *   connect()           a port named PORT to the worker
     *   show(section)       the panel's switchSection
     *   askForMicrophone()  opens the page that asks for it
     *   write(node, key, english, subs)  the line in the user's language
     *   stored(keys)        what is stored under them
     *   onStored(listener)  as chrome.storage.onChanged
     *   document, setTimeout, clearTimeout
     */
    constructor(options) {
      Object.assign(this, { tells: () => options.prints.tells(), hears: async () => true, hearsBy: [], held: () => false, askForMicrophone() {} }, options);
      this.setTimeout = options.setTimeout || ((work, ms) => globalThis.setTimeout(work, ms));
      this.clearTimeout = options.clearTimeout || ((timer) => globalThis.clearTimeout(timer));
      this.section = this.document.getElementById(SECTION);
      this.card = this.document.getElementById('voiceInputSettings');
      this.el = Object.fromEntries(Object.entries(ELEMENTS).map(([name, id]) => [name, this.document.getElementById(id)]));

      this.known = false;       // whether what is stored was read
      this.able = false;        // this build can tell voices apart
      this.choice = 'everyone';
      this.voice = 'none';      // FsbVoicePrints.state()
      this.unheard = false;     // "Only me" has no engine to hear the user with
      this.here = false;        // Your voice is the section on show
      this.lesson = null;       // the recording that is on: { port, on, share }
      this.told = '';           // what became of the last try, by its key
      this.toldGood = false;
      this.turn = 0;
      this.leaving = null;
      this.silent = null;
    }

    init() {
      const { el, prints } = this;
      el.select.addEventListener('change', () => { void this.choose(el.select.value); });
      el.open.addEventListener('click', () => this.open());
      el.back.addEventListener('click', () => this.back());
      el.record.addEventListener('click', () => this.record());
      el.cancel.addEventListener('click', () => this.cancel());
      el.everyone.addEventListener('click', () => { void this.letEveryone(); });
      el.remove.addEventListener('click', () => { void this.remove(); });
      const shows = [prints.KEYS.listenTo, prints.KEYS.print, ...this.hearsBy];
      this.onStored((changes, area) => {
        if (area === 'local' && shows.some((key) => changes[key])) void this.refresh();
      });
      this.document.addEventListener('visibilitychange', () => {
        this.clearTimeout(this.leaving);
        if (this.document.hidden && this.lesson) this.leaving = this.setTimeout(() => this.cancel(), HIDDEN_MS);
      });
      return this.refresh();
    }

    async refresh() {
      const turn = ++this.turn;
      const { KEYS } = this.prints;
      let read;
      try {
        read = await Promise.all([this.stored([KEYS.listenTo]), this.prints.state(), this.tells(), this.hears()]);
      } catch (_error) {
        return;                 // what was shown stays
      }
      if (turn !== this.turn) return;
      const [stored, voice, able, hears] = read;
      Object.assign(this, { known: true, choice: this.prints.listenTo(stored), unheard: !hears, voice, able });
      this.render();
    }

    // ---- choosing -------------------------------------------------------------------------

    async choose(to) {
      // Nobody would be heard without a saved voice, so that comes first and the choice stays as it was.
      if (to === 'me' && this.choice !== 'me' && this.voice !== 'ready') {
        this.open();   // which shows the old choice again
        return;
      }
      try { await this.prints.choose(to); } catch (_error) { /* the list goes back to what is stored */ }
      await this.refresh();
    }

    /** Leaves "Only me" where there is no voice to listen to, and goes back to the card that says so. */
    async letEveryone() {
      await this.choose('everyone');
      this.back();
    }

    // ---- the page ---------------------------------------------------------------------------

    open() {
      this.show(SECTION);
    }

    back() {
      this.show('advanced');
      this.el.open.focus();
    }

    /** The panel shows another section, or this one. */
    entered(section) {
      const here = section === SECTION;
      if (here === this.here) return;
      this.here = here;
      this._end();
      // However one came here: a link in the bar opens the page too.
      if (here) this.el.title.focus();
      if (this.known) this.render();
    }

    // ---- recording ---------------------------------------------------------------------------

    record() {
      if (this.lesson || !this.able || this.held()) return;
      this._end();
      const lesson = this.lesson = { port: null, on: false, share: 0 };
      try {
        const port = lesson.port = this.connect();
        port.onMessage.addListener((message) => { if (this.lesson === lesson) this._hear(message); });
        // The worker closes a port it does not serve.
        port.onDisconnect.addListener(() => { if (this.lesson === lesson) this._finish('panel_voice_broken'); });
        port.postMessage({ type: 'start' });
        this._listenOut();
      } catch (_error) {
        this._finish('panel_voice_broken');
        return;
      }
      this.render();
      this._focus(this.el.readTitle);
    }

    /** Enterprise mode was switched on or off. */
    locked() {
      if (this.lesson && this.held()) this.cancel();
      else this.render();
    }

    cancel() {
      if (!this.lesson) return;
      this._end();
      this.render();
      this._toRecord();
    }

    async remove() {
      const alone = this.choice === 'me';
      try { await this.prints.remove(); } catch (_error) { return this.refresh(); }
      this.voice = 'none';
      if (alone) this.choice = 'everyone';
      this._tell(alone ? 'panel_voice_deleted' : '', true);
      this.render();
      this._toRecord();
      return this.refresh();
    }

    _hear(message) {
      const { lesson } = this;
      if (message?.type === 'reading') {
        this._listenOut();
        lesson.share = Math.min(1, Math.max(0, message.ms / message.of || 0));
        if (lesson.on) { this._showShare(); return; }
        lesson.on = true;
        this.render();
      } else if (message?.type === 'saved') {
        this.voice = 'ready';
        this.choice = 'me';
        this._finish('panel_voice_done', true);
      } else if (message?.type === 'failed') {
        this._finish(Object.prototype.hasOwnProperty.call(WHY, message.why) ? WHY[message.why] : 'panel_voice_broken');
        if (message.why === 'denied') void this.askForMicrophone();
      }
    }

    /**
     * A recording nothing is heard of any more is over. The port does not tell
     * when the worker was ended: the offscreen document holds it open too.
     */
    _listenOut() {
      this.clearTimeout(this.silent);
      this.silent = this.setTimeout(() => this._finish('panel_voice_broken'), SILENT_MS);
    }

    /** A recording is over by itself, and `line` says how it went. */
    _finish(line, good = false) {
      this._end();
      this._tell(line, good);
      this.render();
      this._toRecord();
      void this.refresh();
    }

    /** Lets go of the recording, if one is on, and of what was said about the last one. */
    _end() {
      const { lesson } = this;
      this.lesson = null;
      this.clearTimeout(this.leaving);
      this.clearTimeout(this.silent);
      this._tell('');
      lesson?.port?.disconnect();   // which also cancels it
    }

    // ---- what is shown ----------------------------------------------------------------------

    _tell(line, good = false) {
      this.told = line;
      this.toldGood = good;
    }

    _write(node, key, subs) {
      if (key) this.write(node, key, LINES[key], subs);
      else node.textContent = '';
    }

    _focus(node) {
      if (this.here && !this.document.hidden) node.focus();
    }

    /** To the button a recording starts with, or to the title where there is none. */
    _toRecord() {
      this._focus(this.el.record.hidden ? this.el.title : this.el.record);
    }

    get kept() { return this.voice !== 'none'; }

    /** What to say under the choice, and whether something is wrong with it. */
    _choiceNote() {
      if (this.choice === 'starter') return ['panel_listen_starter_note', false];
      if (this.choice !== 'me') return ['', false];
      if (!this.able) return ['panel_listen_me_no_model', true];
      if (this.voice !== 'ready') return ['lang_voice_no_voice', true];
      return this.unheard ? ['lang_voice_no_engine_me', true] : ['panel_listen_me_note', false];
    }

    /** What is wrong as it stands, whatever became of the last try. */
    _standing() {
      if (!this.able) return this.choice === 'me' ? 'panel_listen_me_no_model' : '';
      if (this.held()) return 'panel_voice_held';
      if (this.voice === 'unreadable') return 'panel_voice_unreadable';
      return this.voice === 'none' && this.choice === 'me' ? 'lang_voice_no_voice' : '';
    }

    render() {
      if (!this.known) return;
      this._renderChoice();
      this._renderPage();
    }

    _showChoice() {
      const { select } = this.el;
      if (!this.able && select.querySelector('option[value="starter"]')) {
        select.querySelector('option[value="starter"]').remove();
        select._fsbRebuildMenu?.();
      }
      select.value = this.choice;
      select._fsbSyncLabel?.();
    }

    _renderChoice() {
      const { el } = this;
      const chooses = this.able || this.choice === 'me';
      el.who.hidden = !chooses && !this.kept;
      el.choosing.hidden = !chooses;
      this._showChoice();
      const [note, wrong] = chooses ? this._choiceNote() : ['', false];
      this._write(el.note, note);
      el.note.hidden = !note;
      el.note.classList.toggle('is-wrong', wrong);
      el.open.hidden = !this.able && !this.kept;
      this._write(el.openState, this.kept ? 'panel_voice_saved' : 'panel_voice_not_saved');
      this._place();
    }

    /**
     * The card of voice input is greyed out as a whole while Enterprise mode is
     * on. Whoever chose or saved something before can still undo it: then these
     * rows stand below the card, and go back when it is in use again.
     */
    _place() {
      const lock = this.card.closest('fieldset');
      if (lock && !this.outside && (this.kept || this.choice !== 'everyone')) {
        this.outside = this.document.createElement('div');
        this.outside.className = 'settings-card voice-who-outside';
        const content = this.document.createElement('div');
        content.className = 'settings-card-content';
        content.append(this.el.who);
        this.outside.append(content);
        lock.after(this.outside);
      } else if (!lock && this.outside) {
        this.card.querySelector('.voice-permission-panel').before(this.el.who);
        this.outside.remove();
        this.outside = null;
      }
    }

    _renderPage() {
      const { el, lesson } = this;
      const records = this.able && !this.held();
      if (this.here && !this.able && !this.kept && this.choice !== 'me' && !this.told) {
        this.show('advanced');  // a link to a page this build has no use for
        return;
      }
      this._write(el.told, this.told);
      el.told.dataset.state = this.toldGood ? 'good' : 'bad';
      el.idle.hidden = !!lesson;
      el.reading.hidden = !lesson;
      if (lesson) {
        this._write(el.readTitle, lesson.on ? 'panel_voice_read' : 'panel_voice_starting');
        el.sentences.classList.toggle('is-waiting', !lesson.on);
        this._showShare();
        return;
      }
      this._write(el.state, this.kept ? 'panel_voice_saved' : 'panel_voice_not_saved');
      el.state.dataset.state = this.voice;
      const standing = this._standing();
      this._write(el.standing, standing === this.told ? '' : standing);
      el.how.hidden = el.record.hidden = !records;
      this._write(el.record, this.kept ? 'panel_voice_record_again' : 'panel_voice_record');
      el.everyone.hidden = this.choice !== 'me' || (this.able && this.voice === 'ready');
      el.remove.hidden = !this.kept;
    }

    _showShare() {
      const { el, lesson } = this;
      if (!lesson) return;
      const percent = Math.floor(lesson.share * 100);
      el.level.style.width = percent + '%';
      // In quarters: a screen reader that says each step would talk into the recording.
      el.meter.setAttribute('aria-valuenow', String(Math.floor(percent / 25) * 25));
      let share = percent + '%';
      try { share = new Intl.NumberFormat(this.document.documentElement.lang || 'en', { style: 'percent' }).format(percent / 100); } catch (_error) { /* a language Intl does not know */ }
      this._write(el.share, 'panel_voice_learned', { share });
    }
  }

  globalThis.FSBYourVoice = Object.freeze({ YourVoiceController, PORT, SECTION, HIDDEN_MS, SILENT_MS, LINES, WHY });
})();
