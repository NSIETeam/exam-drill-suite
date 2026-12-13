#!/usr/bin/env python3
"""截图工具：桌面 / 手机两种视口逐路由截图，用于人工核对布局。

用法：
  python3 scripts/shots.py <输出目录> <应用目录> [--routes #/,#/papers] [--sizes desktop,mobile]
"""
import socket
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

SIZES = {
    "desktop": (1440, 900),
    "tablet": (820, 1180),
    "mobile": (390, 844),
}


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main():
    args = sys.argv[1:]
    if len(args) < 2:
        print(__doc__)
        sys.exit(1)
    out = Path(args[0]).resolve()
    target = Path(args[1]).resolve()
    routes = ["#/"]
    sizes = ["desktop", "mobile"]
    if "--routes" in args:
        i = args.index("--routes")
        routes = args[i + 1].split(",")
        args = args[:i] + args[i + 2 :]
    if "--sizes" in args:
        i = args.index("--sizes")
        sizes = args[i + 1].split(",")
        args = args[:i] + args[i + 2 :]

    out.mkdir(parents=True, exist_ok=True)
    port = free_port()
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(QuietHandler, directory=str(target)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    name = target.name
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            for size in sizes:
                w, h = SIZES[size]
                page = browser.new_page(viewport={"width": w, "height": h}, device_scale_factor=2 if size == "mobile" else 1)
                for route in routes:
                    page.goto(f"http://127.0.0.1:{port}/{route}", wait_until="load", timeout=30000)
                    page.wait_for_timeout(3500)
                    slug = route.replace("#/", "").replace("/", "-").replace("?", "_") or "home"
                    path = out / f"{name}-{size}-{slug}.png"
                    page.screenshot(path=str(path), full_page=False)
                    print(path)
                page.close()
            browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
