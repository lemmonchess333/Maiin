"""Writes the iPhone app's web console to a file, for ios-screens.yml.

On the Simulator nothing keeps the web view's console: Capacitor prints it
to the app's standard output, which goes nowhere. The emulator bundle
(scripts/ios/emulator-web-bundle.ts) adds a script that sends each console
line, uncaught error and refused load here, and this writes them down.

    python3 scripts/ios/console_relay.py <file> [port]
"""

import sys
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

OUT = sys.argv[1]
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 9877


class Relay(BaseHTTPRequestHandler):
    def do_GET(self):
        query = parse_qs(urlparse(self.path).query)
        level = query.get("l", ["log"])[0]
        message = query.get("m", [""])[0]
        stamp = datetime.now(timezone.utc).strftime("%H:%M:%S.%f")[:-3]
        with open(OUT, "a", encoding="utf-8") as out:
            out.write(f"{stamp} [{level}] {message}\n")
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()

    def log_message(self, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", PORT), Relay).serve_forever()
