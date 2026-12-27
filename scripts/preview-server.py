"""Static preview server for the web export in dist/.

Serves with no-cache headers so the browser (and the Arena preview
proxy) can never keep showing a stale index.html/bundle after a new
export. The app polls /build-info.json (see App.js) and reloads itself
when a new build lands, so this server is all that is needed to put a
fresh build in front of an already-open preview tab.
"""

import functools
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
PORT = int(os.environ.get("PREVIEW_PORT", "4173"))


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header(
            "Cache-Control", "no-store, no-cache, must-revalidate, max-age=0"
        )
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


if __name__ == "__main__":
    handler = functools.partial(NoCacheHandler, directory=DIST)
    server = ThreadingHTTPServer(("0.0.0.0", PORT), handler)
    print(f"Serving {DIST} on 0.0.0.0:{PORT} (no-cache)", flush=True)
    server.serve_forever()
