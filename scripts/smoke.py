#!/usr/bin/env python3
"""无头浏览器冒烟测试：起一个本地 http 服务，打开 app 首页，收集
控制台错误 / 未捕获异常 / 加载失败的请求，并检查应用外壳是否渲染出来。

用法：python3 scripts/smoke.py <目录> [<目录> ...]
每个目录输出一行 JSON，便于和重构前的原始包做基线对比。
"""
import json
import socket
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):  # 静音访问日志
        pass


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def smoke(directory: Path, routes=("/",)):
    port = free_port()
    handler = partial(QuietHandler, directory=str(directory))
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()

    console_errors, page_errors, failed = [], [], []
    shell = {}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page()
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on("requestfailed", lambda r: failed.append(f"{r.url} :: {r.failure}"))
            page.on("response", lambda r: failed.append(f"{r.status} {r.url}") if r.status >= 400 else None)
            for route in routes:
                page.goto(f"http://127.0.0.1:{port}/{route}", wait_until="load", timeout=30000)
                page.wait_for_timeout(3500)
                shell[route] = page.evaluate(
                    """() => {
                      const app = document.getElementById('app');
                      const nav = document.getElementById('nav');
                      const view = document.getElementById('view');
                      return {
                        appVisible: !!app && !app.hidden,
                        navItems: nav ? nav.children.length : 0,
                        bootHidden: (() => { const b = document.getElementById('boot'); return b ? b.hidden : null })(),
                        viewTitle: (document.getElementById('view-title') || {}).textContent || '',
                        viewChars: view ? view.innerText.trim().length : 0,
                      };
                    }"""
                )
            browser.close()
    finally:
        server.shutdown()

    return {
        "dir": str(directory),
        "shell": shell,
        "console_errors": console_errors[:10],
        "page_errors": page_errors[:10],
        "failed_requests": failed[:10],
    }


if __name__ == "__main__":
    args = sys.argv[1:]
    routes = ("/",)
    if "--routes" in args:
        i = args.index("--routes")
        routes = tuple(args[i + 1].split(","))
        args = args[:i] + args[i + 2 :]
    targets = [Path(a).resolve() for a in args]
    if not targets:
        print("用法：python3 scripts/smoke.py [--routes #/,#/papers] <目录> [<目录> ...]")
        sys.exit(1)
    for t in targets:
        print(json.dumps(smoke(t, routes), ensure_ascii=False))
