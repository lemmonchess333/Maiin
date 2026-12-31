#!/usr/bin/env python3
"""Make an old, small moving rep sharp enough for a phone.

    python3 scripts/art/form-sharpen.py --id bench-press \
      --models <folder> --out bench-press.mkv
    npx tsx scripts/art/form-clip.ts --id bench-press --every 1 --fps 10 \
      --scale 1 --part bench-press.mkv
    npx tsx scripts/art/form-motion.ts --review fit.png

The first lifts to move (docs/exercise-art/motion/README.md) are flipbooks
480 pixels on their longer side, and the clips they were cut from were not
kept. A 3x phone draws them about twice that size, so they look soft. This
draws every frame again at twice the size with Real-ESRGAN's model for drawn
video, which keeps lines and flat colour and invents no detail. Nothing moves
or changes shape.

--from takes a video in place of the flipbook, for a lift that has one, or a
folder of pictures, for a rep whose frames were corrected first. Pack those at
the clip's own --fps, and at the --scale that makes one of its pixels one of
the phone's.

The model is `realesr-animevideov3-x2` (.param and .bin, BSD-3-Clause), from
the PyPI wheel realesrgan-ncnn-py 2.0.0, folder realesrgan_ncnn_py/models.
Needs `pip install ncnn numpy opencv-python-headless pillow` and ffmpeg; about
0.8 seconds a frame on four cores, with no graphics card.

The round's first picture is written again at the end, because form-clip.ts
leaves out a part's last frame.
"""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import cv2
import ncnn
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
MODEL = "realesr-animevideov3-x2"
SCALE = 2
# The model needs to see past the picture's edge.
PAD = 10
# `--stage` in index.css, as FORM_CLIP_STAGE in src/lib/formMotion.ts.
STAGE = (17, 17, 19)


def own_frames(lift: str):
    meta = json.loads(
        (ROOT / f"docs/exercise-art/motion/{lift}/frames.json").read_text()
    )
    w, h, cols = meta["frameWidth"], meta["frameHeight"], meta["cols"]
    sheet = Image.open(ROOT / "public" / meta["src"]).convert("RGBA")
    for i in range(meta["frames"]):
        x, y = i % cols * w, i // cols * h
        picture = Image.new("RGBA", (w, h), (*STAGE, 255))
        picture.alpha_composite(sheet.crop((x, y, x + w, y + h)))
        yield np.array(picture.convert("RGB"))


def folder_frames(folder: Path):
    for path in sorted(folder.glob("*.png")):
        yield np.array(Image.open(path).convert("RGB"))


def video_frames(clip: Path):
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(
            ["ffmpeg", "-v", "error", "-i", clip, "-vsync", "0", f"{folder}/%04d.png"],
            check=True,
        )
        yield from folder_frames(Path(folder))


def frames_of(lift: str, source: Path | None):
    if source is None:
        return own_frames(lift)
    return folder_frames(source) if source.is_dir() else video_frames(source)


class Sharpener:
    def __init__(self, models: Path):
        self.net = ncnn.Net()
        self.net.opt.use_vulkan_compute = False
        param, weights = (str(models / f"{MODEL}{end}") for end in (".param", ".bin"))
        if self.net.load_param(param) or self.net.load_model(weights):
            raise SystemExit(f"no {MODEL} in {models}")

    def __call__(self, picture: np.ndarray) -> np.ndarray:
        padded = cv2.copyMakeBorder(
            picture, PAD, PAD, PAD, PAD, cv2.BORDER_REFLECT_101
        )
        planes = (padded.astype(np.float32) / 255).transpose(2, 0, 1).copy()
        run = self.net.create_extractor()
        run.input("data", ncnn.Mat(planes))
        failed, out = run.extract("output")
        if failed:
            raise SystemExit("the model did not run")
        edge = PAD * SCALE
        planes = np.array(out)[:, edge:-edge, edge:-edge]
        return (np.clip(planes, 0, 1) * 255 + 0.5).astype(np.uint8).transpose(1, 2, 0)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--id", required=True)
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--from", dest="source", type=Path)
    args = parser.parse_args()
    frames = list(frames_of(args.id, args.source))
    if not frames:
        raise SystemExit("no frames")
    sharpen = Sharpener(args.models)
    height, width = (side * SCALE for side in frames[0].shape[:2])
    # Lossless: form-clip.ts does the packing.
    video = subprocess.Popen(
        [
            *("ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24"),
            *("-s", f"{width}x{height}", "-r", "20", "-i", "-"),
            *("-c:v", "libx264rgb", "-crf", "0", "-preset", "ultrafast"),
            str(args.out),
        ],
        stdin=subprocess.PIPE,
    )
    for picture in [*frames, frames[0]]:
        video.stdin.write(sharpen(picture).tobytes())
    video.stdin.close()
    if video.wait():
        raise SystemExit("ffmpeg failed")
    print(f"{args.id}: {len(frames)} frames, {width}x{height}")


if __name__ == "__main__":
    main()
