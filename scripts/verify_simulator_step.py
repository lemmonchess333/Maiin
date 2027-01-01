"""Runs one of ios-native-compile.yml's simulator steps, and ends it if it hangs.

The workflow names this as the step's shell, so the step is an ordinary bash
script and this file holds the clock:

    shell: python3 scripts/verify_simulator_step.py --minutes 20 {0}

Apple's simulator sometimes stops answering on GitHub's Macs. On 30 and 31
December 2026 and 1 January 2027 a launch step sat until the job's 90 minutes
ran out, which keeps no log, and on a run that passed `simctl shutdown` alone
took twelve minutes. So a step that runs out of time is ended and what was
still running is named, the simulator is cleared away, by force if it will not
switch off, and the step runs once more. Only a hang is tried again: a step
that ends by itself, passed or failed, keeps its answer.
"""

import argparse
import os
import shutil
import signal
import subprocess
import sys
import threading
import time

# What the runner's own bash steps run with.
BASH = ["bash", "--noprofile", "--norc", "-eo", "pipefail"]
HUNG = 124


def say(line):
    print(line, flush=True)


def answer(command, seconds, **options):
    """What a tidying command printed, or None if it ran out of time. It may
    hang so hard that even a kill does not end it, which subprocess.run waits
    on for ever, so after the kill it is left behind."""
    try:
        asked = subprocess.Popen(
            command, stdin=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **options
        )
    except OSError as error:
        say(f"{command[0]}: {error}")
        return ""
    try:
        return asked.communicate(timeout=seconds)[0] or ""
    except subprocess.TimeoutExpired:
        asked.kill()
        return None


def read(command, seconds):
    return answer(command, seconds, stdout=subprocess.PIPE, text=True, errors="replace")


def name_what_is_running(group):
    """The step's own processes: the command it hung in is among them."""
    say("Still running when its time was up (process group, id, time, command):")
    for line in (read(["ps", "-Ao", "pgid,pid,etime,command"], 30) or "").splitlines():
        if line.split(None, 1)[:1] == [str(group)]:
            say(line[:300])


def watch_the_mac(stopped, every):
    """Say how full the Mac is while a step runs. These hangs take the whole
    Mac with them, so what filled up has to be read from the minutes before,
    or from how close a run that passed came."""
    began = time.monotonic()
    while True:
        load = os.getloadavg()[0]
        free = shutil.disk_usage("/").free / 1e9
        swap = (read(["sysctl", "-n", "vm.swapusage"], 10) or "not known").strip()
        minutes = (time.monotonic() - began) / 60
        say(f"[the Mac at {minutes:.0f} min] load {load:.1f}, disk free {free:.1f} GB, swap {swap}")
        if stopped.wait(every):
            return


def end(step):
    """Stop the step and everything it started. The shell can go at the
    first signal and leave the command it was waiting on behind, so the
    group gets the second one whatever the shell did."""
    for how, seconds in ((signal.SIGTERM, 5), (signal.SIGKILL, 30)):
        try:
            os.killpg(step.pid, how)
        except (ProcessLookupError, PermissionError):
            pass  # all gone: macOS says "not permitted" of a group just ended
        try:
            step.wait(timeout=seconds)
        except subprocess.TimeoutExpired:
            pass


def clear_the_simulator(seconds):
    """Switch every simulator off, and by force if they will not go. One left
    running keeps the Mac too busy for the steps after it."""
    if answer(["xcrun", "simctl", "shutdown", "all"], seconds) is not None:
        return
    say("::warning::The simulator would not switch off, so it was stopped by force")
    # Every process of a simulated phone runs from a CoreSimulator folder,
    # and the service that answers simctl starts again when it is next asked.
    answer(["pkill", "-9", "-f", "CoreSimulator"], 30)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--minutes", required=True, type=float)
    parser.add_argument("--tries", type=int, default=2)
    parser.add_argument("--shutdown-seconds", type=float, default=120)
    parser.add_argument("script")
    args = parser.parse_args(argv)
    # The runner stops a step with SIGINT, then SIGTERM. The step has a
    # process group of its own, so it is stopped from here.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(128 + signal.SIGTERM))
    # On a thread of its own, so nothing it asks can hold the clock.
    stopped = threading.Event()
    threading.Thread(target=watch_the_mac, args=(stopped, 120), daemon=True).start()
    for attempt in range(1, args.tries + 1):
        step = subprocess.Popen([*BASH, args.script], start_new_session=True)
        try:
            code = step.wait(timeout=args.minutes * 60)
        except subprocess.TimeoutExpired:
            code = None
            name_what_is_running(step.pid)
        finally:
            if step.returncode is None:
                end(step)
        clear_the_simulator(args.shutdown_seconds)
        if code is not None:
            stopped.set()
            return code
        again = "trying once more" if attempt < args.tries else "giving up"
        level = "warning" if attempt < args.tries else "error"
        say(f"::{level}::This step was still running after {args.minutes:g} minutes: {again}")
    return HUNG


if __name__ == "__main__":
    sys.exit(main())
