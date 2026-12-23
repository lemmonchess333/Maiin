"""form-clips.py against a pretend Gemini on this machine: it must never
spend past its caps, never pay twice, and stop when told to.

  python3 scripts/art/test_form_clips.py"""
import base64, json, os, subprocess, sys, tempfile, threading, time, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SCRIPT = Path(__file__).with_name("form-clips.py")


class Pretend(BaseHTTPRequestHandler):
    def do_POST(self):
        s = self.server
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        with s.lock:
            s.seen.append((self.headers["x-goog-api-key"], body))
            n = len(s.seen)
            s.now += 1
            s.most = max(s.most, s.now)
        time.sleep(0.15)
        with s.lock:
            s.now -= 1
        code, video = s.answer(n)
        reply = json.dumps({"outputs": [{"type": "video", "data": base64.b64encode(b"a clip").decode()}] if video else [], "error": code}).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(reply)))
        self.end_headers()
        self.wfile.write(reply)

    def log_message(self, *_):
        pass


class FormClips(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Pretend)
        self.server.seen, self.server.now, self.server.most = [], 0, 0
        self.server.lock, self.server.answer = threading.Lock(), lambda n: (200, True)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.tmp = tempfile.TemporaryDirectory()
        self.out = Path(self.tmp.name)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.tmp.cleanup()

    def run_it(self, *args, dollars=50):
        env = {**os.environ, "GEMINI_API_KEY": "placeholder", "NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1",
               "GEMINI_API_BASE": f"http://127.0.0.1:{self.server.server_port}"}
        return subprocess.run([sys.executable, str(SCRIPT), "--out", str(self.out), "--max-dollars", str(dollars), *args],
                              capture_output=True, text=True, env=env)

    def made(self):
        return sorted(p.name for p in self.out.glob("*.mp4"))

    def test_makes_both_ways_with_a_placeholder_key_and_two_at_once(self):
        ran = self.run_it("--ids", "db-curl,lunges")
        self.assertEqual(ran.returncode, 0, ran.stdout + ran.stderr)
        self.assertEqual(self.made(), ["db-curl-down.mp4", "db-curl-up.mp4", "lunges-down.mp4", "lunges-up.mp4"])
        self.assertEqual({key for key, _ in self.server.seen}, {"placeholder"})
        self.assertEqual(self.server.most, 2)
        prompt = self.server.seen[0][1]["input"][2]["text"]
        self.assertIn("no eyes, nose, mouth or hair", prompt)
        self.assertEqual(self.server.seen[0][1]["response_format"]["duration"], "3s")
        self.assertIn("spent $0.84", ran.stdout)

    def test_never_pays_for_a_clip_twice(self):
        self.run_it("--ids", "db-curl")
        self.run_it("--ids", "db-curl")
        self.assertEqual(len(self.server.seen), 2)
        self.run_it("--redo", "db-curl:up")
        self.assertEqual(len(self.server.seen), 3)
        self.assertIn("db-curl-up.old1.mp4", self.made())

    def test_the_budget_holds_over_every_run(self):
        # $1.00 is four clips at 21 cents: two exercises.
        self.run_it("--tier", "1", dollars=1)
        self.assertEqual(len(self.server.seen), 4)
        ran = self.run_it("--tier", "1", dollars=1)
        self.assertEqual(len(self.server.seen), 4)
        self.assertIn("would pass $1.00", ran.stdout)

    def test_the_day_holds_over_every_run(self):
        self.run_it("--tier", "1", "--per-day", "5")
        self.run_it("--tier", "1", "--per-day", "5")
        self.assertEqual(len(self.server.seen), 4)

    def test_stops_when_the_credit_runs_out_or_it_is_told_to_slow_down(self):
        for code in (402, 429):
            with self.subTest(code):
                self.server.seen.clear()
                self.server.answer = lambda n: (200, True) if n < 3 else (code, False)
                before = len(self.made())
                ran = self.run_it("--tier", "1", "--limit", "10")
                self.assertEqual(ran.returncode, 2)
                self.assertLessEqual(len(self.server.seen), 4)
                self.assertEqual(len(self.made()), before + 2)
                self.assertNotIn(".part", " ".join(self.made()))

    def test_one_refusal_goes_on_and_three_in_a_row_stop(self):
        self.server.answer = lambda n: (400, False) if n == 1 else (200, True)
        self.assertEqual(self.run_it("--ids", "db-curl,hammer-curl").returncode, 0)
        self.assertEqual(len(self.made()), 3)
        self.server.seen.clear()
        # A clip that never came may still be charged: the money stays counted.
        self.server.answer = lambda n: (200, False)
        ran = self.run_it("--tier", "2")
        self.assertEqual(ran.returncode, 2)
        self.assertLessEqual(len(self.server.seen), 4)
        paid = 3 + len(self.server.seen)
        self.assertIn(f"spent ${paid * 0.21:.2f}", ran.stdout)

    def test_a_move_with_more_positions_makes_every_hop(self):
        self.run_it("--ids", "cuban-press,turkish-get-up")
        self.assertEqual(sum(n.startswith("cuban-press") for n in self.made()), 6)
        # The get-up only goes up.
        self.assertEqual(sum(n.startswith("turkish") for n in self.made()), 5)

    def test_a_dry_run_and_a_still_call_nothing(self):
        ran = self.run_it("--tier", "1", "--limit", "3", "--dry-run")
        self.assertIn("6 clips for 3 exercises, $1.26", ran.stdout)
        self.assertIn("stays on its drawings", self.run_it("--ids", "plank").stderr)
        self.assertEqual(self.server.seen, [])


if __name__ == "__main__":
    unittest.main()
