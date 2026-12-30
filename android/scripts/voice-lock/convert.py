# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = ["litert-torch", "numpy", "scipy", "torch", "torchaudio"]
# ///
"""
Makes the voice lock's model file, `redimnet2-b0-1500ms.tflite`, from ReDimNet2's own code and weights.

    git clone https://github.com/PalabraAI/redimnet2 /path/to/redimnet2
    git -C /path/to/redimnet2 checkout c5bbe0b76e37df698c403f8844e41304ceab6307
    curl -L -o b0-vox2-lm.pt https://github.com/PalabraAI/redimnet2/releases/download/v1.0.0/b0-vox2-lm.pt
    uv run android/scripts/voice-lock/convert.py /path/to/redimnet2 b0-vox2-lm.pt android/app/src/main/assets/redimnet2-b0-1500ms.tflite

The file holds the network without its sound front end, which the app has in `LogMel.kt`: a picture of 1.5 s of sound goes
in, 72 bands by 149 steps, and 192 numbers come out. The repository is MIT. Whether that covers the weights is an open
question (https://github.com/PalabraAI/redimnet2/issues/6), so the file is not in git (`android/.gitignore`).
"""
import hashlib
import sys

import numpy as np
import torch

WEIGHTS_SHA256 = "4b5a8c00f813ab0d92fc81ea7c504475d8201bed608fb2c6aaba65be723e9c61"
SAMPLES = 24_000


class Body(torch.nn.Module):
    """From the picture, with each band's mean already taken off, to the signature."""

    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, picture):
        out = self.net.backbone(picture.unsqueeze(1))
        if out.ndim == 4:
            out = out.reshape(out.shape[0], out.shape[1] * out.shape[2], out.shape[3])
        return self.net.linear(self.net.bn(self.net.pool(out)))


def load(source, weights):
    with open(weights, "rb") as file:
        found = hashlib.sha256(file.read()).hexdigest()
    if found != WEIGHTS_SHA256:
        sys.exit(f"{weights} is not b0-vox2-lm.pt of v1.0.0: its SHA-256 is {found}")
    sys.path.insert(0, source)
    from redimnet2.redimnet2 import ReDimNet2Wrap

    saved = torch.load(weights, map_location="cpu", weights_only=True)
    net = ReDimNet2Wrap(**saved["model_config"])
    net.load_state_dict(saved["state_dict"], strict=True)
    return net.eval()


def main(source, weights, target):
    import litert_torch
    from ai_edge_litert.interpreter import Interpreter

    net = load(source, weights)
    for part in net.modules():  # the converter knows no "same" padding, so it is written as the numbers it stands for
        if isinstance(part, (torch.nn.Conv1d, torch.nn.Conv2d)) and part.padding == "same":
            assert all(size % 2 for size in part.kernel_size) and all(step == 1 for step in part.stride)
            part.padding = tuple(gap * (size - 1) // 2 for size, gap in zip(part.kernel_size, part.dilation))
    noise = np.random.default_rng(1)
    sounds = [torch.from_numpy(noise.normal(0, 0.1, SAMPLES).astype(np.float32))[None] for _ in range(8)]
    with torch.inference_mode():
        pictures = [net.spec(sound) for sound in sounds]
        wanted = [net(sound).numpy()[0] for sound in sounds]
    litert_torch.convert(Body(net).eval(), (pictures[0].clone(),)).export(target)

    run = Interpreter(model_path=target, num_threads=1)
    run.allocate_tensors()
    into, out = run.get_input_details()[0], run.get_output_details()[0]
    lowest = 1.0
    for picture, want in zip(pictures, wanted):
        run.set_tensor(into["index"], picture.numpy())
        run.invoke()
        got = run.get_tensor(out["index"])[0]
        lowest = min(lowest, float(got @ want / np.linalg.norm(got) / np.linalg.norm(want)))
    print(f"{target}: {tuple(into['shape'])} to {tuple(out['shape'])}, lowest cosine to PyTorch {lowest:.7f}")
    if lowest < 0.9999:
        sys.exit("The converted model does not give the signatures of the original.")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
