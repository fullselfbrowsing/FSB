/**
 * The picture of a sound that the speaker model looks at (voice-speaker-worker.js):
 * how loud each of 72 bands of pitch is in each hundredth of a second, as a
 * logarithm, less the band's own mean.
 *
 * It is TFMelBanks of ReDimNet2's redimnet2/layers/features_tf.py (MIT, ID R&D:
 * lib/licenses/voice/redimnet.txt), the front end the model was trained with,
 * written again as in FSB's phone app (LogMel.kt). Its peculiarities are kept,
 * since the model knows no others: the sound is brought to one loudness first,
 * the last of the 256 bins stands for 8 kHz, and the window is symmetric.
 *
 * One global: FsbVoiceMel (also module.exports for tests).
 */
(function initVoiceMel(root) {
  'use strict';

  const RATE = 16000;
  const BANDS = 72;
  const WINDOW = 400;
  const STEP = 160;
  const PAD = STEP / 2;
  const FFT = 512;
  const BINS = FFT / 2;
  const LOW_HZ = 20;
  const HIGH_HZ = 7600;
  const EMPHASIS = 0.97;
  const LEAST = 1e-8;
  const MOST = 1e8;

  const windowed = Float64Array.from({ length: WINDOW }, (_, i) => 0.54 - 0.46 * Math.cos(2 * Math.PI * i / (WINDOW - 1)));
  const cosines = Float64Array.from({ length: BINS }, (_, i) => Math.cos(2 * Math.PI * i / FFT));
  const sines = Float64Array.from({ length: BINS }, (_, i) => -Math.sin(2 * Math.PI * i / FFT));
  const within = (value) => Math.min(MOST, Math.max(LEAST, value));

  // Each band: its share of each bin, from bin `first` on.
  const bands = (() => {
    const mel = (hz) => 2595 * Math.log10(1 + hz / 700);
    const low = mel(LOW_HZ);
    const step = (mel(HIGH_HZ) - low) / (BANDS + 1);
    return Array.from({ length: BANDS }, (_, band) => {
      const from = low + band * step;
      const shares = Array.from({ length: BINS }, (_unused, bin) => {
        // The first bin has no share in any band.
        if (bin === 0) return 0;
        const at = mel(bin * (RATE / 2) / (BINS - 1));
        return Math.max(0, Math.min((at - from) / step, (from + 2 * step - at) / step));
      });
      // The lowest bands are narrower than a bin, and some have a share in none.
      const first = Math.max(0, shares.findIndex((share) => share > 0));
      let end = BINS;
      while (end > first && shares[end - 1] <= 0) end--;
      return { first, shares: Float64Array.from(shares.slice(first, end)) };
    });
  })();

  /** How many hundredths a sound of so many samples has. */
  const steps = (samples) => Math.floor((samples + 2 * PAD - WINDOW) / STEP) + 1;

  /** The sound at one loudness, with its high tones raised. */
  function emphasized(sound) {
    const count = Math.max(1, sound.length);
    let sum = 0;
    for (let i = 0; i < sound.length; i++) sum += sound[i];
    const mean = sum / count;
    let squares = 0;
    for (let i = 0; i < sound.length; i++) squares += (sound[i] - mean) * (sound[i] - mean);
    const spread = Math.sqrt(squares / count) + LEAST;
    const even = new Float64Array(sound.length);
    for (let i = 0; i < sound.length; i++) even[i] = (sound[i] - mean) / spread;
    // Before the first sample stands the second one, as in a mirror.
    const raised = new Float64Array(sound.length);
    for (let i = 0; i < sound.length; i++) raised[i] = even[i] - EMPHASIS * (i > 0 ? even[i - 1] : even.length > 1 ? even[1] : 0);
    return raised;
  }

  /** The Fourier transform, in place, by halves. */
  function transform(real, imaginary) {
    for (let i = 1, j = 0; i < FFT; i++) {
      let bit = FFT >> 1;
      while (j & bit) {
        j ^= bit;
        bit >>= 1;
      }
      j |= bit;
      if (i < j) {
        const r = real[i];
        const m = imaginary[i];
        real[i] = real[j];
        imaginary[i] = imaginary[j];
        real[j] = r;
        imaginary[j] = m;
      }
    }
    for (let size = 2; size <= FFT; size *= 2) {
      const half = size / 2;
      const stride = FFT / size;
      for (let start = 0; start < FFT; start += size) {
        for (let k = 0; k < half; k++) {
          const c = cosines[k * stride];
          const s = sines[k * stride];
          const a = start + k;
          const b = a + half;
          const r = real[b] * c - imaginary[b] * s;
          const i = real[b] * s + imaginary[b] * c;
          real[b] = real[a] - r;
          imaginary[b] = imaginary[a] - i;
          real[a] += r;
          imaginary[a] += i;
        }
      }
    }
  }

  /** The picture of a sound (-1..1 at 16 kHz), band by band, each from its beginning to its end. */
  function of(sound) {
    const raised = emphasized(sound);
    const count = steps(sound.length);
    const picture = new Float32Array(BANDS * count);
    const real = new Float64Array(FFT);
    const imaginary = new Float64Array(FFT);
    const power = new Float64Array(BINS);
    for (let step = 0; step < count; step++) {
      real.fill(0);
      imaginary.fill(0);
      for (let i = 0; i < WINDOW; i++) {
        const at = step * STEP + i - PAD;
        if (at >= 0 && at < raised.length) real[i] = raised[at] * windowed[i];
      }
      transform(real, imaginary);
      for (let bin = 0; bin < BINS; bin++) power[bin] = within(real[bin] * real[bin] + imaginary[bin] * imaginary[bin]);
      for (let band = 0; band < BANDS; band++) {
        const { first, shares } = bands[band];
        let sum = 0;
        for (let i = 0; i < shares.length; i++) sum += shares[i] * power[first + i];
        picture[band * count + step] = Math.log(within(sum) + LEAST);
      }
    }
    for (let band = 0; band < BANDS; band++) {
      let sum = 0;
      for (let step = 0; step < count; step++) sum += picture[band * count + step];
      const mean = sum / count;
      for (let step = 0; step < count; step++) picture[band * count + step] -= mean;
    }
    return picture;
  }

  const api = Object.freeze({ BANDS, steps, of });
  root.FsbVoiceMel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
