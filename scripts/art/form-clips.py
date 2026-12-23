#!/usr/bin/env python3
"""Make the form guides' clips, a few at a time and never past a budget.

Reads docs/exercise-art/motion/form-clips.json and calls gemini-video.py
once for each clip: a lift's way out, its way back, and every hop between
for a move with more than two positions. Each call costs money, so:

  - it stops before the call that would pass --max-dollars, counted over
    everything ever made into --out, not over one run;
  - it stops at --per-day calls (the account allows 40 a day, counted from
    midnight in California), at most two at once;
  - it stops at the first 402 (the prepaid credit ran out) or 429 (too many
    calls), and after three other failures in a row;
  - run again, it carries on: a clip already there is never paid for twice.

A lift is only begun when all of its clips fit what is left. One marked
"blocked" in the list waits for its drawing to be fixed and is never made,
even by name. --dry-run
prints what would be made and what it would cost, and calls nothing.

  python3 scripts/art/form-clips.py --out clips --max-dollars 5 --tier 1 --limit 5
  python3 scripts/art/form-clips.py --out clips --max-dollars 5 --ids db-curl,lunges
  python3 scripts/art/form-clips.py --out clips --max-dollars 5 --redo lunges:up

The key comes from GEMINI_API_KEY in the environment, as gemini-video.py
reads it. Where a proxy adds the real one, any placeholder will do.

Look at every clip before using it. The ends are compared with the
drawings and a clip that zooms, dips or runs past its end is marked LOOK,
but nothing here can see a third arm."""
import argparse, json, os, re, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
SECONDS = 3  # the shortest clip the model makes between two drawings
DOLLARS_PER_SECOND = 0.07  # Omni Flash at 720p
AT_ONCE = 2
FAILURES_IN_A_ROW = 3


def hops(clip):
    """Every clip a lift needs: (name, from, to, prompt)."""
    path = [clip["first"], *clip.get("via", []), clip["last"]]
    down = clip["down"] if isinstance(clip["down"], list) else [clip["down"]]
    names = ["down"] if len(down) == 1 else [f"down{n + 1}" for n in range(len(down))]
    out = list(zip(names, path, path[1:], down))
    if clip.get("up"):
        out.append(("up", path[-1], path[0], clip["up"]))
    return out


def today():
    return datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()


class Ledger:
    """What was asked for, written before the call, so nothing that may
    have been charged is ever forgotten."""

    def __init__(self, path):
        self.path, self.lock, self.rows = path, threading.Lock(), []
        if path.exists():
            self.rows = [json.loads(line) for line in path.read_text().splitlines() if line]

    def add(self, **row):
        with self.lock:
            self.rows.append(row)
            with self.path.open("a") as f:
                f.write(json.dumps(row) + "\n")

    def dollars(self):
        """Every call counts, unless the server turned it down."""
        free = sum(r["dollars"] for r in self.rows if r["event"] == "refused")
        return sum(r["dollars"] for r in self.rows if r["event"] == "asked") - free

    def calls_today(self):
        return sum(r["event"] == "asked" and r["day"] == today() for r in self.rows)


def ends(path, first, last, aspect):
    """How well a clip starts and ends on its drawings, and whether it goes
    past the end and comes back, by the overlap of the lit shapes."""
    try:
        import numpy as np
        from PIL import Image
    except ImportError:
        return "not compared (needs numpy and Pillow)"
    w, h = (180, 320) if aspect == "9:16" else (320, 180)

    def drawing(name):
        im = Image.open(ROOT / "public" / name).convert("L")
        scale = min(w / im.width, h / im.height)
        im = im.resize((round(im.width * scale), round(im.height * scale)))
        canvas = Image.new("L", (w, h))
        canvas.paste(im, ((w - im.width) // 2, (h - im.height) // 2))
        return np.array(canvas) > 70

    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", str(path), "-vf", f"scale={w}:{h},format=gray", "-f", "rawvideo", "-"],
        capture_output=True,
    ).stdout
    frames = np.frombuffer(raw[: len(raw) // (w * h) * (w * h)], np.uint8).reshape(-1, h, w) > 70
    if not len(frames):
        return "LOOK: no frames to read"

    def overlap(a, b):
        return float((a & b).sum() / max(1, (a | b).sum()))

    to_end = [overlap(f, drawing_last) for drawing_last in [drawing(last)] for f in frames]
    best = max(to_end)
    hit = next(i for i, value in enumerate(to_end) if value >= best - 0.03)
    dip, start, end = min(to_end[hit:]), overlap(frames[0], drawing(first)), to_end[-1]
    fine = start > 0.85 and end > 0.85 and dip > best - 0.12
    return f"{'ok' if fine else 'LOOK'}: start {start:.2f}, end {end:.2f}, there at frame {hit} of {len(frames)}, lowest after {dip:.2f}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True, type=Path, help="where the clips and the ledger go; not in the repo")
    ap.add_argument("--max-dollars", required=True, type=float, help="never more than this in --out, over every run")
    ap.add_argument("--per-day", type=int, default=40, help="most calls in a day (default 40)")
    ap.add_argument("--ids", help="only these exercises, comma separated")
    ap.add_argument("--tier", type=int, choices=[1, 2, 3], help="only this tier")
    ap.add_argument("--limit", type=int, help="at most this many exercises")
    ap.add_argument("--redo", action="append", default=[], metavar="ID:CLIP", help="make one clip again, such as lunges:up; the old one is kept")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--list", type=Path, default=ROOT / "docs/exercise-art/motion/form-clips.json", help=argparse.SUPPRESS)  # for the test
    a = ap.parse_args()

    book = json.loads(a.list.read_text())
    clips = {c["id"]: c for c in book["clips"]}
    redo = [tuple(r.split(":", 1)) for r in a.redo]
    wanted = [i.strip() for i in a.ids.split(",")] if a.ids else [r[0] for r in redo] or list(clips)
    for id in wanted:
        if id not in clips:
            sys.exit(f"{id} is not in form-clips.json")
        if a.ids and clips[id]["tier"] == "still":
            sys.exit(f"{id} stays on its drawings: {clips[id]['note']}")
        if a.ids and clips[id].get("blocked"):
            sys.exit(f"{id} waits for its drawing ({clips[id]['blocked']})")
    for id, name in redo:
        if id not in clips or clips[id]["tier"] == "still" or clips[id].get("blocked"):
            sys.exit(f"{id} is not a lift to make a clip of")
        if name not in [h[0] for h in hops(clips[id])]:
            sys.exit(f"{id} has no clip called {name}: {', '.join(h[0] for h in hops(clips[id]))}")

    a.out.mkdir(parents=True, exist_ok=True)
    ledger = Ledger(a.out / "ledger.jsonl")
    price = SECONDS * DOLLARS_PER_SECOND
    spent, calls, jobs, lifts, why = ledger.dollars(), ledger.calls_today(), [], 0, None
    for id in dict.fromkeys(wanted):
        clip = clips[id]
        if clip["tier"] == "still" or clip.get("blocked") or (a.tier and clip["tier"] != a.tier):
            continue
        todo = [h for h in hops(clip) if (id, h[0]) in redo or (not redo and not (a.out / f"{id}-{h[0]}.mp4").exists())]
        if not todo:
            continue
        if a.limit is not None and lifts >= a.limit:
            break
        if spent + (len(jobs) + len(todo)) * price > a.max_dollars + 1e-9:
            why = f"{id} would pass ${a.max_dollars:.2f}"
            break
        if calls + len(jobs) + len(todo) > a.per_day:
            why = f"{id} would pass {a.per_day} calls today"
            break
        lifts += 1
        jobs += [(clip, *h) for h in todo]

    print(f"spent so far ${spent:.2f}, {calls} calls today")
    print(f"to make: {len(jobs)} clips for {lifts} exercises, ${len(jobs) * price:.2f}" + (f"; stopping there, since {why}" if why else ""))
    if a.dry_run or not jobs:
        for clip, name, first, last, prompt in jobs:
            print(f"\n{clip['id']}-{name}  {first} -> {last}  {clip['aspect']}\n  {prompt}")
        if jobs:
            print(f"\nand after each: {book['style']}")
        return 0

    stop, failures, lock = threading.Event(), [0], threading.Lock()

    def make(job):
        clip, name, first, last, prompt = job
        label, final = f"{clip['id']}-{name}", a.out / f"{clip['id']}-{name}.mp4"
        if stop.is_set():
            return
        part = final.with_suffix(".part.mp4")
        ledger.add(event="asked", clip=label, day=today(), at=round(time.time()), dollars=price)
        ran = subprocess.run(
            [sys.executable, str(ROOT / "scripts/art/gemini-video.py"), "--out", str(part),
             "--frame", str(ROOT / "public" / first), "--last", str(ROOT / "public" / last),
             "--aspect", clip["aspect"], "--duration", str(SECONDS), "--prompt", f"{prompt} {book['style']}"],
            capture_output=True, text=True,
        )
        said = (ran.stdout + ran.stderr).strip()
        if ran.returncode == 0 and part.exists() and part.stat().st_size:
            if final.exists():
                old = sum(1 for _ in a.out.glob(f"{label}.old*.mp4"))
                final.rename(a.out / f"{label}.old{old + 1}.mp4")
            part.rename(final)
            verdict = ends(final, first, last, clip["aspect"])
            ledger.add(event="made", clip=label, ends=verdict)
            print(f"{label}: {verdict}", flush=True)
            with lock:
                failures[0] = 0
            return
        part.unlink(missing_ok=True)
        code = re.search(r"HTTP (\d{3})", said)
        code = int(code[1]) if code else None
        # A call the server turned down is not charged. One that broke off,
        # or came back without a clip, may be: it stays counted.
        ledger.add(event="refused" if code else "failed", clip=label, dollars=price, code=code, said=said[-400:])
        print(f"{label}: no clip. {said[-300:]}", flush=True)
        with lock:
            failures[0] += 1
            if code in (402, 429) or failures[0] >= FAILURES_IN_A_ROW:
                stop.set()

    with ThreadPoolExecutor(AT_ONCE) as pool:
        list(pool.map(make, jobs))
    print(f"spent ${ledger.dollars():.2f} in all, {ledger.calls_today()} calls today")
    if stop.is_set():
        print("stopped early; run the same command again to carry on")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
