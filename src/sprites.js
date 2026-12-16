/**
 * src/sprites.js — 2등신(치비) 도트 캐릭터 렌더링
 *
 * 24×32 픽셀 캔버스에 머리(약 16px = 전체의 절반 이상), 몸통 8px, 짧은 다리 5px 로
 * 검사·마법사·궁수 3종을 각각 뚜렷한 실루엣(머리띠+방패 / 뾰족 모자+별 / 후드+깃털)으로 그린다.
 * 무기(검·지팡이·활)는 기존처럼 조준 각도에 따라 손 위치에서 따로 그린다.
 */
import { CH } from './characters.js';

/** 가장자리 1px 어두운 외곽선 (원본 OL 계승) */
function OL(c, w, h) {
  const d = c.getImageData(0, 0, w, h).data;
  const l = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!d[(y * w + x) * 4 + 3] && [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([a, b]) => a >= 0 && b >= 0 && a < w && b < h && d[(b * w + a) * 4 + 3] > 0)) l.push([x, y]);
    }
  }
  c.fillStyle = '#14101c';
  l.forEach(([x, y]) => c.fillRect(x, y, 1, 1));
}

function drawKnight(R, E, fr, q) {
  // 다리 + 부츠 (아기자기한 짧은 다리)
  R(8, 26, 3, 3, 'l'); R(10, 26, 1, 3, 'L');
  R(13, 26, 3, 3, 'l'); R(15, 26, 1, 3, 'L');
  R(7, 29, 4, 2, 'k'); R(7, 29, 4, 1, 'kL');
  R(13, 29, 4, 2, 'k'); R(13, 29, 4, 1, 'kL');
  if (fr) { R(8, 25, 3, 3, 'l'); R(10, 25, 1, 3, 'L'); R(7, 28, 4, 2, 'k'); R(7, 28, 4, 1, 'kL'); }
  // 몸통 튜닉
  R(8, 18, 8, 7, 'b'); R(8, 18, 2, 7, 'K'); R(14, 18,2, 7, 'B');
  R(7, 25, 10, 2, 'b'); R(7, 25, 1, 2, 'K'); R(15, 25, 2, 2, 'B');
  // 가슴 판금 + 황금 문장
  R(10, 19, 4, 3, 'm'); R(10, 19, 4, 1, 'w'); R(10, 21, 4, 1, 'M'); R(11, 20, 2, 2, 'g');
  // 허리띠
  R(8, 23, 8, 1, 'k'); R(11, 23, 2, 1, 'g');
  // 어깨 견갑
  R(5, 18, 3, 3, 'm'); R(5, 18, 3, 1, 'w'); R(5, 20, 3, 1, 'M');
  R(16, 18, 3, 3, 'm'); R(16, 18, 3, 1, 'w'); R(16, 20, 3, 1, 'M');
  // 팔 + 손
  R(5, 21, 3, 4, 'b'); R(7, 21, 1, 4, 'B');
  R(16, 21, 3, 4, 'b'); R(18, 21, 1, 4, 'B');
  R(6, 25, 2, 2, 's'); R(16, 25, 2, 2, 's');
  // 왼팔 방패 (강철 테 + 파란 문장)
  E(4, 22, 2.9, 3.3, 'M'); E(4, 22, 1.9, 2.3, 'b'); R(3, 21, 1, 1, 'w'); R(4, 21, 1, 2, 'g');
  // ── 머리 (크게) ──
  E(12, 10.6, 7.3, 7.4, 'S'); E(11.2, 10.0, 6.8, 7.0, 's');
  // 머리카락 + 삐죽 머리끝 + 하이라이트
  E(12, 5.4, 7.6, 4.4, 'h');
  R(6, 1, 2, 2, 'h'); R(12, 0, 2, 2, 'h'); R(16, 1, 2, 2, 'h');
  E(15.6, 5.3, 2.8, 2.8, 'H');
  R(7, 3, 4, 1, 'J'); R(9, 2, 3, 1, 'J');
  R(4, 7, 2, 5, 'h'); R(18, 7, 2, 5, 'H');
  // 빨간 머리띠 + 매듭
  R(5, 8, 14, 2, 'r'); R(6, 8, 6, 1, 'rL'); R(5, 9, 14, 1, 'rD');
  R(19, 8, 2, 2, 'r'); R(20, 10, 2, 1, 'rD'); R(21, 11, 2, 1, 'r'); R(19, 11, 1, 1, 'rD');
  // 얼굴
  R(8, 11, 2, 3, 'e'); R(8, 11, 1, 1, 'w'); R(9, 13, 1, 1, 'i');
  R(14, 11, 2, 3, 'e'); R(14, 11, 1, 1, 'w'); R(15, 13, 1, 1, 'i');
  R(6, 14, 2, 1, 'p'); R(16, 14, 2, 1, 'p'); R(11, 15, 2, 1, 'mo');
}

function drawMage(R, E, fr, q) {
  // 발
  R(8, 29, 3, 2, 'k'); R(8, 29, 3, 1, 'kL');
  R(13, 29, 3, 2, 'k'); R(13, 29, 3, 1, 'kL');
  if (fr) { R(8, 28, 3, 2, 'k'); R(8, 28, 3, 1, 'kL'); }
  // 로브 (아래로 퍼지는 자루)
  R(8, 18, 8, 3, 'b');
  R(7, 21, 10, 4, 'b');
  R(6, 25, 12, 4, 'b');
  R(8, 18, 2, 3, 'K'); R(7, 21, 2, 4, 'K'); R(7, 25, 2, 4, 'K');
  R(14, 18, 2, 3, 'B'); R(15, 21, 2, 4, 'B'); R(16, 25, 2, 4, 'B');
  R(6, 28, 12, 1, 'g'); R(15, 28, 3, 1, 'G');
  R(11, 19, 2, 1, 'g'); R(11, 22, 2, 1, 'g'); R(11, 25, 2, 1, 'g');
  // 소매 + 손
  R(4, 20, 4, 5, 'b'); R(4, 20, 1, 5, 'K'); R(7, 24, 1, 1, 'B');
  R(16, 20, 4, 5, 'b'); R(19, 20, 1, 5, 'B');
  R(5, 25, 2, 2, 's'); R(17, 25, 2, 2, 's');
  // ── 머리 ──
  E(12, 10.6, 7.3, 7.4, 'S'); E(11.2, 10.0, 6.8, 7.0, 's');
  // 얼굴
  R(8, 11, 2, 3, 'e'); R(8, 11, 1, 1, 'w'); R(9, 13, 1, 1, 'i');
  R(14, 11, 2, 3, 'e'); R(14, 11, 1, 1, 'w'); R(15, 13, 1, 1, 'i');
  R(6, 14, 2, 1, 'p'); R(16, 14, 2, 1, 'p'); R(11, 15, 2, 1, 'mo');
  // 옆머리 (모자 밑으로 삐져나온 보라 머리)
  R(4, 11, 2, 3, 'h'); R(18, 11, 2, 3, 'H');
  // 챙 넓은 마법사 모자
  E(12, 8.8, 10.2, 2.3, 'B');
  E(11.3, 8.3, 9.4, 1.9, 'b');
  R(6, 7, 5, 1, 'K'); R(11, 7, 3, 1, 'K');
  // 뾰족한 원뿔 (끝이 살짝 왼쪽으로 굽음)
  for (let y = 0; y < 8; y++) {
    const t = y / 7;
    const half = Math.round(1 + t * 4.4);
    const cx = Math.round(9.5 + t * 2.5);
    R(cx - half, y, half * 2, 1, 'b');
    R(cx + half - 2, y, 2, 1, 'B');
    if (half > 1) R(cx - half, y, 1, 1, 'K');
  }
  // 금띠 + 별 + 끝 장식
  R(6, 7, 12, 1, 'g'); R(15, 7, 3, 1, 'G');
  R(12, 2, 1, 3, 'g'); R(11, 3, 3, 1, 'g'); R(12, 3, 1, 1, 'w');
  R(8, 0, 2, 1, 'g');
}

function drawArcher(R, E, fr, q) {
  // 등 뒤 화살통 + 깃
  R(16, 17, 3, 7, 'q'); R(16, 17, 1, 7, 'kL'); R(18, 17, 1, 7, 'k');
  R(17, 15, 1, 2, 'w'); R(18, 14, 1, 2, 'g'); R(16, 16, 1, 1, 'w');
  // 다리 + 부츠
  R(8, 26, 3, 3, 'l'); R(10, 26, 1, 3, 'L');
  R(13, 26, 3, 3, 'l'); R(15, 26, 1, 3, 'L');
  R(7, 29, 4, 2, 'k'); R(7, 29, 4, 1, 'kL');
  R(13, 29, 4, 2, 'k'); R(13, 29, 4, 1, 'kL');
  if (fr) { R(8, 25, 3, 3, 'l'); R(10, 25, 1, 3, 'L'); R(7, 28, 4, 2, 'k'); R(7, 28, 4, 1, 'kL'); }
  // 몸통 튜닉
  R(8, 18, 8, 7, 'b'); R(8, 18, 2, 7, 'K'); R(14, 18, 2, 7, 'B');
  R(7, 25, 10, 1, 'b'); R(15, 25, 2, 1, 'B');
  // 가죽 끈 + 허리띠 + 주머니
  R(9, 19, 1, 1, 'kL'); R(10, 20, 1, 1, 'kL'); R(11, 21, 1, 1, 'kL'); R(12, 22, 1, 1, 'kL');
  R(8, 23, 8, 1, 'k'); R(11, 23, 2, 1, 'g'); R(14, 23, 2, 2, 'kL');
  // 팔 + 팔목 토시 + 손
  R(5, 20, 3, 4, 'b'); R(5, 20, 1, 4, 'K'); R(5, 23, 3, 1, 'kL');
  R(16, 20, 3, 4, 'b'); R(18, 20, 1, 4, 'B'); R(16, 23, 3, 1, 'kL');
  R(6, 24, 2, 2, 's'); R(16, 24, 2, 2, 's');
  // ── 머리: 초록 후드 ──
  E(12, 8.6, 8.4, 7.6, 'B');
  E(11.6, 8.1, 7.9, 7.2, 'b');
  // 후드 꼭다리 + 깃털
  R(17, 1, 3, 1, 'b'); R(19, 0, 2, 2, 'b'); R(20, 0, 1, 1, 'K');
  R(18, 2, 1, 3, 'g'); R(19, 1, 1, 2, 'w'); R(20, 0, 1, 1, 'w');
  R(7, 4, 4, 1, 'K'); R(6, 5, 3, 1, 'K');
  // 얼굴 창
  E(12, 11.8, 5.9, 5.5, 'S'); E(11.7, 11.5, 5.6, 5.2, 's');
  // 앞머리
  R(8, 9, 2, 2, 'h'); R(10, 9, 1, 1, 'h'); R(11, 9, 2, 1, 'h'); R(13, 9, 1, 1, 'h'); R(14, 9, 2, 2, 'H');
  // 얼굴
  R(8, 12, 2, 3, 'e'); R(8, 12, 1, 1, 'w'); R(9, 14, 1, 1, 'i');
  R(14, 12, 2, 3, 'e'); R(14, 12, 1, 1, 'w'); R(15, 14, 1, 1, 'i');
  R(7, 14, 1, 1, 'p'); R(16, 14, 1, 1, 'p'); R(11, 16, 2, 1, 'mo');
  // 망토 고리 + 어깨 망토
  R(7, 17, 10, 1, 'B'); R(15, 18, 2, 3, 'b');
}

function mkChar(ch, fr) {
  const cv = document.createElement('canvas');
  cv.width = 24; cv.height = 32;
  const c = cv.getContext('2d');
  const q = ch.pal;
  const R = (x, y, w, h, k) => { c.fillStyle = q[k] || k; c.fillRect(Math.round(x), Math.round(y), w, h); };
  const E = (cx, cy, rx, ry, k) => {
    c.fillStyle = q[k] || k;
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        if ((((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2) <= 1) c.fillRect(x, y, 1, 1);
      }
    }
  };
  if (ch.id === 'knight') drawKnight(R, E, fr, q);
  else if (ch.id === 'mage') drawMage(R, E, fr, q);
  else drawArcher(R, E, fr, q);
  OL(c, 24, 32);
  return cv;
}

function mkWhite(src) {
  const cv = document.createElement('canvas');
  cv.width = src.width; cv.height = src.height;
  const c = cv.getContext('2d');
  c.drawImage(src, 0, 0);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, cv.width, cv.height);
  return cv;
}

/** '#rrggbb' → [r, g, b] */
function hexRgb(hex) {
  const h = String(hex || '#ff3b3b').replace('#', '');
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
}

/**
 * 스프라이트 알파를 상하좌우로 2px 확장해 색 테두리(도트 외곽선)를 만든다.
 * 반환 캔버스는 좌우 2px 패딩이 붙은 (w+4)×(h+4) 이며, 그 위에 캐릭터를 덮어 그리면
 * 도트 느낌을 해치지 않고 또렷한 테두리만 남는다.
 */
export const OUTLINE_PAD = 2;
function mkOutline(src, color) {
  const w = src.width, h = src.height, pad = OUTLINE_PAD;
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const tc = tmp.getContext('2d');
  tc.drawImage(src, 0, 0);
  const data = tc.getImageData(0, 0, w, h).data;
  let cur = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) cur[i] = data[i * 4 + 3] > 8 ? 1 : 0;
  for (let pass = 0; pass < pad; pass++) {
    const next = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (cur[i]) { next[i] = 1; continue; }
        if ((x > 0 && cur[i - 1]) || (x < w - 1 && cur[i + 1]) || (y > 0 && cur[i - w]) || (y < h - 1 && cur[i + w])) next[i] = 1;
      }
    }
    cur = next;
  }
  const out = document.createElement('canvas');
  out.width = w + pad * 2; out.height = h + pad * 2;
  const oc = out.getContext('2d');
  const img = oc.createImageData(out.width, out.height);
  const [r, g, b] = hexRgb(color);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!cur[y * w + x]) continue;
      const o = ((y + pad) * out.width + (x + pad)) * 4;
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
  }
  oc.putImageData(img, 0, 0);
  return out;
}

let _cache = null;
export function spriteSet() {
  if (_cache) return _cache;
  _cache = CH.map((ch) => {
    const f0 = mkChar(ch, 0), f1 = mkChar(ch, 1);
    return {
      norm: [f0, f1],
      white: [mkWhite(f0), mkWhite(f1)],
      // 타겟 표시용 빨간 테두리 (원본 p.tg 표시를 캐릭터 외곽선으로)
      outline: [mkOutline(f0, '#ff3b3b'), mkOutline(f1, '#ff3b3b')],
    };
  });
  return _cache;
}

/** 무기(검·지팡이·활)를 손 위치에서 조준 방향으로 그린다 */
function drawWeapon(c, ch, x, y, ang, swing, bob) {
  const f = Math.cos(ang) >= 0 ? 1 : -1;
  const hx = Math.round(x + f * 8), hy = Math.round(y + 4 + (bob || 0));
  const wa = ch.w === 'bow' ? ang : (swing > 0 ? ang : (f > 0 ? -1.15 : -1.95));
  const cs = Math.cos(wa), sn = Math.sin(wa);
  const B = (t, s, k, w) => {
    c.fillStyle = k;
    c.fillRect(Math.round(hx + cs * t - sn * s), Math.round(hy + sn * t + cs * s), w || 2, w || 2);
  };
  if (ch.w === 'sword') {
    for (let t = -3; t <= 4; t++) B(t, 0, '#6b4a2a');
    for (const s of [-3, -1, 0, 1, 3]) B(5, s, '#ffd84d');
    for (let t = 7; t <= 23; t++) { B(t, 0, t % 6 < 2 ? '#ffffff' : '#c9d6e3'); B(t, 2, '#8d9db0', 1); }
    B(24, 0, '#ffffff');
    B(-4, 0, '#ffd84d', 1);
  } else if (ch.w === 'staff') {
    for (let t = -2; t <= 23; t++) B(t, 0, t % 7 === 0 ? '#ffe9a8' : '#8a5a32');
    const ox = Math.round(hx + cs * 26), oy = Math.round(hy + sn * 26);
    c.fillStyle = '#5a3590'; c.fillRect(ox - 3, oy - 2, 6, 4); c.fillRect(ox - 2, oy - 3, 4, 6);
    c.fillStyle = '#a66bff'; c.fillRect(ox - 2, oy - 2, 4, 4);
    c.fillStyle = '#e3c4ff'; c.fillRect(ox - 2, oy - 2, 2, 2);
    c.fillStyle = '#ffffff'; c.fillRect(ox - 1, oy - 1, 1, 1);
    c.fillStyle = '#ffd84d'; c.fillRect(ox - 3, oy + 2, 6, 1);
  } else {
    // 활: 손을 중심으로 조준선에 수직인 활 몸체 + 현 + 화살
    for (let t = -11; t <= 11; t++) {
      const b = (1 - (t / 11) ** 2) * 6;
      B(8 + b, t, '#c28a4a');
      B(11 + b, t, t % 4 === 0 ? '#efc98f' : '#c28a4a', 1);
    }
    for (let t = -11; t <= 11; t += 2) B(3, t, '#f4f7fb', 1);
    if (swing > 0) {
      for (let t = 2; t <= 15; t++) B(t, 0, t > 12 ? '#ffffff' : '#e8dcc0', 1);
      B(16, 0, '#dbe4ee', 2); B(16, -1, '#9fb0c2', 1); B(16, 1, '#9fb0c2', 1);
    }
    for (let t = 0; t <= 1; t++) B(t, 0, '#6b4a2a');
  }
}

/**
 * 캐릭터를 (x,y)=몸통 중심 좌표에 그린다. 스프라이트 캔버스는 (x-12, y-16) 에 놓인다.
 * opts: { shadow=false, white=false, dead=false, outline='#ff3b3b' }
 *   outline 은 타겟을 잡았을 때 캐릭터 도트 외곽에 또렷한 색 테두리를 그린다.
 */
export function spr(c, ch, x, y, ang, swing, bob = 0, opts = {}) {
  const set = spriteSet()[CH.indexOf(ch)];
  const rx = Math.round(x), ry = Math.round(y);
  if (opts.shadow !== false) {
    c.globalAlpha = 0.3; c.fillStyle = '#000';
    c.fillRect(rx - 10, ry + 15 - (bob || 0), 20, 4);
    c.globalAlpha = 1;
  }
  if (opts.dead) {
    c.save();
    c.translate(rx, ry + 6);
    c.rotate(-Math.PI / 2);
    c.drawImage(set.norm[bob ? 1 : 0], -12, -16);
    c.restore();
    return;
  }
  const img = (opts.white ? set.white : set.norm)[bob ? 1 : 0];
  if (opts.outline) c.drawImage(set.outline[bob ? 1 : 0], rx - 12 - OUTLINE_PAD, ry - 16 + (bob || 0) - OUTLINE_PAD);
  c.drawImage(img, rx - 12, ry - 16 + (bob || 0));
  if (!opts.noWeapon) drawWeapon(c, ch, rx, ry, ang, swing, bob || 0);
}

/** 시작 화면 큰 프리뷰·캐릭터 카드용 (56×48 캔버스) */
export function drawPreview(c, ch, bob = 0, ang = -0.5, swing = 0) {
  c.clearRect(0, 0, 56, 48);
  spr(c, ch, 20, 28, ang, swing, bob, { shadow: true });
}
