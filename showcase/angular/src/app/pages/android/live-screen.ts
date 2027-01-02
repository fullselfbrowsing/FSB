/* What is live on the page's phones: the reader's own time, day, date, battery and
   connection, laid over the clips. Plain writes outside Angular; nothing here is read
   by anything else. */

interface Battery extends EventTarget {
  readonly level: number;
  readonly charging: boolean;
}

export interface LiveScreen {
  /** Fades the home screen's clock and calendar while the clip is in another app. */
  onFrame(seconds: number): void;
  /** Sets the second hand right. It rests while its section is out of view. */
  setSeconds(): void;
  destroy(): void;
}

/* When the home clip leaves the home screen, and when it is back, in milliseconds. */
const LEAVES_AT = 2860;
const RETURNS_AT = 8100;

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

export function createLiveScreen(root: HTMLElement, language: string): LiveScreen {
  const win = root.ownerDocument.defaultView!;
  const nav = win.navigator as Navigator & { getBattery?(): Promise<Battery> };
  const all = <T extends Element = HTMLElement>(selector: string): T[] => Array.from(root.querySelectorAll<T>(selector));
  const widgets = root.querySelector<HTMLElement>('.now');
  let timer = 0;
  let alive = true;
  let battery: Battery | null = null;

  function showTime(): void {
    win.clearTimeout(timer);
    if (!alive) return;
    const now = new Date();
    const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
      .formatToParts(now)
      .filter((part) => part.type !== 'dayPeriod')
      .map((part) => part.value)
      .join('')
      .trim();
    // The day is in the language of the phone in the clip, whatever the reader's own device is set to.
    const day = new Intl.DateTimeFormat(language, { weekday: 'long' }).format(now);
    const minutes = now.getHours() * 60 + now.getMinutes();
    all('[data-now="time"]').forEach((el) => { el.textContent = time; });
    all('[data-now="day"]').forEach((el) => { el.textContent = day; });
    all('[data-now="date"]').forEach((el) => { el.textContent = String(now.getDate()); });
    all<SVGElement>('.hour').forEach((el) => { el.style.transform = `rotate(${(minutes % 720) / 2}deg)`; });
    all<SVGElement>('.minute').forEach((el) => { el.style.transform = `rotate(${(minutes % 60) * 6}deg)`; });
    timer = win.setTimeout(showTime, 60050 - (now.getSeconds() * 1000 + now.getMilliseconds()));
  }

  function showConnection(): void {
    all<SVGElement>('.wifi').forEach((el) => el.classList.toggle('is-off', !nav.onLine));
  }

  function showBattery(): void {
    if (!battery) return;
    const { level, charging } = battery;
    all('.level').forEach((el) => { el.textContent = `${Math.round(level * 100)}%`; });
    all<SVGElement>('.charge').forEach((el) => el.setAttribute('width', (15.1 * Math.max(0.08, level)).toFixed(2)));
    all<SVGElement>('.cell').forEach((el) => el.classList.toggle('is-charging', charging));
  }

  function setSeconds(): void {
    all<SVGElement>('.second').forEach((el) => {
      for (const sweep of el.getAnimations?.() ?? []) sweep.currentTime = Date.now() % 60000;
    });
  }

  function onVisibility(): void {
    if (root.ownerDocument.hidden) return;
    showTime();
    setSeconds();
  }

  showTime();
  showConnection();
  setSeconds();
  root.ownerDocument.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('online', showConnection);
  win.addEventListener('offline', showConnection);
  nav.getBattery?.().then((found) => {
    if (!alive) return;
    battery = found;
    showBattery();
    found.addEventListener('levelchange', showBattery);
    found.addEventListener('chargingchange', showBattery);
  }, () => undefined);

  return {
    setSeconds,
    onFrame(seconds: number): void {
      if (!widgets) return;
      const ms = seconds * 1000;
      const back = clamp((ms - RETURNS_AT) / 560);
      const away = (1 - (1 - clamp((ms - LEAVES_AT) / 520)) ** 4) * (1 - (back < 0.5 ? 4 * back ** 3 : 1 - (2 - 2 * back) ** 3 / 2));
      widgets.style.opacity = clamp(1 - away / 0.4).toFixed(3);
      widgets.style.transform = away > 0.001 ? `scale(${(1 - 0.1 * away).toFixed(4)})` : '';
      widgets.style.filter = away > 0.001 ? `blur(${(8 * away).toFixed(2)}em)` : '';
    },
    destroy(): void {
      alive = false;
      win.clearTimeout(timer);
      root.ownerDocument.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('online', showConnection);
      win.removeEventListener('offline', showConnection);
      battery?.removeEventListener('levelchange', showBattery);
      battery?.removeEventListener('chargingchange', showBattery);
    },
  };
}
