"""Offline checks for the clock around ios-native-compile.yml's simulator steps."""

import importlib.util
import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
STEP = ROOT / "scripts/verify_simulator_step.py"


spec = importlib.util.spec_from_file_location("verify_simulator_step", STEP)
simulator_step = importlib.util.module_from_spec(spec)
spec.loader.exec_module(simulator_step)


class SimulatorStepTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name)
        self.asked = self.tmp / "asked"
        self.stand_in("xcrun")
        self.stand_in("pkill")

    def stand_in(self, name, body=""):
        """A command that notes how it was asked, then does `body`."""
        path = self.tmp / name
        path.write_text(f'#!/bin/bash\necho "{name} $*" >> "{self.asked}"\n{body}\n')
        path.chmod(0o755)

    def start(self, script, *options):
        step = self.tmp / "step.sh"
        step.write_text(script)
        return subprocess.Popen(
            [sys.executable, str(STEP), "--minutes", "0.01", *options, str(step)],
            env={**os.environ, "PATH": f"{self.tmp}:{os.environ['PATH']}", "TMP_DIR": str(self.tmp)},
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )

    def run_step(self, script, *options):
        step = self.start(script, *options)
        said, _ = step.communicate(timeout=30)
        return step.returncode, said

    def tries(self):
        return (self.tmp / "tries").read_text().count("try")

    def assert_gone(self, pid):
        for _ in range(50):
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                return
            # A stopped child nobody has waited on yet is gone too.
            stat = Path(f"/proc/{pid}/stat")
            if stat.exists() and stat.read_text().rsplit(")", 1)[1].split()[0] == "Z":
                return
            time.sleep(0.1)
        self.fail(f"process {pid} is still running")

    def test_a_step_that_passes_runs_once_and_clears_the_simulator(self):
        code, said = self.run_step('echo try >> "$TMP_DIR/tries"\n')
        self.assertEqual((code, self.tries()), (0, 1), said)
        self.assertEqual(self.asked.read_text(), "xcrun simctl shutdown all\n")

    def test_a_step_that_fails_keeps_its_answer(self):
        # A blank screen or a stopped app is an answer, and is not retried.
        code, said = self.run_step('echo try >> "$TMP_DIR/tries"\nexit 3\n')
        self.assertEqual((code, self.tries()), (3, 1), said)
        self.assertIn("simctl shutdown all", self.asked.read_text())

    def test_it_stops_at_the_first_failing_line_as_the_runners_bash_does(self):
        code, said = self.run_step('false | cat\necho try >> "$TMP_DIR/tries"\n')
        self.assertEqual((code, (self.tmp / "tries").exists()), (1, False), said)

    def test_a_step_that_hangs_is_ended_named_and_tried_once_more(self):
        code, said = self.run_step(
            'echo try >> "$TMP_DIR/tries"\n'
            'if [ ! -e "$TMP_DIR/stuck" ]; then\n'
            '  sleep 61 & echo $! > "$TMP_DIR/stuck"; wait\n'
            "fi\n"
        )
        self.assertEqual((code, self.tries()), (0, 2), said)
        self.assertRegex(said, r"Still running[\s\S]*sleep 61")
        self.assertIn("::warning::This step was still running", said)
        self.assert_gone(int((self.tmp / "stuck").read_text()))

    def test_a_step_that_hangs_twice_fails(self):
        code, said = self.run_step('echo try >> "$TMP_DIR/tries"\nsleep 61\n')
        self.assertEqual((code, self.tries()), (124, 2), said)
        self.assertIn("::error::This step was still running", said)

    def test_a_simulator_that_will_not_switch_off_is_stopped_by_force(self):
        # And the step's answer stands: on 31 December the app had passed
        # twelve minutes before the simulator went.
        self.stand_in("xcrun", "exec sleep 61")
        code, said = self.run_step("exit 0\n", "--shutdown-seconds", "0.5")
        self.assertEqual(code, 0, said)
        self.assertIn("pkill -9 -f CoreSimulator", self.asked.read_text())
        self.assertIn("stopped by force", said)

    def test_a_command_that_outlives_its_kill_is_left_behind(self):
        # One stuck in the kernel is never reaped: every wait on it times out.
        stuck = mock.Mock()
        stuck.communicate.side_effect = subprocess.TimeoutExpired("xcrun", 1)
        stuck.wait.side_effect = AssertionError("waited with no limit")
        with mock.patch.object(simulator_step.subprocess, "Popen", return_value=stuck):
            simulator_step.clear_the_simulator(1)
        self.assertEqual(stuck.kill.call_count, 2)

    def test_it_says_how_full_the_mac_is(self):
        self.stand_in("sysctl", 'echo "total = 2048.00M  used = 900.00M"')
        code, said = self.run_step("sleep 0.3\n", "--minutes", "1")
        self.assertEqual(code, 0, said)
        self.assertRegex(
            said, r"\[the Mac at 0 min\] load [\d.]+, disk free [\d.]+ GB, swap total = 2048"
        )

    def test_stopping_it_stops_the_step(self):
        step = self.start('echo $$ > "$TMP_DIR/up"\nsleep 61\n', "--minutes", "1")
        for _ in range(100):
            if (self.tmp / "up").exists() and (self.tmp / "up").read_text().strip():
                break
            time.sleep(0.05)
        step.send_signal(signal.SIGTERM)
        step.communicate(timeout=30)
        self.assertEqual(step.returncode, 128 + signal.SIGTERM)
        self.assert_gone(int((self.tmp / "up").read_text()))


if __name__ == "__main__":
    unittest.main()
