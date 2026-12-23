#!/usr/bin/env python3
"""Pack a coach's clips into the one file the app plays from.

    python3 scripts/voice/pack.py list.json out/ src/assets/coach/bright

Writes bright.mp3 (every clip end to end) and bright.json (each clip's bytes,
in that order). A pace is recorded as one sentence and cut in the pause after
"Pace", so that word is in the file once (src/lib/coachLines.ts joins them).

A clip with no recording in out/ is kept from the pack already there, so a
changed cue needs only its own sentences recorded. Each clip is trimmed of the
silence around it, brought to the one level both coaches speak at, and given a
short breath after a full stop, so two clips in a row sound like two
sentences. Needs ffmpeg and numpy.
"""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from record import file_for

RATE = 24000
BITRATE = "32k"
# Quieter than this under the clip's peak is silence.
SILENCE_DB = -42
KEEP_BEFORE, KEEP_AFTER = 0.02, 0.05
BREATH = 0.16
# How loud speech stands, and how far one clip may be moved to get there.
LEVEL_DB, MOST_DB = -19.0, 6.0
PEAK = 0.89
PACE_PAUSE = 0.2
# The recording "Pace" itself is cut from.
PACE_FROM = "Pace 5:30."


def read(path: str) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def loud_frames(x: np.ndarray) -> np.ndarray:
    n = RATE // 100
    frames = x[: len(x) // n * n].reshape(-1, n)
    return np.sqrt((frames**2).mean(axis=1) + 1e-12)


def shaped(x: np.ndarray, sentence: bool) -> np.ndarray:
    level = loud_frames(x)
    heard = np.flatnonzero(level > level.max() * 10 ** (SILENCE_DB / 20))
    n = RATE // 100
    start = max(0, heard[0] * n - int(KEEP_BEFORE * RATE))
    end = min(len(x), (heard[-1] + 1) * n + int(KEEP_AFTER * RATE))
    x = x[start:end]
    talking = loud_frames(x)
    talking = talking[talking > talking.max() * 0.1]
    now_db = 20 * np.log10(np.sqrt((talking**2).mean()))
    gain = 10 ** (np.clip(LEVEL_DB - now_db, -MOST_DB, MOST_DB) / 20)
    x = x * min(gain, PEAK / max(1e-6, float(np.abs(x).max())))
    fade = np.linspace(0, 1, int(0.005 * RATE), dtype=np.float32)
    x[: len(fade)] *= fade
    x[-len(fade) :] *= fade[::-1]
    return np.concatenate([x, np.zeros(int(BREATH * RATE), np.float32)]) if sentence else x


def after_pace(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The word "Pace" with its pause, and the figures."""
    n = RATE // 100
    level = loud_frames(x)
    heard = level > level.max() * 10 ** (-32 / 20)
    first = int(np.flatnonzero(heard)[0])
    pauses, at = [], first
    while at < min(first + 110, len(heard)):
        end = at
        while end < len(heard) and not heard[end]:
            end += 1
        if end > at:
            pauses.append((end - at, at, end))
        at = max(end, at + 1)
    length, begins, ends = max(pauses)
    if length < 15:
        raise SystemExit("no pause after Pace")
    return x[: ends * n - int(0.03 * RATE)], x[ends * n - int(0.03 * RATE) :]


def packed(clip: str, x: np.ndarray) -> bytes:
    if clip == "Pace":
        said = np.concatenate([shaped(x, False), np.zeros(int(PACE_PAUSE * RATE), np.float32)])
    else:
        said = shaped(x, clip[-1] in ".!?")
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-i", "-",
         "-c:a", "libmp3lame", "-b:a", BITRATE, "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", "-"],
        input=said.astype(np.float32).tobytes(), check=True, capture_output=True,
    ).stdout


def already_packed(out: str) -> dict[str, bytes]:
    if not os.path.exists(out + ".json"):
        return {}
    data, at, held = open(out + ".mp3", "rb").read(), 0, {}
    for clip, length in json.load(open(out + ".json")).items():
        held[clip] = data[at : at + length]
        at += length
    return held


def main() -> None:
    listing, clips, out = sys.argv[1:]
    wanted = [x["clip"] for x in json.load(open(listing))]
    before = already_packed(out)

    def pieces(clip: str) -> list[tuple[str, bytes]]:
        path = os.path.join(clips, file_for(clip))
        if not os.path.exists(path):
            figures = clip.removeprefix("Pace ")
            names = ["Pace", figures] if clip == PACE_FROM else [figures]
            if missing := [n for n in names if n not in before]:
                raise SystemExit(f"not recorded: {missing}")
            return [(n, before[n]) for n in names]
        x = read(path)
        if not clip.startswith("Pace "):
            return [(clip, packed(clip, x))]
        word, figures = after_pace(x)
        cut = [(clip[5:], packed(clip[5:], figures))]
        return [("Pace", packed("Pace", word)), *cut] if clip == PACE_FROM else cut

    with ThreadPoolExecutor(os.cpu_count()) as pool:
        named = [piece for many in pool.map(pieces, wanted) for piece in many]
    names, data = [n for n, _ in named], [d for _, d in named]
    with open(out + ".mp3", "wb") as f:
        f.write(b"".join(data))
    with open(out + ".json", "w") as f:
        json.dump({c: len(d) for c, d in zip(names, data)}, f, separators=(",", ":"))
        f.write("\n")
    print(f"{out}: {len(names)} clips, {sum(map(len, data)) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
