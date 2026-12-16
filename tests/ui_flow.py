#!/usr/bin/env python3
"""1대1 UI 흐름 E2E 검증 (인메모리 허브를 Firebase 어댑터 자리에 주입해 실제 화면·세션 로직을 그대로 구동)"""
import functools, http.server, json, os, socketserver, sys, threading

os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/workspace/.pw')
os.environ['LD_LIBRARY_PATH'] = '/workspace/.libs/usr/lib/x86_64-linux-gnu:' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests')

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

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

        # 방장 이동 (방향키 왼쪽)
        x0 = page.evaluate("() => window.__dotArena.app.session.world.fighters[0].x")
        page.keyboard.down('ArrowLeft')
        page.wait_for_timeout(350)
        page.keyboard.up('ArrowLeft')
        x1 = page.evaluate("() => window.__dotArena.app.session.world.fighters[0].x")
        check(x1 < x0 - 3, f'방향키 이동 반영 ({x0:.1f} → {x1:.1f})')

        # 게스트 입력(이동·스킬) 시뮬레이션: 왼쪽으로 이동 후 방장에게 삼연사
        page.evaluate("""async (root) => {
          const hub = window.__hub; const g = hub.adapterFor('guest');
          // aim at host
          const hostPos = window.__dotArena.app.session.world.fighters[0];
          await g.update(root + '/input/guest1', { k: 4, ax: hostPos.x, ay: hostPos.y, cs: 1, ck: 'q', cax: hostPos.x, cay: hostPos.y, at: hub.clock.now() });
          await g.update(root + '/input/guest1', { k: 0, ax: hostPos.x, ay: hostPos.y, cs: 1, at: hub.clock.now() });
        }""", root)
        page.wait_for_timeout(900)
        gstate = page.evaluate("""() => {
          const w = window.__dotArena.app.session.world;
          const snap = window.__hub.get(window.__dotArena.app.session.root + '/state');
          return { hostHp: w.fighters[0].hp, guestCdQ: w.fighters[1].cd.q, snapLen: snap ? snap.length : 0, proj: w.E.length };
        }""")
        check(gstate['snapLen'] > 50, f"스냅샷 기록됨 ({gstate['snapLen']} bytes)")
        check(gstate['guestCdQ'] > 0, f"게스트 스킬 Q 처리됨 (cd={gstate['guestCdQ']})")
        check(gstate['hostHp'] < 1000, f"게스트 삼연사 피격 반영 (hostHp={gstate['hostHp']})")
        check(page.inner_text('#hpnum0') != '1000 / 1000', 'HP 바 UI 갱신: ' + page.inner_text('#hpnum0'))
        page.screenshot(path=os.path.join(OUT, 'shot_duel_fight.png'))

        # 방장 평타(Space) → 잠시 후 게스트 HP 감소 확인용으로 게스트를 가까이·약하게
        page.evaluate("""() => {
          const w = window.__dotArena.app.session.world;
          w.fighters[0].x = 230; w.fighters[0].y = 112;
          w.fighters[1].x = 252; w.fighters[1].y = 112; w.fighters[1].hp = 5;
          w.fighters[0].cd = {};
        }""")
        page.keyboard.press('Space')
        page.wait_for_timeout(400)
        check(page.evaluate("() => window.__dotArena.app.session.world.over"), '평타로 게스트 KO')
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
