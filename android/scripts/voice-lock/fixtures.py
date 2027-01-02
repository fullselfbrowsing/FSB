# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = ["numpy", "scipy", "torch"]
# ///
"""
Makes the sounds and pictures `LogMelTest` compares the app's sound front end with. The sounds are computed, not recorded.

    uv run android/scripts/voice-lock/fixtures.py /path/to/redimnet2 android/app/src/test/resources/voicelock

Each sound is 1.5 s at 16 kHz as 16-bit numbers (`*.s16`), and its picture what ReDimNet2's `TFMelBanks` makes of it, as
32-bit floats, 72 bands of 149 steps (`*.f32`). Both are little-endian.
"""
import importlib.util
import pathlib
import sys

import numpy as np
import torch
from scipy.signal import lfilter

RATE = 16_000
SAMPLES = 24_000


def hum():
    """A throat's pulses through three resonances, rising in pitch, with three pauses: something like a voice."""
    at = np.arange(SAMPLES) / RATE
    phase = np.cumsum(110 + 50 * at) / RATE
    sound = (np.diff(np.floor(phase), prepend=0) > 0).astype(float)
    for hertz, width in ((600, 80), (1_300, 110), (2_600, 160)):
        turn = np.exp(-np.pi * width / RATE)
        sound = lfilter([1 - turn], [1, -2 * turn * np.cos(2 * np.pi * hertz / RATE), turn * turn], sound)
    sound *= (np.sin(2 * np.pi * 2 * at) > -0.7) * 0.5 / np.abs(sound).max()
    return sound + np.random.default_rng(7).normal(0, 0.0005, SAMPLES)


def hiss():
    """A tone that climbs to the top of the band under a quiet noise that is off centre."""
    at = np.arange(SAMPLES) / RATE
    return 0.02 + 0.004 * np.sin(2 * np.pi * (100 * at + 2_500 * at * at)) + np.random.default_rng(8).normal(0, 0.002, SAMPLES)


def main(source, target):
    spec = importlib.util.spec_from_file_location("features_tf", pathlib.Path(source, "redimnet2/layers/features_tf.py"))
    features = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(features)
    # As the checkpoint b0-vox2-lm asks for it.
    front = features.TFMelBanks(n_mels=72, hop_length=160, do_spec_aug=False, do_preemph=True, norm_signal=True).eval()
    pathlib.Path(target).mkdir(parents=True, exist_ok=True)
    for name, make in (("hum", hum), ("hiss", hiss)):
        whole = np.clip(np.round(make() * 32_768), -32_768, 32_767).astype("<i2")
        with torch.inference_mode():
            picture = front(torch.from_numpy(whole.astype(np.float32) / 32_768)[None])[0].numpy()
        whole.tofile(pathlib.Path(target, f"{name}.s16"))
        picture.astype("<f4").tofile(pathlib.Path(target, f"{name}.f32"))
        print(name, picture.shape, float(picture.min()), float(picture.max()))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
