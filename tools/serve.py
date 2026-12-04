"""Serve site/ on localhost with browser caching turned off, so edits show up on a normal reload.

Usage: python tools/serve.py [port] [--no-browser]
"""
import argparse
import functools
import http.server
import pathlib
import socket
import sys
import threading
import webbrowser

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
# Served from the repository root; the Pages workflow copies them into the site.
ROOT_DOCS = {"/README.md": ROOT / "README.md", "/CHANGELOG.md": ROOT / "CHANGELOG.md"}


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    # The Help dialog loads README.md and CHANGELOG.md from the site root.
    def translate_path(self, path):
        doc = ROOT_DOCS.get(path.split("?", 1)[0].split("#", 1)[0])
        return str(doc) if doc else super().translate_path(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class ExclusiveServer(http.server.ThreadingHTTPServer):
    # The stdlib default (SO_REUSEADDR) lets a second server share a busy port
    # on Windows without any error. Bind exclusively so "port in use" is reported.
    allow_reuse_address = False
    allow_reuse_port = False

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main():
    parser = argparse.ArgumentParser(description="Serve the dashboard locally.")
    parser.add_argument("port", nargs="?", type=int, default=8080)
    parser.add_argument("--no-browser", action="store_true", help="don't open a browser tab")
    args = parser.parse_args()

    in_use = f"Port {args.port} is already in use. Stop the other server or pick another port, e.g. serve.bat {args.port + 1}"
    # Windows lets this bind succeed next to a server listening on 0.0.0.0, so
    # first check whether anything already answers on the port.
    with socket.socket() as probe:
        probe.settimeout(0.5)
        if probe.connect_ex(("127.0.0.1", args.port)) == 0:
            sys.exit(in_use)

    handler = functools.partial(NoCacheHandler, directory=str(SITE))
    try:
        server = ExclusiveServer(("127.0.0.1", args.port), handler)
    except OSError as err:
        sys.exit(f"{in_use} ({err.strerror})")

    url = f"http://localhost:{args.port}/"
    print(f"Serving {SITE}")
    print(f"  Dashboard: {url}")
    print(f"  Demo data: {url}?demo")
    print("Press Ctrl+C to stop.", flush=True)
    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, [url]).start()
    with server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped.")


if __name__ == "__main__":
    main()
