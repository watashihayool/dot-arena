"""스프라이트 확대 시트 (디자인 확인용)"""
import functools, http.server, os, socketserver, threading
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', '/workspace/.pw')
os.environ['LD_LIBRARY_PATH'] = '/workspace/.libs/usr/lib/x86_64-linux-gnu:' + os.environ.get('LD_LIBRARY_PATH', '')
from playwright.sync_api import sync_playwright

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
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--disable-dev-shm-usage'])
        page = b.new_page(viewport={'width': 1200, 'height': 620})
        page.goto(f'http://127.0.0.1:{port}/index.html')
        page.wait_for_timeout(1500)
        page.evaluate("""async () => {
          const sp = await import('./src/sprites.js');
          const { CH } = await import('./src/characters.js');
          const cv = document.createElement('canvas');
          cv.width = 1200; cv.height = 640; cv.id = 'sheet';
          Object.assign(cv.style, {position:'fixed', left:0, top:0, zIndex:9999, background:'#243240', imageRendering:'pixelated'});
          document.body.appendChild(cv);
          const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
          const S = 3;
          CH.forEach((ch, i) => {
            const y0 = 16 + i * 205;
            g.fillStyle = '#ffd166'; g.font = '22px sans-serif'; g.fillText(ch.n, 12, y0 + 18);
            const poses = [
              {ang: -0.5, swing: 0, bob: 0},
              {ang: -0.5, swing: 0, bob: -1},
              {ang: 0, swing: 12, bob: 0},
              {ang: Math.PI, swing: 12, bob: 0},
              {ang: 0, swing: 12, white: true},
              {ang: 0, swing: 0, dead: true},
            ];
            poses.forEach((p, j) => {
              const tmp = document.createElement('canvas'); tmp.width = 72; tmp.height = 56;
              const c = tmp.getContext('2d'); c.imageSmoothingEnabled = false;
              sp.spr(c, ch, 34, 30, p.ang, p.swing, p.bob, {white: p.white, dead: p.dead, shadow: true});
              g.drawImage(tmp, 90 + j * 180, y0, tmp.width * S, tmp.height * S);
            });
          });
        }""")
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(OUT, 'shot_sprites.png'))
        b.close()
    httpd.shutdown()

if __name__ == '__main__':
    main()
