#!/usr/bin/env python3
"""Screenshots of the Watch app on Apple's Watch simulator.

For `.github/workflows/ios-screens.yml`'s `watch` job. The Watch app draws
what the iPhone sends it, and a Watch simulator on a runner has no iPhone
app beside it, so each screen is reached by launching the app with
`-TroposWatchSample <name>`: a simulator-only stand-in for the phone
(`WatchSample`, in ios/App/TroposWatch/WatchSessionRouter.swift).

These frames show how the screens look. They do not show that the heart
rate sensor, the phone's link or a run in the background work: only a
watch on a wrist does (docs/qa/pre-launch-backlog.md's Watch kit).

    python3 scripts/ios/watch_screens.py --app <TroposWatch.app> --out <dir>
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time

BUNDLE_ID = "com.tropos.app.watchkitapp"
LAUNCH_ARGUMENT = "-TroposWatchSample"
# In the order a person meets them. `idle` is launched with no sample at
# all: the app as it starts on a watch.
SAMPLES = [
    "idle",
    "lift-set",
    "lift-rest",
    "lift-done",
    "run",
    "run-step",
    "run-paused",
    "run-finished",
    "run-saved",
]
# The simulator draws without a GPU on a runner, and a first launch is the
# slow one. The sample is sent again every five seconds, so a late frame
# is as fresh as an early one.
FIRST_LAUNCH_WAIT = 25
LAUNCH_WAIT = 10


def simctl(*args, check=True, timeout=600):
    done = subprocess.run(
        ["xcrun", "simctl", *args], capture_output=True, text=True, timeout=timeout
    )
    if check and done.returncode != 0:
        sys.exit(f"::error::simctl {' '.join(args)}: {done.stderr.strip() or done.stdout.strip()}")
    return done


def listed(kind):
    return json.loads(simctl("list", kind, "--json").stdout)[kind]


def millimetres(name):
    found = re.search(r"\((\d+)\s*mm\)", name)
    return int(found.group(1)) if found else None


def version(runtime):
    return tuple(int(part) for part in re.findall(r"\d+", runtime.get("version", "0")))


def pick_devices(runtime, wanted):
    """The device types to draw on: the ones asked for by name, else the
    largest everyday watch and the smallest this runtime has, where a tight
    layout shows first."""
    supported = [
        t for t in runtime.get("supportedDeviceTypes", [])
        if t.get("productFamily") == "Apple Watch" and millimetres(t["name"])
    ]
    if not supported:
        known = {t["identifier"]: t for t in listed("devicetypes")}
        supported = [
            t for t in known.values()
            if t.get("productFamily") == "Apple Watch" and millimetres(t["name"])
        ]
    by_name = {t["name"]: t for t in supported}
    picked = [by_name[name] for name in wanted if name in by_name]
    if not picked:
        # Newest first within a size: simctl lists types oldest first.
        newest_first = list(reversed(supported))
        everyday = [t for t in newest_first if "Ultra" not in t["name"]] or newest_first
        largest = max(everyday, key=lambda t: millimetres(t["name"]))
        smallest = min(newest_first, key=lambda t: millimetres(t["name"]))
        picked = [largest] if largest["identifier"] == smallest["identifier"] else [largest, smallest]
    return picked


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def capture(udid, label, app, out):
    simctl("bootstatus", udid, "-b", timeout=900)
    # en-GB, the owner's own, before the app first starts.
    simctl("spawn", udid, "defaults", "write", "Apple Global Domain", "AppleLanguages", "-array", "en-GB", check=False)
    simctl("spawn", udid, "defaults", "write", "Apple Global Domain", "AppleLocale", "-string", "en_GB", check=False)
    simctl("install", udid, app)
    taken, missed = [], []
    for number, sample in enumerate(SAMPLES, start=1):
        arguments = [] if sample == "idle" else [LAUNCH_ARGUMENT, sample]
        simctl("terminate", udid, BUNDLE_ID, check=False)
        launched = simctl("launch", udid, BUNDLE_ID, *arguments, check=False)
        pid = re.search(r":\s*(\d+)\s*$", launched.stdout.strip())
        if launched.returncode != 0 or not pid:
            print(f"::warning::{label} {sample}: the app did not launch: {launched.stderr.strip()}")
            missed.append(sample)
            continue
        time.sleep(FIRST_LAUNCH_WAIT if number == 1 else LAUNCH_WAIT)
        if not alive(int(pid.group(1))):
            print(f"::warning::{label} {sample}: the app stopped before its picture was taken")
            missed.append(sample)
            continue
        frame = os.path.join(out, f"{label}-{number}-{sample}.png")
        shot = simctl("io", udid, "screenshot", "--mask=black", frame, check=False)
        if shot.returncode != 0:
            shot = simctl("io", udid, "screenshot", frame, check=False)
        if shot.returncode != 0 or not os.path.isfile(frame):
            print(f"::warning::{label} {sample}: no screenshot: {shot.stderr.strip()}")
            missed.append(sample)
            continue
        taken.append(os.path.basename(frame))
    simctl("terminate", udid, BUNDLE_ID, check=False)
    return taken, missed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--app", required=True, help="the built TroposWatch.app")
    parser.add_argument("--out", required=True, help="where the PNGs go")
    parser.add_argument("--devices", default=os.environ.get("WATCH_DEVICES", ""),
                        help="device type names, comma separated; default: the largest everyday watch and the smallest")
    args = parser.parse_args()
    if not os.path.isdir(args.app):
        sys.exit(f"::error::No Watch app at {args.app}")
    os.makedirs(args.out, exist_ok=True)

    runtimes = sorted(
        (r for r in listed("runtimes")
         if r.get("isAvailable", True) and ".watchOS-" in r.get("identifier", "")),
        key=version,
    )
    if not runtimes:
        sys.exit("::error::No watchOS Simulator runtime on this runner")
    runtime = runtimes[-1]
    wanted = [name.strip() for name in args.devices.split(",") if name.strip()]
    devices = pick_devices(runtime, wanted)
    print(f"{runtime['name']}: {[d['name'] for d in devices]}")

    made, taken, missed, used = [], [], [], []
    try:
        for device in devices:
            label = f"{millimetres(device['name'])}mm"
            created = simctl(
                "create", f"Tropos {device['name']}", device["identifier"], runtime["identifier"],
                check=False,
            )
            if created.returncode != 0:
                print(f"::warning::{device['name']} on {runtime['name']}: {created.stderr.strip()}")
                continue
            udid = created.stdout.strip()
            made.append(udid)
            used.append(device["name"])
            got, lost = capture(udid, label, args.app, args.out)
            taken += got
            missed += [f"{label} {sample}" for sample in lost]
            simctl("shutdown", udid, check=False)
    finally:
        for udid in made:
            simctl("delete", udid, check=False)

    with open(os.path.join(os.path.dirname(os.path.abspath(args.out)), "watch.json"), "w") as report:
        json.dump({"runtime": runtime["name"], "devices": used, "frames": taken, "missed": missed}, report, indent=2)
    print(f"Took {len(taken)} screenshots on {used}; missed {missed or 'none'}")
    if not taken:
        sys.exit("::error::No Watch screenshot was taken")
    if missed:
        sys.exit(f"::error::Not taken: {', '.join(missed)}")


if __name__ == "__main__":
    main()
