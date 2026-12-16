/**
 * src/render.js — 배경·전투 장면 렌더링 (원본 도트 아레나 배경/이펙트 계승)
 *   · 캔버스(320×180) 내부 왼쪽 아래의 네모난 스킬 칸 5개 (원본 hudDraw 계승)
 *   · 타겟을 잡으면 상대 도트 외곽에 빨간 테두리 (원본 p.tg 표시)
 *   · 클릭 이동 지점에 초록 링 (원본 p.mk)
 */
import { W, H, DX, DY, cdTicks } from './sim.js';
import { CH, SKILL_KEYS } from './characters.js';
import { spr } from './sprites.js';
import { iconSet } from './icons.js';

function makeBackground() {
  const bg = document.createElement('canvas');
  bg.width = W; bg.height = H;
  const b = bg.getContext('2d');
  for (let i = 0; i < W / 16; i++) for (let j = 0; j < H / 16; j++) { b.fillStyle = (i + j) % 2 ? '#5f8279' : '#587a71'; b.fillRect(i * 16, j * 16, 16, 16); }
  b.fillStyle = '#2b3a42'; b.fillRect(0, 0, W, 30);
  b.fillStyle = '#222e35';
  for (let j = 0; j < 30; j += 10) { b.fillRect(0, j + 9, W, 1); for (let i = (j / 10 % 2) * 10; i < W; i += 20) b.fillRect(i, j, 1, 10); }
  b.fillStyle = '#0c1219'; b.fillRect(0, 30, W, 3);
  b.fillStyle = 'rgba(0,0,0,.18)'; b.fillRect(0, 33, W, 4);
  let sd = 7;
  const R = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < W / 16; i++) for (let j = 2; j < 12; j++) {
    const x = i * 16, y = j * 16;
    b.fillStyle = R() < 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.08)'; b.fillRect(x, y, 16, 16);
    b.fillStyle = 'rgba(0,0,0,.3)'; b.fillRect(x, y + 15, 16, 1); b.fillRect(x + 15, y, 1, 16);
    b.fillStyle = 'rgba(255,255,255,.15)'; b.fillRect(x, y, 16, 1); b.fillRect(x, y, 1, 16);
  }
  const sp = ['rgba(255,255,255,.13)', 'rgba(0,0,0,.16)', 'rgba(220,200,130,.12)'];
  for (let n = 0; n < 900; n++) { b.fillStyle = sp[n % 3]; b.fillRect(R() * W | 0, 34 + R() * (H - 34) | 0, 1 + (R() < 0.3), 1); }
  for (let n = 0; n < 16; n++) { const cx = R() * W, cy = 40 + R() * (H - 40); b.fillStyle = 'rgba(76,122,70,.55)'; for (let k = 0; k < 6; k++) b.fillRect(cx + R() * 6 | 0, cy + R() * 4 | 0, 1 + (R() < 0.4), 1); }
  for (let n = 0; n < 7; n++) { let x = R() * W, y = 40 + R() * (H - 40); b.fillStyle = 'rgba(18,28,28,.6)'; for (let k = 0; k < 9; k++) { b.fillRect(x | 0, y | 0, 1, 1); x += R() * 3 - 1; y += R() * 2 - 0.4; } }
  for (let j = 0; j < 3; j++) for (let i = -1; i < 17; i++) {
    const x = i * 20 + (j % 2) * 10, y = j * 10;
    b.fillStyle = R() < 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.1)'; b.fillRect(x, y, 19, 9);
    b.fillStyle = 'rgba(255,255,255,.2)'; b.fillRect(x, y, 19, 1);
    b.fillStyle = 'rgba(0,0,0,.35)'; b.fillRect(x, y + 8, 19, 1);
  }
  const gr = b.createLinearGradient(0, 30, 0, 52); gr.addColorStop(0, 'rgba(0,0,0,.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); b.fillStyle = gr; b.fillRect(0, 30, W, 22);
  for (const tx of [50, 160, 270]) {
    const r = b.createRadialGradient(tx, 14, 2, tx, 14, 70); r.addColorStop(0, 'rgba(255,180,70,.38)'); r.addColorStop(1, 'rgba(255,140,40,0)');
    b.fillStyle = r; b.fillRect(tx - 70, 0, 140, 100);
    b.fillStyle = '#5a3a22'; b.fillRect(tx - 1, 12, 3, 9); b.fillStyle = '#2a1c14'; b.fillRect(tx - 3, 10, 7, 3);
  }
  const v = b.createRadialGradient(W / 2, H / 2 + 10, 80, W / 2, H / 2 + 10, 210); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)'); b.fillStyle = v; b.fillRect(0, 0, W, H);
  return bg;
}

let _bg = null;
function bg() { if (!_bg) _bg = makeBackground(); return _bg; }

function disc(g, x, y, r, col, al, ring) {
  g.globalAlpha = al; g.fillStyle = col;
  const R = r | 0;
  for (let i = -R; i <= R; i += 2) for (let j = -R; j <= R; j += 2) {
    const d = Math.hypot(i, j);
    if (d <= r && (!ring || d > r - 3)) g.fillRect(Math.round((x + i) / 2) * 2, Math.round((y + j) / 2) * 2, 2, 2);
  }
  g.globalAlpha = 1;
}

function drawDummy(g, dum, tg) {
  const x = dum.x + (dum.sh > 0 ? (dum.x % 2 ? 2 : -2) : 0), y = dum.y, w = dum.fl > 0;
  g.globalAlpha = 0.35; g.fillStyle = '#000'; g.fillRect(x - 14, y + 19, 28, 5); g.globalAlpha = 1;
  // 타겟(p.tg) 빨간 테두리 — 원본 drawDummy 계승
  if (tg) {
    g.fillStyle = '#ff3b3b';
    [[x - 2, y - 4, 4, 22], [x - 16, y - 11, 32, 6], [x - 10, y + 17, 20, 4], [x - 7, y - 12, 14, 16], [x - 6, y - 24, 12, 12], [x - 6, y - 30, 12, 7]]
      .forEach((r) => g.fillRect(r[0] - 2, r[1] - 2, r[2] + 4, r[3] + 4));
  }
  const C = (a) => (w ? '#fff' : a);
  g.fillStyle = C('#6e7a80'); g.fillRect(x - 10, y + 17, 20, 4);
  g.fillStyle = C('#8c999f'); g.fillRect(x - 10, y + 17, 20, 1);
  g.fillStyle = C('#4d585d'); g.fillRect(x - 10, y + 20, 20, 1); g.fillRect(x - 3, y + 17, 1, 4); g.fillRect(x + 4, y + 17, 1, 4);
  g.fillStyle = C('#7a4e2a'); g.fillRect(x - 2, y - 4, 4, 22);
  g.fillStyle = C('#9a6a3a'); g.fillRect(x - 2, y - 4, 1, 22);
  g.fillStyle = C('#5a3a1e'); g.fillRect(x + 1, y - 4, 1, 22); g.fillRect(x - 1, y + 9, 2, 2);
  g.fillStyle = C('#7a4e2a'); g.fillRect(x - 14, y - 10, 28, 4);
  g.fillStyle = C('#9a6a3a'); g.fillRect(x - 14, y - 10, 28, 1);
  g.fillStyle = C('#5a3a1e'); g.fillRect(x - 14, y - 7, 28, 1);
  g.fillStyle = C('#e0c070'); g.fillRect(x - 17, y - 12, 4, 8); g.fillRect(x + 13, y - 12, 4, 8);
  g.fillStyle = C('#b8963f'); g.fillRect(x - 16, y - 6, 2, 2); g.fillRect(x + 14, y - 6, 2, 2);
  g.fillStyle = C('#c9a15a'); g.fillRect(x - 7, y - 12, 14, 16);
  g.fillStyle = C('#dcb870'); g.fillRect(x - 7, y - 12, 3, 16);
  g.fillStyle = C('#a8803f'); g.fillRect(x + 4, y - 12, 3, 16);
  g.fillStyle = C('#b78d4a'); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) g.fillRect(x - 5 + i * 3 + (j % 2), y - 11 + j * 4, 1, 1);
  g.fillStyle = C('#6b4a2a'); g.fillRect(x - 8, y - 2, 16, 2); g.fillRect(x - 1, y - 3, 3, 4);
  g.fillStyle = C('#c0392b'); g.fillRect(x - 4, y - 10, 8, 6); g.fillRect(x - 3, y - 11, 6, 8);
  g.fillStyle = C('#f4f7fb'); g.fillRect(x - 2, y - 9, 4, 4);
  g.fillStyle = C('#c0392b'); g.fillRect(x - 1, y - 8, 2, 2);
  g.fillStyle = C('#d8b868'); g.fillRect(x - 6, y - 24, 12, 12);
  g.fillStyle = C('#ebd08a'); g.fillRect(x - 6, y - 24, 3, 12);
  g.fillStyle = C('#b8963f'); g.fillRect(x + 3, y - 24, 3, 12);
  g.fillStyle = C('#6b4a2a'); g.fillRect(x - 5, y - 13, 10, 2);
  g.fillStyle = C('#e8d078'); g.fillRect(x - 6, y - 28, 2, 5); g.fillRect(x - 2, y - 30, 2, 7); g.fillRect(x + 2, y - 29, 2, 6); g.fillRect(x + 5, y - 27, 2, 4);
  g.fillStyle = '#3a2a1e'; g.fillRect(x - 4, y - 21, 3, 3); g.fillRect(x + 1, y - 21, 3, 3);
  g.fillStyle = C('#d8b868'); g.fillRect(x - 3, y - 20, 1, 1); g.fillRect(x + 2, y - 20, 1, 1);
  g.fillStyle = '#3a2a1e'; g.fillRect(x - 4, y - 16, 2, 1); g.fillRect(x - 2, y - 17, 2, 1); g.fillRect(x, y - 16, 2, 1); g.fillRect(x + 2, y - 17, 2, 1);
  g.fillStyle = C('#7a8f5a'); g.fillRect(x - 6, y + 1, 5, 3);
  g.fillStyle = '#3a2a1e'; g.fillRect(x - 6, y + 1, 1, 1); g.fillRect(x - 2, y + 3, 1, 1);
  // 더미 HP 바
  g.fillStyle = '#e8eef5'; g.fillRect(x - 17, y - 41, 34, 7);
  g.fillStyle = '#0c1219'; g.fillRect(x - 16, y - 40, 32, 5);
  g.fillStyle = '#ff5a4d'; g.fillRect(x - 16, y - 40, 32 * Math.max(0, dum.hp) / 1000, 5);
  g.fillStyle = '#ff9d8f'; g.fillRect(x - 16, y - 40, 32 * Math.max(0, dum.hp) / 1000, 2);
}

/**
 * 캔버스 안 왼쪽 아래의 네모난(20×20 정사각형) 스킬 쿨타임 칸 5개 — 원본 hudDraw() 그대로.
 * 준비되면 노란 테두리(#ffd166), 쿨타임 중엔 어두운 반투명 오버레이가 위에서 내려오고 남은 초를 보여 준다.
 */
export function drawSkillHud(g, charIndex, cds, pvp) {
  const ci = Math.max(0, Math.min(CH.length - 1, charIndex | 0));
  const ch = CH[ci];
  const icons = iconSet()[ci];
  g.textAlign = 'center';
  SKILL_KEYS.forEach((k, i) => {
    const x = 6 + i * 24, y = H - 26;
    const s = ch.sk[k];
    const cd = Math.max(0, (cds && cds[k]) || 0);
    const max = Math.max(1, cdTicks(s, k, !!pvp));
    const cooling = cd > 0;
    g.fillStyle = cooling ? '#55687c' : '#ffd166';
    g.fillRect(x, y, 20, 20);
    g.fillStyle = '#0c1219';
    g.fillRect(x + 1, y + 1, 18, 18);
    g.drawImage(icons[k], x + 2, y + 2);
    if (cooling) {
      g.fillStyle = 'rgba(8,12,18,.7)';
      g.fillRect(x + 1, y + 1, 18, Math.min(18, (18 * cd) / max));
      if (k !== 'a') {
        g.font = 'bold 8px DotGothic16, monospace';
        g.lineWidth = 2; g.strokeStyle = '#0c1219';
        const t = Math.ceil(cd / 60);
        g.strokeText(t, x + 10, y + 14);
        g.fillStyle = '#fff';
        g.fillText(t, x + 10, y + 14);
      }
    }
    g.font = '7px DotGothic16, sans-serif';
    g.fillStyle = '#ffd166';
    g.fillText(k === 'a' ? '평' : k.toUpperCase(), x + 10, y - 2);
  });
  g.textAlign = 'center';
}

/** view: World 또는 게스트 뷰 */
export function drawWorld(g, view) {
  g.drawImage(bg(), 0, 0);
  const fr = view.fr || 0;
  for (const tx of [50, 160, 270]) {
    const h = 6 + ((fr >> 3) + (tx >> 3)) % 3 * 2;
    g.fillStyle = '#ff7a1a'; g.fillRect(tx - 2, 10 - h, 5, h);
    g.fillStyle = '#ffc23d'; g.fillRect(tx - 1, 12 - h, 3, h - 2);
    g.fillStyle = '#fff3b0'; g.fillRect(tx, 8, 1, 2);
  }
  const E = view.E || [];
  for (const e of E) {
    if (e.kind === 'p') continue;
    if (e.delay > 0) {
      if (fr % 12 < 8) disc(g, e.x, e.y, e.r, e.col, 0.8, 1);
      if (e.fall) disc(g, e.x, e.y - e.delay * 4, 8, e.col, 1);
    } else if (e.kind === 'a') {
      const al = Math.min(1, e.life / 10);
      disc(g, e.x, e.y, e.r, e.col, 0.55 * al);
      disc(g, e.x, e.y, e.r * 0.6, '#fff', 0.35 * al);
      disc(g, e.x, e.y, e.r, '#fff', 0.9 * al, 1);
    } else {
      disc(g, e.x, e.y, e.r, e.col, 0.3);
      disc(g, e.x, e.y, e.r, e.col, 0.9, 1);
      g.fillStyle = '#fff';
      for (let i = 0; i < 5; i++) {
        const a = Math.random() * 6.28, d = Math.random() * e.r;
        g.fillRect(Math.round((e.x + Math.cos(a) * d) / 2) * 2, Math.round((e.y + Math.sin(a) * d) / 2) * 2, 2, e.col === '#9ee37d' ? 6 : 2);
      }
    }
  }
  if (view.mk && view.mk.t > 0) { disc(g, view.mk.x, view.mk.y, view.mk.t / 20 * 10 + 4, view.mk.c, 0.9, 1); view.mk.t--; }

  // 액터 y 정렬
  const actors = [];
  const fighters = view.fighters || [];
  if (!view.pvp && view.dummy) actors.push({ y: view.dummy.y, draw: () => drawDummy(g, view.dummy, !!(fighters[0] && fighters[0].tg)) });
  fighters.forEach((f, i) => {
    // 반대편(fighters[1-i])이 나를 타겟으로 잡았으면 빨간 테두리
    const other = fighters[1 - i];
    const marked = !!(other && other.tg);
    actors.push({
      y: f.y,
      draw: () => {
        const ch = CH[f.charIndex] || CH[0];
        const bob = f.moving && ((fr >> 3) & 1) ? -1 : 0;
        const white = f.hitFlash > 0 && (fr % 4 < 2);
        spr(g, ch, f.x, f.y, f.ang || 0, f.swing || 0, bob, {
          white, dead: !!f.dead, shadow: true, outline: marked ? '#ff3b3b' : null,
        });
        if (f.buff > 0 && !f.dead) disc(g, f.x, f.y + 14, 14, '#ffd166', 0.7, 1);
      },
    });
  });
  actors.sort((a, b) => a.y - b.y).forEach((a) => a.draw());

  for (const e of E) {
    if (e.kind !== 'p') continue;
    if (e.delay > 0) continue;
    disc(g, e.x, e.y, e.r * 1.8, e.col, 0.22);
    for (let k = 3; k > 0; k--) disc(g, e.x - (e.vx || 0) * k * 1.6, e.y - (e.vy || 0) * k * 1.6, e.r * (1 - k * 0.2), e.col, 0.18 * (4 - k));
    disc(g, e.x, e.y, e.r, e.col, 1);
    disc(g, e.x, e.y, e.r * 0.5, '#fff', 1);
  }
  for (const q of view.PT || []) {
    g.globalAlpha = Math.min(1, q.t / 10); g.fillStyle = q.c;
    g.fillRect(Math.round(q.x), Math.round(q.y), 2, 2);
  }
  g.globalAlpha = 1;
  g.textAlign = 'center';
  for (const t of view.T || []) {
    g.globalAlpha = Math.min(1, t.t / 15);
    g.font = t.cr ? 'bold 14px DotGothic16, monospace' : 'bold 10px DotGothic16, monospace';
    g.lineWidth = 3; g.strokeStyle = '#0c1219'; g.strokeText(t.v, t.x, t.y);
    g.fillStyle = t.cr ? '#ff5a3d' : Number(t.v) >= 40 ? '#ffd166' : '#fff';
    g.fillText(t.v, t.x, t.y);
  }
  g.globalAlpha = 1;

  // 캔버스 안 네모난 스킬 쿨타임 칸 (연습장·1대1 공통)
  if (view.hud) drawSkillHud(g, view.hud.ci, view.hud.cd || {}, !!view.hud.pvp);
  g.textAlign = 'left';
}

export { DX, DY, drawDummy };
