"""Offline checks for the launch screenshot check in ios-native-compile.yml."""

import os
import struct
import subprocess
import tempfile
import textwrap
from pathlib import Path
import unittest
import zlib

import verify_ios_launch as verifier


def png(width, height, pixel, mark=None, channels=4, filt=0):
    """An 8-bit PNG filled with `pixel`, with an optional lit square
    `mark` = (x, y, size, pixel), every row written with filter `filt`
    (0 none, 1 sub, 2 up)."""
    colour = {2: 4, 3: 2, 4: 6}[channels]
    rows, previous = [], bytes(width * channels)
    for y in range(height):
        row = bytearray()
        for x in range(width):
            px = pixel
            if mark and mark[0] <= x < mark[0] + mark[2] and mark[1] <= y < mark[1] + mark[2]:
                px = mark[3]
            row += bytes(px[:channels])
        raw = bytearray(row)
        if filt == 1:
            for i in range(len(raw) - 1, channels - 1, -1):
                raw[i] = (raw[i] - raw[i - channels]) & 0xFF
        elif filt == 2:
            for i in range(len(raw)):
                raw[i] = (raw[i] - previous[i]) & 0xFF
        rows.append(bytes([filt]) + bytes(raw))
        previous = bytes(row)

    def chunk(kind, body):
        return (
            struct.pack(">I", len(body))
            + kind
            + body
            + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, 8, colour, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(b"".join(rows)))
        + chunk(b"IEND", b"")
    )


PAGE = (14, 14, 17, 255)  # the dark page, #0e0e11
LIGHT_PAGE = (242, 242, 245, 255)  # the light page, #f2f2f5
WHITE = (255, 255, 255, 255)


class LaunchScreenshotTests(unittest.TestCase):
    def test_black_screen_is_blank(self):
        self.assertEqual(verifier.drawn_share(png(40, 80, (0, 0, 0, 255))), 0.0)

    def test_the_page_alone_is_blank_in_either_theme(self):
        # The web view up with nothing mounted: a Simulator in light shows a
        # bright screen, which is no more drawn on than a dark one.
        for page in (PAGE, LIGHT_PAGE, WHITE):
            self.assertEqual(verifier.drawn_share(png(40, 80, page)), 0.0)

    def test_dark_words_on_the_light_page_are_drawn(self):
        ink = (0x15, 0x15, 0x1A, 255)
        share = verifier.drawn_share(png(40, 80, LIGHT_PAGE, mark=(12, 30, 16, ink)))
        self.assertGreater(share, 0.05)

    def test_a_mark_on_the_page_is_drawn(self):
        share = verifier.drawn_share(png(40, 80, PAGE, mark=(12, 30, 16, WHITE)))
        self.assertGreater(share, 0.05)

    def test_a_status_bar_over_a_black_screen_is_blank(self):
        # A scene with no window: the system's clock and battery glyphs in
        # the top band, the home indicator at the foot, black between.
        clock = png(40, 80, (0, 0, 0, 255), mark=(2, 1, 5, WHITE))
        self.assertEqual(verifier.drawn_share(clock, step=1), 0.0)
        indicator = png(40, 80, (0, 0, 0, 255), mark=(15, 77, 3, WHITE))
        self.assertEqual(verifier.drawn_share(indicator, step=1), 0.0)

    def test_filters_and_rgb_decode_alike(self):
        for filt in (0, 1, 2):
            for channels in (3, 4):
                data = png(24, 24, PAGE, mark=(4, 4, 8, WHITE), channels=channels, filt=filt)
                # The 24-row frame's middle band is rows 2 to 22: 21 rows.
                self.assertAlmostEqual(verifier.drawn_share(data, step=1), 64 / (21 * 24))

    def test_main_fails_a_black_launch_and_passes_a_drawn_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            black = Path(tmp) / "black.png"
            black.write_bytes(png(40, 80, (0, 0, 0, 255)))
            drawn = Path(tmp) / "drawn.png"
            drawn.write_bytes(png(40, 80, PAGE, mark=(12, 30, 16, WHITE)))
            self.assertEqual(verifier.main(["--screenshot", str(black)]), 1)
            self.assertEqual(verifier.main(["--screenshot", str(drawn)]), 0)

    def test_rejects_what_it_cannot_read(self):
        with self.assertRaises(ValueError):
            verifier.decode_png(b"not a png")

    def test_a_blank_screen_says_whether_any_window_drew(self):
        black = png(40, 80, (0, 0, 0, 255))
        page = png(40, 80, PAGE, mark=(0, 0, 4, WHITE))
        self.assertEqual(verifier.commonest(black), (0, 0, 0))
        self.assertEqual(verifier.commonest(page), PAGE[:3])
        self.assertIn("no window", verifier.blank_reason(verifier.commonest(black)))
        self.assertIn(
            "did not mount", verifier.blank_reason(verifier.commonest(page))
        )
        self.assertIn("did not mount", verifier.blank_reason(LIGHT_PAGE[:3]))
        # Colour management may move the page colour a step or two.
        self.assertIn("did not mount", verifier.blank_reason((13, 15, 18)))
        self.assertIn("nothing is drawn", verifier.blank_reason((30, 0, 30)))

    def test_alpha_beside_grey_is_not_a_colour(self):
        dark = png(8, 16, (10, 255), channels=2)
        self.assertEqual(verifier.drawn_share(dark, step=1), 0.0)
        self.assertEqual(verifier.commonest(dark), (10, 10, 10))

    def test_main_tells_an_unreadable_shot_from_a_blank_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            garbled = Path(tmp) / "garbled.png"
            garbled.write_bytes(b"not a png")
            missing = Path(tmp) / "missing.png"
            self.assertEqual(verifier.main(["--screenshot", str(garbled)]), 2)
            self.assertEqual(verifier.main(["--screenshot", str(missing)]), 2)


ROOT = Path(__file__).resolve().parent.parent
PHONE_STEP = "Launch the standard build on a simulator"
DUO_STEP = "Launch the standard build on the iPhone Duo simulator"

# A stand-in for Xcode's simulator. Each display's looks are read from
# $LOOKS/<display>, one word a screenshot, the last one repeated.
XCRUN = r"""#!/bin/bash
case "$*" in
  *--show-sdk-version*) echo 27.1 ;;
  *"list devicetypes"*) echo '{"devicetypes":[{"name":"iPhone Duo","identifier":"duo"}]}' ;;
  *"list devices"*json*)
    echo '{"devices":{"com.apple.CoreSimulator.SimRuntime.iOS-27-1":['
    echo '{"name":"iPhone 18","udid":"PHONE","deviceTypeIdentifier":"phone"},'
    echo '{"name":"iPhone Duo","udid":"DUO","deviceTypeIdentifier":"duo"}]}}' ;;
  *"list devices"*) echo "PHONE DUO" ;;
  *" launch "*) echo "com.tropos.app: $APP_PID" ;;
  *" log show "*) echo "a line of the app's log" ;;
  *"DUO screenshot --display="*)
    look "${5#--display=}" "$6" ;;
  *"DUO screenshot "*)
    echo "--display=3 LCD-1 (primary-1) 2007x2853"
    echo "--display=1 LCD (primary) 1398x2034"
    exit 1 ;;
  *"PHONE screenshot "*) look phone "$5" ;;
esac
"""
# The step's own clock moves by what it waits, and by what a look costs.
CLOCK = r"""
sleep() { echo "$1" >> "$WAITED"; SECONDS=$((SECONDS + $1)); }
python3() {
  local code=0
  command python3 "$@" || code=$?
  if [ "$1" = scripts/verify_ios_launch.py ]; then SECONDS=$((SECONDS + LOOK_TAKES)); fi
  return "$code"
}
"""
LOOK = r"""#!/bin/bash
read -r -a looks < "$LOOKS/$1"
cp "$LOOKS/${looks[0]}.png" "$2"
if [ "${#looks[@]}" -gt 1 ]; then echo "${looks[@]:1}" > "$LOOKS/$1"; fi
"""


def step_script(name):
    """The bash of one step of ios-native-compile.yml, as the runner gets it."""
    workflow = (ROOT / ".github/workflows/ios-native-compile.yml").read_text()
    step = workflow.split(f"      - name: {name}\n", 1)[1]
    body = step.split("        run: |\n", 1)[1].split("\n      - ", 1)[0]
    return textwrap.dedent(body)


class LaunchStepTests(unittest.TestCase):
    """The workflow's two launch steps, run with a stand-in simulator."""

    def launch(self, step, running=True, look_takes=0, **looks):
        with tempfile.TemporaryDirectory() as tmp:
            bin_dir, shots = Path(tmp) / "bin", Path(tmp) / "looks"
            bin_dir.mkdir()
            shots.mkdir()
            waited = Path(tmp) / "waited"
            for name, body in {
                "xcrun": XCRUN,
                "look": LOOK,
                "plutil": "#!/bin/bash\n",
            }.items():
                (bin_dir / name).write_text(body)
                (bin_dir / name).chmod(0o755)
            (shots / "white.png").write_bytes(png(40, 80, WHITE))
            (shots / "black.png").write_bytes(png(40, 80, (0, 0, 0, 255)))
            (shots / "drawn.png").write_bytes(png(40, 80, PAGE, mark=(12, 30, 16, WHITE)))
            (shots / "garbled.png").write_bytes(b"not a png")
            for display, seen in looks.items():
                (shots / {"outer": "1", "inner": "3"}.get(display, display)).write_text(seen + "\n")
            pid = os.getpid()
            if not running:
                gone = subprocess.Popen(["true"])
                gone.wait()
                pid = gone.pid
            done = subprocess.run(
                ["bash", "-e", "-c", CLOCK + step_script(step)],
                cwd=ROOT,
                env={
                    **os.environ,
                    "PATH": f"{bin_dir}:{os.environ['PATH']}",
                    "RUNNER_TEMP": tmp,
                    "GITHUB_STEP_SUMMARY": str(Path(tmp) / "summary"),
                    "APP_PID": str(pid),
                    "LOOKS": str(shots),
                    "WAITED": str(waited),
                    "LOOK_TAKES": str(look_takes),
                },
                capture_output=True,
                text=True,
            )
            waits = [int(w) for w in waited.read_text().split()]
            return done.returncode, done.stdout + done.stderr, waits

    def test_both_launches_run_under_the_clock(self):
        # It is the clock, too, that switches the simulator off after them.
        workflow = (ROOT / ".github/workflows/ios-native-compile.yml").read_text()
        for step in (PHONE_STEP, DUO_STEP):
            self.assertIn(
                f"- name: {step}\n"
                "        shell: python3 scripts/verify_simulator_step.py --minutes 20 {0}\n",
                workflow,
            )

    def test_an_app_that_has_drawn_passes_at_the_first_look(self):
        code, said, waits = self.launch(PHONE_STEP, phone="drawn")
        self.assertEqual((code, waits), (0, [25]), said)

    def test_a_page_still_loading_is_looked_at_again(self):
        # 1 January 2027: the one look, 25 s after the launch, was 45 s early.
        code, said, waits = self.launch(PHONE_STEP, phone="white white white drawn")
        self.assertEqual((code, waits), (0, [25, 15, 15, 15]), said)

    def test_a_screen_that_never_draws_fails_after_four_minutes(self):
        code, said, waits = self.launch(PHONE_STEP, phone="black")
        self.assertEqual((code, sum(waits)), (1, 250), said)
        self.assertIn("a line of the app's log", said)

    def test_slow_looks_are_held_to_the_same_four_minutes(self):
        # One look took the busy Mac over a minute: seventeen of them, by
        # count, would have been half an hour.
        code, said, waits = self.launch(PHONE_STEP, look_takes=100, phone="white")
        self.assertEqual((code, waits), (1, [25, 15, 15]), said)
        code, said, waits = self.launch(PHONE_STEP, look_takes=100, phone="white white drawn")
        self.assertEqual((code, waits), (0, [25, 15, 15]), said)

    def test_an_app_that_has_stopped_fails_at_once(self):
        code, said, waits = self.launch(PHONE_STEP, running=False, phone="white")
        self.assertEqual((code, waits), (1, [25]), said)
        self.assertIn("no longer running", said)

    def test_a_shot_it_cannot_read_is_not_waited_on(self):
        code, said, waits = self.launch(PHONE_STEP, phone="garbled")
        self.assertEqual((code, waits), (1, [25]), said)

    def test_the_duo_waits_for_the_display_that_was_showing(self):
        # Its first look is the home screen, before the launch.
        code, said, waits = self.launch(DUO_STEP, outer="drawn white white drawn", inner="black")
        self.assertEqual((code, waits), (0, [10, 25, 15, 15]), said)

    def test_the_duo_fails_a_display_that_never_shows_the_app(self):
        code, said, waits = self.launch(DUO_STEP, outer="drawn black", inner="black")
        self.assertEqual((code, sum(waits)), (1, 10 + 250), said)
        self.assertIn("not drawing on the iPhone Duo's outer display", said)

    def test_the_duo_fails_an_app_that_has_stopped_at_once(self):
        code, said, waits = self.launch(DUO_STEP, running=False, outer="drawn", inner="black")
        self.assertEqual((code, waits), (1, [10, 25]), said)
        self.assertIn("no longer running", said)


if __name__ == "__main__":
    unittest.main()
