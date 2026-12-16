#!/usr/bin/env python3
"""단위 테스트 페이지(tests/unit.html)를 헤드리스 브라우저로 실행하고 결과를 출력한다."""
import functools, http.server, json, os, socketserver, sys, threading

os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/workspace/.pw')
os.environ['LD_LIBRARY_PATH'] = '/workspace/.libs/usr/lib/x86_64-linux-gnu:' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def main():
    handler = functools.partial(Quiet, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(('127.0.0.1', 0), handler)
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    ok = False
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--disable-dev-shm-usage'])
        page = browser.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.on('console', lambda m: errs.append(f'[{m.type}] {m.text}') if m.type == 'error' else None)
        page.goto(f'http://127.0.0.1:{port}/tests/unit.html')
        try:
            page.wait_for_function('window.__testResults !== undefined', timeout=30000)
            res = page.evaluate('window.__testResults')
            print(f"[unit] {res['passed']}/{res['total']} 통과")
            for r in res['results']:
                print(('PASS' if r['ok'] else 'FAIL'), '-', r['name'])
                if not r['ok']:
                    print('   ', (r.get('err') or '').split('\n')[0])
            ok = res['passed'] == res['total'] and res['total'] > 0
        except Exception as e:
            print('[unit] 실행 실패:', e)
        if errs:
            print('[console/page errors]', *errs, sep='\n')
        browser.close()
    httpd.shutdown()
    sys.exit(0 if ok else 1)

if __name__ == '__main__':
    main()
