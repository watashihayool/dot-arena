#!/usr/bin/env python3
"""배포된 라이브 사이트(GitHub Pages) 검증: 콘솔 에러 0건 + 원본 틀(클릭 이동·타겟·캔버스 스킬 칸) 확인
   사용법: python3 tests/live_check.py [URL]
"""
import os
import sys

os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/workspace/.pw')
os.environ['LD_LIBRARY_PATH'] = '/workspace/.libs/usr/lib/x86_64-linux-gnu:' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright  # noqa: E402

URL = sys.argv[1] if len(sys.argv) > 1 else 'https://watashihayool.github.io/dot-arena/'
SHOTS = os.environ.get('LIVE_SHOTS', os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'tests'))
W, H = 320, 180
errs, nets, checks = [], [], []


def check(cond, name):
    checks.append(bool(cond))
    print(('PASS' if cond else 'FAIL'), '-', name)


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--disable-dev-shm-usage'])
        page = b.new_page(viewport={'width': 1100, 'height': 900})
        page.on('console', lambda m: errs.append(f'[{m.type}] {m.text}') if m.type == 'error' else None)
        page.on('pageerror', lambda e: errs.append(f'[pageerror] {e}'))
        page.on('response', lambda r: nets.append((r.status, r.url)) if r.status >= 400 else None)
        r = page.goto(URL, wait_until='load')
        check(r.status == 200, f'HTTP {r.status} · title={page.title()!r}')
        page.wait_for_selector('[data-act="login"]', timeout=25000)
        check('Google 로그인' in page.inner_text('[data-act="login"]'), 'Google 로그인 버튼 표시(Firebase Auth 초기화)')
        hint = page.inner_text('#play .hint')
        check('상대를 클릭하면' in hint, '배포된 안내 문구가 원본 틀: ' + hint)

        page.click('#bplay')
        page.wait_for_timeout(700)
        cv = page.evaluate("""() => {
          const g = document.getElementById('c').getContext('2d');
          const px = (x, y) => { const d = g.getImageData(x, y, 1, 1).data; return [d[0], d[1], d[2]]; };
          const gold = []; for (let i = 0; i < 5; i++) gold.push(px(6 + i * 24, 154));
          return { gold, disp: getComputedStyle(document.getElementById('hud')).display };
        }""")
        check(cv['disp'] == 'none', 'PC에서 캔버스 아래 HTML 스킬 카드 숨김')
        check(all(x == [255, 209, 102] for x in cv['gold']), f"캔버스 안 네모난 스킬 칸 5개: {cv['gold']}")

        box = page.locator('#c').bounding_box()

        def pt(cx, cy):
            return (box['x'] + cx / W * box['width'], box['y'] + cy / H * box['height'])

        x0 = page.evaluate('() => window.__dotArena.app.solo.f.x')
        page.mouse.click(*pt(60, 130))
        page.wait_for_timeout(120)
        mk = page.evaluate('() => { const m = window.__dotArena.app.solo.world.mk; return m && [m.x, m.y, m.t, m.c]; }')
        check(bool(mk) and mk[3] == '#7dff8a', f'클릭 이동 초록 링 {mk}')
        page.screenshot(path=os.path.join(SHOTS, 'live_solo_ring.png'))
        page.wait_for_timeout(900)
        x1 = page.evaluate('() => window.__dotArena.app.solo.f.x')
        check(abs(x1 - x0) > 15, f'클릭 이동 동작 ({x0:.1f}→{x1:.1f})')

        page.mouse.click(*pt(215, 100))
        page.wait_for_timeout(2600)
        st = page.evaluate("""() => {
          const g = document.getElementById('c').getContext('2d');
          const d = g.getImageData(0, 0, 320, 180).data; let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i+1] === 59 && d[i+2] === 59) n++;
          return { red: n, total: window.__dotArena.app.solo.world.total, tg: window.__dotArena.app.solo.f.tg };
        }""")
        check(st['tg'] and st['red'] > 40, f"허수아비 타겟 빨간 테두리 픽셀 {st['red']}")
        check(st['total'] > 0, f"자동 평타 누적 피해 {st['total']}")
        page.mouse.move(*pt(215, 104))
        page.keyboard.press('q')
        page.wait_for_timeout(200)
        qcd = page.evaluate('() => window.__dotArena.app.solo.f.cd.q || 0')
        check(qcd > 0, f'Q 스킬 발동 cd={qcd}')
        page.screenshot(path=os.path.join(SHOTS, 'live_solo.png'))
        b.close()
    print('\n4xx/5xx:', nets if nets else '0건')
    print('콘솔/페이지 에러:', errs if errs else '0건')
    ok = sum(1 for c in checks if c)
    print(f'라이브 검증: {ok}/{len(checks)} 통과')
    sys.exit(0 if ok == len(checks) and not errs else 1)


if __name__ == '__main__':
    main()
