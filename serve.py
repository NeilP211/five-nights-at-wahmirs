#!/usr/bin/env python3
# Dev server for FIVE NIGHTS AT WAHMIRS. Same as `python3 -m http.server` but
# sends no-cache headers so the browser always reloads fresh ES modules (the
# default server lets Chrome serve stale src/*.js, which hides your edits).
#
#   python3 serve.py            # serves on http://localhost:8137
import http.server
import socketserver
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8137


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()


socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(('', PORT), NoCacheHandler) as httpd:
    print('FIVE NIGHTS AT WAHMIRS dev server on http://localhost:%d' % PORT)
    httpd.serve_forever()
