"""개발용 스크린샷/콘솔 확인 스크립트 (python3 tests/shot.py)"""
import http.server, socketserver, threading, functools, os, sys, json
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/workspace/.pw')
os.environ['LD_LIBRARY_PATH'] = '/workspace/.libs/usr/lib/x86_64-linux-gnu:' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.dirname(os.path.abspath(__file__))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def serve():
    handler = functools.partial(Quiet, directory=ROOT)
    srv = socketserver.TCPServer(("127.0.0.1", 0), handler)
    srv.allow_reuse_address = True
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port

def main():
    srv, port = serve()
    url = f"http://127.0.0.1:{port}/index.html"
    logs = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": 900, "height": 900})
        page.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
        page.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
        page.goto(url)
        page.wait_for_timeout(2500)
        page.screenshot(path=os.path.join(OUT, "shot_menu.png"))
        page.click("#bchar")
        page.wait_for_timeout(400)
        page.screenshot(path=os.path.join(OUT, "shot_chars.png"))
        page.click("#bback")
        page.click("#bplay")
        page.wait_for_timeout(800)
        box = page.locator("#c").bounding_box()
        page.mouse.move(box["x"] + box["width"] * 0.67, box["y"] + box["height"] * 0.55)
        page.mouse.click(box["x"] + box["width"] * 0.67, box["y"] + box["height"] * 0.55)
        page.wait_for_timeout(1500)
        page.keyboard.press("q")
        page.wait_for_timeout(500)
        page.screenshot(path=os.path.join(OUT, "shot_solo.png"))
        info = page.inner_text("#info")
        print("solo info:", info)
        b.close()
    srv.shutdown()
    print("\n".join(logs) if logs else "(no console messages)")

if __name__ == "__main__":
    main()
