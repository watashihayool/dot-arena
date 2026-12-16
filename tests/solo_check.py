#!/usr/bin/env python3
"""연습장 모드 검증: 캐릭터 3종 각각 클릭 이동·더미 클릭 자동 평타·Q/W/E/R·
캔버스 안 네모난 스킬 쿨타임 칸(원본 hudDraw)·PC에서 HTML 슬롯 숨김/터치에서 노출·더미 초기화"""
import functools, http.server, os, socketserver, sys, threading
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/workspace/.pw')
os.environ['LD_LIBRARY_PATH'] = '/workspace/.libs/usr/lib/x86_64-linux-gnu:' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests')
W, H = 320, 180
SLOT_Y = H - 26
GOLD = [255, 209, 102]
GREY = [85, 104, 124]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def canvas_px(page, x, y, canvas_id='c'):
    return page.evaluate(
        """([id,x,y]) => {
          const g = document.getElementById(id).getContext('2d');
          const d = g.getImageData(x, y, 1, 1).data;
          return [d[0], d[1], d[2]];
        }""",
        [canvas_id, x, y],
    )


def main():
    handler = functools.partial(Quiet, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(('127.0.0.1', 0), handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    errors, checks = [], []

    def check(cond, name):
        checks.append(bool(cond))
        print(('PASS' if cond else 'FAIL'), '-', name)

    with sync_playwright() as p:
        b = p.chromium.launch(args=['--disable-dev-shm-usage'])
        page = b.new_page(viewport={'width': 900, 'height': 950})
        page.on('console', lambda m: errors.append(f'[{m.type}] {m.text}') if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(f'[pageerror] {e}'))
        page.goto(f'http://127.0.0.1:{port}/index.html')
        page.wait_for_selector('[data-act="login"]', timeout=15000)

        # 캐릭터 화면에서 3종 카드 확인
        page.click('#bchar')
        page.wait_for_timeout(300)
        n_cards = page.locator('#cards .card').count()
        check(n_cards == 3, f'캐릭터 카드 3종 표시 ({n_cards})')
        page.screenshot(path=os.path.join(OUT, 'shot_chars.png'))

        names = ['검사', '마법사', '궁수']
        for idx in range(3):
            if page.locator('#chars.on').count() == 0:
                page.click('#bchar')
                page.wait_for_timeout(200)
            page.locator('#cards .card').nth(idx).click()
            page.wait_for_timeout(150)
            sel = page.evaluate('() => window.__dotArena.app.sel')
            check(sel == idx, f'{names[idx]} 선택 반영')
            page.click('#bback')
            page.click('#bplay')
            page.wait_for_timeout(400)
            check(page.locator('#play.on').count() == 1, f'{names[idx]}: 연습장 진입')

            # 캔버스 안 네모난 스킬 칸 5개 (원본 hudDraw)
            disp = page.evaluate("() => getComputedStyle(document.getElementById('hud')).display")
            check(disp == 'none', f'{names[idx]}: PC에서는 캔버스 아래 HTML 슬롯 숨김(display={disp})')
            ready = all(canvas_px(page, 6 + i * 24, SLOT_Y) == GOLD for i in range(5))
            square = (canvas_px(page, 25, SLOT_Y + 19) == GOLD
                      and canvas_px(page, 6 + 20, SLOT_Y) != GOLD
                      and canvas_px(page, 6, SLOT_Y + 20) != GOLD
                      and canvas_px(page, 6 + 5 * 24, SLOT_Y) != GOLD)
            check(ready and square, f'{names[idx]}: 캔버스 안 20×20 네모난 스킬 칸 5개(노란 테두리)')

            box = page.locator('#c').bounding_box()

            def pt(cx, cy):
                return (box['x'] + cx / W * box['width'], box['y'] + cy / H * box['height'])

            # 1) 클릭 이동: 빈 바닥 (40, 140) 클릭 → 캐릭터 이동 + 초록 링
            p0 = page.evaluate('() => { const f = window.__dotArena.app.solo.f; return [f.x, f.y]; }')
            page.mouse.click(*pt(40, 140))
            page.wait_for_timeout(200)
            ring = page.evaluate('() => { const m = window.__dotArena.app.solo.world.mk; return m ? [m.x, m.y, m.t, m.c] : null; }')
            check(bool(ring) and ring[3] == '#7dff8a' and ring[2] > 0,
                  f'{names[idx]}: 클릭 이동 초록 링 (mk={ring})')
            if idx == 0:
                page.screenshot(path=os.path.join(OUT, 'shot_solo_ring.png'))
            page.wait_for_timeout(900)
            p1 = page.evaluate('() => { const f = window.__dotArena.app.solo.f; return [f.x, f.y]; }')
            moved = ((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2) ** 0.5
            check(moved > 15, f'{names[idx]}: 클릭 이동 ({p0[0]:.0f},{p0[1]:.0f})→({p1[0]:.0f},{p1[1]:.0f})')

            # 2) Q W E R 키보드 스킬: 각각 쿨다운/이펙트 발생
            mouse = pt(215, 104)
            page.mouse.move(*mouse)
            for k in ['q', 'w', 'e', 'r']:
                page.keyboard.press(k)
                page.wait_for_timeout(120)
                cd = page.evaluate('(k) => window.__dotArena.app.solo.f.cd[k] || 0', k)
                e_len = page.evaluate('() => window.__dotArena.app.solo.world.E.length')
                check(cd > 0 or e_len > 0, f'{names[idx]}: {k.upper()} 스킬 발동 (cd={cd}, fx={e_len})')
                page.wait_for_timeout(60)
            # 쿨타임 중인 칸은 캔버스에서 회색 테두리로 그려진다
            check(canvas_px(page, 6 + 24, SLOT_Y) == GREY or canvas_px(page, 6, SLOT_Y) == GREY,
                  f'{names[idx]}: 캔버스 스킬 칸 쿨타임 표시')

            # 대기 후 스킬 쿨다운 회복 여유
            page.click('#breset')
            page.wait_for_timeout(200)
            check(page.inner_text('#info').startswith('총 피해 0'), f'{names[idx]}: 더미 초기화')

            # 3) 더미 클릭 → 접근 후 자동 평타 + 허수아비 빨간 테두리
            page.mouse.click(*pt(215, 100))
            page.wait_for_timeout(3200)
            info = page.inner_text('#info')
            total = page.evaluate('() => window.__dotArena.app.solo.world.total')
            check(total > 0, f'{names[idx]}: 더미 자동 평타 피해 누적 ({info})')
            red = page.evaluate(
                """() => {
                  const g = document.getElementById('c').getContext('2d');
                  const d = g.getImageData(0, 0, 320, 180).data;
                  let n = 0;
                  for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i+1] === 59 && d[i+2] === 59) n++;
                  return n;
                }""")
            check(red > 40, f'{names[idx]}: 타겟된 허수아비 빨간 테두리 픽셀 {red}')

            # 4) 터치 기기에서는 캔버스 아래 HTML 슬롯이 보이고, 눌러서 스킬 발동
            page.click('#breset')
            page.wait_for_timeout(100)
            page.evaluate("() => document.body.classList.add('touch')")
            page.wait_for_timeout(100)
            check(page.evaluate("() => getComputedStyle(document.getElementById('hud')).display") == 'flex',
                  f'{names[idx]}: 터치 기기에서는 HTML 슬롯 노출')
            check(page.locator('#hud .slot').count() == 5, f'{names[idx]}: 터치 슬롯 5개')
            page.locator('#hud .slot').nth(1).click()
            page.wait_for_timeout(150)
            qcd = page.evaluate('() => window.__dotArena.app.solo.f.cd.q || 0')
            check(qcd > 0, f'{names[idx]}: 터치 슬롯 Q 발동 (cd={qcd})')
            page.evaluate("() => document.body.classList.remove('touch')")

            if idx == 0:
                page.click('#breset')
                page.wait_for_timeout(150)
                page.mouse.click(*pt(215, 100))
                page.wait_for_timeout(2500)
                page.keyboard.press('q')
                page.wait_for_timeout(300)
                page.screenshot(path=os.path.join(OUT, 'shot_solo.png'))
            page.click('#bmenu')
            page.wait_for_timeout(200)

        b.close()
    httpd.shutdown()
    print('\n콘솔/페이지 에러:', errors if errors else '0건')
    passed = sum(1 for c in checks if c)
    print(f'연습장 검증: {passed}/{len(checks)} 통과')
    sys.exit(0 if passed == len(checks) and not errors else 1)


if __name__ == '__main__':
    main()
