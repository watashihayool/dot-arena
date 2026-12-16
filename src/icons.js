/**
 * src/icons.js — 스킬 아이콘 16×16 도트 (원본 도트 아레나 아이콘 계승)
 */
function OL(c, w, h) {
  const d = c.getImageData(0, 0, w, h).data;
  const l = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!d[(y * w + x) * 4 + 3] && [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([a, b]) => a >= 0 && b >= 0 && a < w && b < h && d[(b * w + a) * 4 + 3] > 0)) l.push([x, y]);
  c.fillStyle = '#14101c';
  l.forEach(([x, y]) => c.fillRect(x, y, 1, 1));
}
function mk(fn) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 16;
  const c = cv.getContext('2d');
  const R = (x, y, w, h, k) => { c.fillStyle = k; c.fillRect(x, y, w, h); };
  const P = (x, y, k) => R(Math.round(x), Math.round(y), 1, 1, k);
  const L = (a, b, x, y, k, w) => { w = w || 1; const n = Math.max(Math.abs(x - a), Math.abs(y - b)) || 1; for (let i = 0; i <= n; i++) R(Math.round(a + (x - a) * i / n), Math.round(b + (y - b) * i / n), w, w, k); };
  const D = (cx, cy, r, k) => { c.fillStyle = k; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) c.fillRect(cx + x, cy + y, 1, 1); };
  fn({ R, P, L, D });
  OL(c, 16, 16);
  return cv;
}

let _ic = null;
export function iconSet() {
  if (_ic) return _ic;
  _ic = [
    { // 검사
      a: mk(({ L }) => { L(7, 9, 13, 3, '#aab8c6', 2); L(7, 8, 12, 3, '#fff'); L(4, 8, 8, 12, '#ffd84d', 2); L(5, 11, 2, 14, '#8a5a32', 2); }),
      q: mk(({ R }) => { for (let x = 9; x <= 14; x++) { const h = 6 - (x - 9); R(x, 8 - h, 1, 2 * h, '#4f8cff'); } R(5, 6, 5, 4, '#4f8cff'); R(5, 6, 5, 1, '#9ccaff'); R(0, 4, 4, 1, '#9ccaff'); R(1, 7, 3, 1, '#9ccaff'); R(0, 10, 4, 1, '#9ccaff'); R(1, 12, 3, 1, '#9ccaff'); }),
      w: mk(({ R, D }) => { for (let y = 2; y < 8; y++) { const h = Math.floor((y - 2) * 0.7) + 1; R(8 - h, y, h * 2, 1, '#e8483c'); } D(8, 10, 4, '#e8483c'); D(8, 10, 3, '#ff9a3d'); D(8, 11, 2, '#ffd84d'); }),
      e: mk(({ R }) => { for (let a = 0.5; a < 5.6; a += 0.12) { const x = Math.round(8 + Math.cos(a) * 5.5), y = Math.round(8 + Math.sin(a) * 5.5); R(x - 1, y - 1, 2, 2, a > 3.5 ? '#fff' : '#7fe3ff'); } R(11, 11, 4, 2, '#fff'); R(13, 13, 2, 2, '#fff'); R(7, 5, 2, 6, '#aab8c6'); R(6, 9, 4, 1, '#ffd84d'); }),
      r: mk(({ P }) => { for (let a = -1.3; a <= 1.3; a += 0.07) for (let r = 6; r <= 10; r += 0.5) P(3 + Math.cos(a) * r, 8 + Math.sin(a) * r * 0.65, r > 9 ? '#fff3b0' : r > 7.5 ? '#ffd84d' : '#ff9a3d'); }),
    },
    { // 마법사
      a: mk(({ R, D }) => { D(8, 8, 6, '#5a2f90'); D(8, 8, 5, '#a66bff'); D(7, 7, 3, '#cfa0ff'); R(5, 5, 2, 2, '#fff'); R(13, 3, 1, 1, '#fff'); R(2, 12, 1, 1, '#fff'); }),
      q: mk(({ L, D, P }) => { L(2, 2, 8, 8, '#e8483c', 3); L(3, 3, 8, 8, '#ff9a3d', 2); D(9, 9, 5, '#e8483c'); D(9, 9, 4, '#ff9a3d'); D(9, 9, 2, '#ffd84d'); P(2, 6, '#ffd84d'); P(6, 2, '#ffd84d'); }),
      w: mk(({ L, D }) => { L(8, 1, 8, 14, '#7fe3ff'); L(1, 8, 14, 8, '#7fe3ff'); L(3, 3, 13, 13, '#7fe3ff'); L(13, 3, 3, 13, '#7fe3ff'); D(8, 8, 2, '#fff'); }),
      e: mk(({ P, D }) => { D(8, 8, 6, '#a66bff'); D(8, 8, 5, '#3a1f66'); D(8, 8, 3, '#a66bff'); D(8, 8, 2, '#d7a6ff'); P(8, 8, '#fff'); P(2, 2, '#fff'); P(13, 13, '#fff'); P(13, 2, '#fff'); P(2, 13, '#fff'); }),
      r: mk(({ L, D, R, P }) => { L(14, 1, 9, 6, '#e8483c', 3); L(13, 2, 9, 6, '#ff9a3d', 2); L(13, 1, 10, 5, '#ffd84d'); D(6, 10, 4, '#7a5a42'); D(5, 9, 3, '#a07a5a'); R(4, 8, 2, 2, '#c9a07a'); P(8, 11, '#4a3426'); P(5, 12, '#4a3426'); }),
    },
    { // 궁수
      a: mk(({ L, D, P }) => { L(4, 11, 12, 3, '#c28a4a'); L(5, 11, 12, 4, '#8a5a32'); D(13, 2, 2, '#dfe8f0'); P(13, 1, '#fff'); L(2, 13, 5, 10, '#5cc24f', 2); L(1, 11, 3, 9, '#7fe06f'); L(4, 14, 6, 12, '#7fe06f'); }),
      q: mk(({ L, D }) => { for (const d of [-4, 0, 4]) { L(2, 8, 12, 8 + d, '#c28a4a'); D(13, Math.round(8 + d * 1.1), 1, '#dfe8f0'); } D(2, 8, 1, '#5cc24f'); }),
      w: mk(({ R, D }) => { R(0, 5, 4, 1, '#cfe3ff'); R(1, 8, 3, 1, '#cfe3ff'); R(0, 11, 4, 1, '#cfe3ff'); R(6, 2, 5, 7, '#8a5a32'); R(6, 2, 5, 1, '#c28a4a'); R(7, 3, 1, 6, '#a06a3a'); R(6, 9, 8, 4, '#8a5a32'); D(13, 11, 2, '#8a5a32'); R(5, 13, 10, 2, '#3a2a22'); }),
      e: mk(({ L, D, P }) => { L(8, 1, 8, 14, '#ff9a3d'); L(1, 8, 14, 8, '#ff9a3d'); L(3, 3, 13, 13, '#ff9a3d'); L(13, 3, 3, 13, '#ff9a3d'); D(8, 8, 4, '#e8483c'); D(8, 8, 3, '#ff9a3d'); D(8, 8, 2, '#ffd84d'); P(8, 8, '#fff'); }),
      r: mk(({ L, D, R }) => { for (const [x, y] of [[3, 2], [8, 5], [12, 2]]) { L(x + 2, y, x, y + 7, '#c28a4a'); D(x, y + 8, 1, '#dfe8f0'); R(x + 2, y - 1, 1, 2, '#5cc24f'); R(x + 3, y, 1, 2, '#5cc24f'); } R(2, 14, 12, 1, '#9ee37d'); }),
    },
  ];
  return _ic;
}
