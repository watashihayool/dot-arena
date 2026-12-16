#!/usr/bin/env python3
"""미리보기 스크린샷 생성: 시작 화면 + 캐릭터 선택 + (있으면) 1대1 전투 → work/dot-arena-preview.png"""
import functools, http.server, os, socketserver, threading
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/workspace/.pw')
os.environ['LD_LIBRARY_PATH'] = '/workspace/.libs/usr/lib/x86_64-linux-gnu:' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TESTS = os.path.join(ROOT, 'tests')
WORK = os.path.dirname(ROOT)  # /workspace/work

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def main():
    handler = functools.partial(Quiet, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(('127.0.0.1', 0), handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    imgs = []
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--disable-dev-shm-usage'])
        page = b.new_page(viewport={'width': 900, 'height': 780}, device_scale_factor=1)
        page.goto(f'http://127.0.0.1:{port}/index.html')
        page.wait_for_selector('[data-act="login"]', timeout=15000)
        page.wait_for_timeout(600)
        page.locator('#menu').screenshot(path=os.path.join(TESTS, 'shot_menu.png'))
        page.click('#bchar')
        page.wait_for_timeout(400)
        page.mouse.move(5, 5)
        page.wait_for_timeout(150)
        page.locator('#chars').screenshot(path=os.path.join(TESTS, 'shot_chars.png'))
        # 캐릭터별 선택 상태도 한 장 (마법사)
        page.locator('#cards .card').nth(1).click()
        page.wait_for_timeout(200)
        page.locator('#chars').screenshot(path=os.path.join(TESTS, 'shot_chars_mage.png'))
        page.locator('#cards .card').nth(0).click()
        page.wait_for_timeout(150)
        b.close()
    httpd.shutdown()

    im1 = Image.open(os.path.join(TESTS, 'shot_menu.png')).convert('RGB')
    im2 = Image.open(os.path.join(TESTS, 'shot_chars.png')).convert('RGB')
    # 높이 맞춤
    H = max(im1.height, im2.height)
    pad = 12
    canvas = Image.new('RGB', (im1.width + im2.width + pad * 3, H + pad * 2), (18, 24, 33))
    canvas.paste(im1, (pad, pad + (H - im1.height) // 2))
    canvas.paste(im2, (pad * 2 + im1.width, pad + (H - im2.height) // 2))
    out = os.path.join(WORK, 'dot-arena-preview.png')
    canvas.save(out)
    # 개별 스크린샷도 보관
    im1.save(os.path.join(WORK, 'dot-arena-shot-menu.png'))
    im2.save(os.path.join(WORK, 'dot-arena-shot-chars.png'))
    # 1대1 스크린샷(이전 UI 테스트 산출물) 복사
    for src, dst in [('shot_duel_fight.png', 'dot-arena-shot-duel.png'), ('shot_lobby_ready.png', 'dot-arena-shot-lobby.png')]:
        sp = os.path.join(TESTS, src)
        if os.path.exists(sp):
            Image.open(sp).convert('RGB').save(os.path.join(WORK, dst))
    print('saved', out, canvas.size)

if __name__ == '__main__':
    main()
