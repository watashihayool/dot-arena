#!/usr/bin/env python3
"""1대1 UI 흐름 E2E 검증
   · 인메모리 허브를 Firebase 어댑터 자리에 주입해 실제 화면·세션 로직을 그대로 구동
   · 원본 기본 틀 회귀 검증: 클릭(좌/우) 이동 + 초록 링, 상대 클릭 타겟 + 빨간 테두리 + 자동 평타,
     캔버스 안 네모난 스킬 쿨타임 칸, Q W E R 마우스 조준 발사
"""
import functools, http.server, json, os, socketserver, sys, threading

os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/workspace/.pw')
os.environ['LD_LIBRARY_PATH'] = '/workspace/.libs/usr/lib/x86_64-linux-gnu:' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests')
W, H = 320, 180
SLOT_Y = H - 26
GOLD = [255, 209, 102]


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    handler = functools.partial(Quiet, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(('127.0.0.1', 0), handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    errors = []
    checks = []

    def check(cond, name):
        checks.append((bool(cond), name))
        print(('PASS' if cond else 'FAIL'), '-', name)

    def canvas_px(page, x, y, canvas_id='c2'):
        return page.evaluate(
            """([id,x,y]) => {
              const g = document.getElementById(id).getContext('2d');
              const d = g.getImageData(x, y, 1, 1).data;
              return [d[0], d[1], d[2]];
            }""",
            [canvas_id, x, y],
        )

    def count_red(page):
        return page.evaluate(
            """() => {
              const g = document.getElementById('c2').getContext('2d');
              const d = g.getImageData(0, 0, 320, 180).data;
              let n = 0;
              for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i+1] === 59 && d[i+2] === 59) n++;
              return n;
            }""")

    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--disable-dev-shm-usage'])
        page = browser.new_page(viewport={'width': 900, 'height': 950})
        page.on('console', lambda m: errors.append(f'[{m.type}] {m.text}') if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(f'[pageerror] {e}'))
        page.goto(f'http://127.0.0.1:{port}/index.html')
        page.wait_for_selector('[data-act="login"]', timeout=15000)
        check(True, '시작 화면 로드 + Google 로그인 버튼 표시(Firebase SDK 로드)')
        real_fb = page.evaluate("""() => {
          const fb = window.__dotArena.app.fb;
          return { has: !!(fb && fb.signInGoogle), allowAny: fb && fb.isEmailAllowed('someone@gmail.com'), deny: fb && fb.isEmailAllowed('') };
        }""")
        check(real_fb['has'], 'Firebase Auth 모듈 초기화됨(로그인·로그아웃 함수 존재)')
        check(real_fb['allowAny'] is True, 'ALLOWED_DOMAIN=null 기본값: 일반 Google 계정 허용')

        # 인메모리 허브를 어댑터로 주입 (가짜 시계를 실시간처럼 진행)
        page.evaluate("""async () => {
          const m = await import('./src/net/memory.js');
          const hub = m.createMemoryHub();
          window.__hub = hub;
          window.__clockTimer = setInterval(() => hub.clock.advance(50), 50);
          const app = window.__dotArena.app;
          app.fb = { createFirebaseAdapter: () => hub.adapterFor('host'), signOutUser: async () => {} };
          app.fbState = 'ready';
          app.user = { uid: 'host1', displayName: '호스트', email: 'host@test.dev', photoURL: '' };
          window.__dotArena.renderAuth();
          window.__dotArena.show('duel');
        }""")
        page.wait_for_timeout(200)
        check('호스트' in page.locator('#menu .authbox').inner_text() and '로그아웃' in page.locator('#menu .authbox').inner_text(), '로그인 상태 UI(이름·이메일·로그아웃) 표시')
        check('host@test.dev' in page.locator('#duel .authbox').inner_text(), '1대1 화면에도 로그인 상태 표시')
        page.screenshot(path=os.path.join(OUT, 'shot_duel_entry.png'))
        check(page.locator('#bcreate').is_visible(), '1대1 대전 입장 화면 표시')

        # 잘못된 코드 / 없는 방
        page.fill('#code', 'abc')
        page.click('#bjoin')
        page.wait_for_timeout(100)
        check('6자리' in page.inner_text('#duelmsg'), '잘못된 방 코드 안내')
        page.fill('#code', 'ZZZZZZ')
        page.click('#bjoin')
        page.wait_for_timeout(300)
        check('찾을 수 없습니다' in page.inner_text('#duelmsg'), '없는 방 코드 안내: ' + page.inner_text('#duelmsg'))

        # 방 만들기
        page.fill('#nick', '호스트')
        page.click('#bcreate')
        page.wait_for_selector('#lobby.on', timeout=5000)
        code = page.inner_text('#lobbycode')
        root = page.evaluate("() => window.__dotArena.app.session.root")
        check(len(code) == 6 and code.isalnum(), f'방 코드 6자리 표시: {code}')
        check('호스트' in page.inner_text('#pc0') and '검사' in page.inner_text('#pc0'), '방장 카드 표시')
        check('상대를 기다리는' in page.inner_text('#pc1'), '도전자 자리 대기 표시')
        page.click('#bcopy')
        page.wait_for_timeout(150)
        toast = page.inner_text('#toast') if page.locator('#toast.on').count() else ''
        check(code in toast, f'방 코드 복사 버튼 → 코드 포함 안내: {toast!r}')
        page.mouse.move(5, 5)
        page.screenshot(path=os.path.join(OUT, 'shot_lobby_empty.png'))

        # 게스트 입장 시뮬레이션
        page.evaluate("""async (root) => {
          const hub = window.__hub;
          const g = hub.adapterFor('guest');
          await g.update(root + '/lobby/guest1', { uid: 'guest1', name: '친구', charIndex: 2, ready: false, rematch: false, online: true, joinedAt: hub.clock.now() });
        }""", root)
        page.wait_for_timeout(200)
        check('친구' in page.inner_text('#pc1') and '궁수' in page.inner_text('#pc1'), '게스트 닉네임·직업 실시간 표시')
        check(page.is_disabled('#bstart'), '게스트 준비 전 시작 버튼 비활성')
        page.click('#bready')
        page.wait_for_timeout(150)
        check(page.is_disabled('#bstart'), '게스트만 준비: 시작 비활성')
        page.evaluate("""async (root) => { await window.__hub.adapterFor('guest').update(root + '/lobby/guest1', { ready: true }); }""", root)
        page.wait_for_timeout(200)
        check(not page.is_disabled('#bstart'), '양쪽 준비 완료 → 시작 버튼 활성')
        check('모두 준비 완료' in page.inner_text('#lobbymsg'), '시작 안내 문구: ' + page.inner_text('#lobbymsg'))
        page.screenshot(path=os.path.join(OUT, 'shot_lobby_ready.png'))

        # 시작 → 카운트다운 → 전투
        page.click('#bstart')
        page.wait_for_selector('#duelplay.on', timeout=3000)
        page.wait_for_timeout(500)
        check(page.locator('#cdoverlay').evaluate("el => el.classList.contains('on')"), '카운트다운 오버레이 표시: ' + page.inner_text('#cdoverlay'))
        page.screenshot(path=os.path.join(OUT, 'shot_duel_countdown.png'))
        page.wait_for_function("() => window.__dotArena.app.session.meta.state === 'fighting'", timeout=8000)
        page.wait_for_timeout(400)
        check(page.inner_text('#hpname0') == '호스트' and page.inner_text('#hpname1') == '친구', 'HP HUD 닉네임 표시')
        check(page.inner_text('#hpchar0') == '검사' and page.inner_text('#hpchar1') == '궁수', 'HP HUD 직업 표시')

        # 1대1도 원본 기본 틀: 캔버스 안 네모난 스킬 칸 5개 + 캔버스 아래 HTML 슬롯은 숨김
        disp = page.evaluate("() => getComputedStyle(document.getElementById('hud2')).display")
        check(disp == 'none', f'PC에서 캔버스 아래 HTML 스킬 슬롯 숨김(display={disp})')
        ready5 = all(canvas_px(page, 6 + i * 24, SLOT_Y) == GOLD for i in range(5))
        square = (canvas_px(page, 25, SLOT_Y + 19) == GOLD
                  and canvas_px(page, 26, SLOT_Y) != GOLD
                  and canvas_px(page, 6, SLOT_Y + 20) != GOLD)
        check(ready5 and square, '1대1 캔버스 안 20×20 네모난 스킬 칸 5개(노란 테두리)')

        box = page.locator('#c2').bounding_box()

        def pt(cx, cy):
            return (box['x'] + cx / W * box['width'], box['y'] + cy / H * box['height'])

        # ── 클릭(좌/우 모두) 이동 + 초록 링 ──
        x0 = page.evaluate("() => window.__dotArena.app.session.world.fighters[0].x")
        page.mouse.click(*pt(120, 140))
        ring = page.evaluate("() => { const m = window.__dotArena.app.session.world.mk; return m ? [m.x, m.y, m.t, m.c] : null; }")
        check(bool(ring) and ring[3] == '#7dff8a' and ring[2] > 0, f'클릭 이동 초록 링 표시 (mk={ring})')
        page.screenshot(path=os.path.join(OUT, 'shot_duel_ring.png'))
        page.wait_for_timeout(900)
        x1 = page.evaluate("() => window.__dotArena.app.session.world.fighters[0].x")
        check(x1 > x0 + 20, f'클릭 지점으로 이동 ({x0:.1f} → {x1:.1f})')
        # 우클릭도 같은 방식으로 이동
        page.mouse.click(*pt(90, 110), button='right')
        page.wait_for_timeout(500)
        x2 = page.evaluate("() => window.__dotArena.app.session.world.fighters[0].x")
        check(x2 < x1 - 10, f'우클릭도 이동 ({x1:.1f} → {x2:.1f})')

        # ── Q W E R 마우스 조준 발사 ──
        page.mouse.move(*pt(254, 112))
        page.keyboard.press('q')
        page.wait_for_timeout(150)
        qcd = page.evaluate("() => window.__dotArena.app.session.world.fighters[0].cd.q || 0")
        check(qcd > 0, f'Q 스킬 발동·쿨다운 (cd={qcd})')
        check(canvas_px(page, 30, SLOT_Y) == [85, 104, 124], '캔버스 스킬 칸 쿨타임 표시')

        # ── 게스트 클릭 이동·타겟 → 방장 시뮬레이션에 반영 ──
        gx0 = page.evaluate("() => window.__dotArena.app.session.world.fighters[1].x")
        page.evaluate("""async (root) => {
          await window.__hub.adapterFor('guest').update(root + '/input/guest1', { gx: 200, gy: 112, tg: 0, ax: 66, ay: 112, cs: 0, at: window.__hub.clock.now() });
        }""", root)
        page.wait_for_timeout(700)
        gx1 = page.evaluate("() => window.__dotArena.app.session.world.fighters[1].x")
        check(gx1 < gx0 - 15, f'게스트 클릭 이동 반영 ({gx0:.1f} → {gx1:.1f})')

        page.evaluate("() => { window.__dotArena.app.session.world.fighters[0].hp = 1000; }")
        page.evaluate("""async (root) => {
          const w = window.__dotArena.app.session.world;
          await window.__hub.adapterFor('guest').update(root + '/input/guest1', { gx: null, gy: null, tg: 1, ax: w.fighters[0].x, ay: w.fighters[0].y, cs: 0, at: window.__hub.clock.now() });
        }""", root)
        page.wait_for_timeout(1200)
        st = page.evaluate("""() => { const w = window.__dotArena.app.session.world; return { tg: w.fighters[1].tg, hp: w.fighters[0].hp }; }""")
        check(st['tg'] is True, '게스트 타겟(tg) 반영')
        check(st['hp'] < 1000, f"게스트 자동 평타로 방장 피격 (hp={st['hp']})")
        check(page.inner_text('#hpnum0') != '1000 / 1000', 'HP 바 UI 갱신: ' + page.inner_text('#hpnum0'))

        # ── 상대 클릭 → 빨간 테두리 + 자동 접근 + 자동 평타 ──
        hp_before = page.evaluate("() => window.__dotArena.app.session.world.fighters[1].hp")
        enemy = page.evaluate("() => { const f = window.__dotArena.app.session.world.fighters[1]; return [f.x, f.y]; }")
        page.mouse.click(*pt(enemy[0], enemy[1] - 8))
        page.wait_for_timeout(250)
        tg_state = page.evaluate("""() => ({
          app: window.__dotArena.app.duelTg,
          f0: window.__dotArena.app.session.world.fighters[0].tg,
        })""")
        check(tg_state['app'] is True and tg_state['f0'] is True, '상대 클릭 → 타겟 고정')
        red = count_red(page)
        check(red > 40, f'상대 도트 외곽 빨간 테두리 픽셀 {red}')
        page.wait_for_timeout(2500)
        hp_after = page.evaluate("() => window.__dotArena.app.session.world.fighters[1].hp")
        d = page.evaluate("""() => { const w = window.__dotArena.app.session.world; return Math.hypot(w.fighters[1].x - w.fighters[0].x, w.fighters[1].y - w.fighters[0].y); }""")
        check(hp_after < hp_before, f'자동 평타 피해 ({hp_before} → {hp_after})')
        check(d <= 50, f'평타 사거리까지 자동 접근 (거리 {d:.1f})')
        page.screenshot(path=os.path.join(OUT, 'shot_duel_fight.png'))

        # ── KO ──
        page.evaluate("""() => {
          const w = window.__dotArena.app.session.world;
          w.fighters[0].x = 230; w.fighters[0].y = 112;
          w.fighters[1].x = 252; w.fighters[1].y = 112; w.fighters[1].hp = 5;
          w.fighters[0].cd = {};
        }""")
        page.wait_for_timeout(700)
        check(page.evaluate("() => window.__dotArena.app.session.world.over"), '타겟 자동 평타로 게스트 KO')
        check(page.locator('#kooverlay').evaluate("el => el.classList.contains('on')"), 'K.O. 오버레이 표시')
        page.screenshot(path=os.path.join(OUT, 'shot_duel_ko.png'))
        page.wait_for_function("() => window.__dotArena.app.session.meta.state === 'finished'", timeout=5000)
        page.wait_for_timeout(200)
        check(page.locator('#resultbox').evaluate("el => el.classList.contains('on')"), '결과 화면 표시')
        check(page.inner_text('#resulttitle') == '승리!', '승리 결과 타이틀: ' + page.inner_text('#resulttitle'))
        page.screenshot(path=os.path.join(OUT, 'shot_duel_result.png'))

        # 다시 싸우기 → 상대도 투표 → 2라운드 카운트다운
        page.click('#brematch')
        page.wait_for_timeout(150)
        check(page.is_disabled('#brematch') and '기다리는' in page.inner_text('#brematch'), '재대결 대기 상태 표시')
        page.evaluate("""async (root) => { await window.__hub.adapterFor('guest').update(root + '/lobby/guest1', { rematch: true }); }""", root)
        page.wait_for_timeout(300)
        check(page.evaluate("() => window.__dotArena.app.session.meta.state") == 'countdown', '양쪽 다시 싸우기 → 새 라운드 카운트다운')
        check(page.inner_text('#roundbox') == 'ROUND 2', 'ROUND 2 표시: ' + page.inner_text('#roundbox'))
        check(not page.locator('#resultbox').evaluate("el => el.classList.contains('on')"), '결과 화면 닫힘')
        page.wait_for_function("() => window.__dotArena.app.session.meta.state === 'fighting'", timeout=8000)
        hp = page.evaluate("() => { const w = window.__dotArena.app.session.world; return [w.fighters[0].hp, w.fighters[1].hp]; }")
        check(hp == [1000, 1000], f'2라운드 HP 초기화: {hp}')
        check(page.evaluate("() => window.__dotArena.app.duelTg") is False, '새 라운드에서 타겟 초기화')

        # 상대 나가기 → 로비 복귀
        page.evaluate("""async (root) => { await window.__hub.adapterFor('guest').remove(root + '/lobby/guest1'); }""", root)
        page.wait_for_timeout(400)
        check(page.locator('#lobby.on').count() == 1, '상대 이탈 → 대기실 복귀')
        check('나갔습니다' in page.inner_text('#lobbymsg'), '이탈 안내 문구: ' + page.inner_text('#lobbymsg'))

        # 방장 나가기 → 방 삭제(전체 null) + 입장 화면 복귀
        page.click('#bleave')
        page.wait_for_timeout(250)
        check(page.locator('#duel.on').count() == 1, '방장 나가기 → 1대1 입장 화면 복귀')
        check(page.evaluate("(root) => window.__hub.get(root)", root) is None, '방장 나가기 → 방 노드 삭제')
        check('닫았습니다' in page.inner_text('#duelmsg'), '방 닫힘 안내: ' + page.inner_text('#duelmsg'))

        browser.close()
    httpd.shutdown()
    print('\n콘솔/페이지 에러:', errors if errors else '0건')
    passed = sum(1 for ok, _ in checks if ok)
    print(f'UI 흐름: {passed}/{len(checks)} 통과')
    sys.exit(0 if passed == len(checks) and not errors else 1)


if __name__ == '__main__':
    main()
