/**
 * src/snapshot.js — 1대1 방장 권위 시뮬레이션 상태를 압축 JSON 스냅샷으로 직렬화/역직렬화
 *
 * host 가 매 N틱(기본 3틱 = 20Hz) 마다 `dotArenaRooms/{code}/state` 에 문자열로 기록하고,
 * guest 는 이를 받아 보간 렌더링한다. 크기를 줄이려 배열 인덱스로 pack 한다.
 */
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const KIND_TO_IDX = { p: 0, a: 1, z: 2 };
const IDX_TO_KIND = ['p', 'a', 'z'];

function packFighter(f) {
  const cd = f.cd || {};
  return [
    r1(f.x), r1(f.y), Math.round(f.hp), r2(f.ang), f.swing | 0, f.hitFlash | 0,
    f.buff | 0, f.dead ? 1 : 0,
    cd.a | 0, cd.q | 0, cd.w | 0, cd.e | 0, cd.r | 0,
    f.moving ? 1 : 0, f.dash | 0, f.tg ? 1 : 0,
  ];
}

function unpackFighter(a) {
  return {
    x: a[0], y: a[1], hp: a[2], ang: a[3], swing: a[4], hitFlash: a[5],
    buff: a[6], dead: !!a[7],
    cd: { a: a[8] || 0, q: a[9] || 0, w: a[10] || 0, e: a[11] || 0, r: a[12] || 0 },
    moving: a[13] ? 1 : 0, dash: a[14] || 0, tg: !!a[15],
  };
}

function packEffect(e) {
  return [
    e.id, KIND_TO_IDX[e.kind] ?? 1, r1(e.x), r1(e.y), e.r, e.life, e.delay, e.col,
    e.crit ? 1 : 0, e.age, e.tick, e.fall ? 1 : 0, e.owner,
  ];
}

function unpackEffect(a) {
  return {
    id: a[0], kind: IDX_TO_KIND[a[1]] || 'a', x: a[2], y: a[3], r: a[4], life: a[5], delay: a[6],
    col: a[7], crit: a[8], age: a[9], tick: a[10], fall: a[11], owner: a[12],
    hit: 0, vx: 0, vy: 0,
  };
}

export function packSnapshot(world, seq) {
  const snap = {
    v: 1,
    s: seq | 0,
    f: world.fr,
    st: world.over ? 2 : 1,
    w: world.winner,
    p: world.fighters.map(packFighter),
    e: world.E.map(packEffect),
    t: world.T.slice(-24).map((t) => [t.id || 0, r1(t.x), r1(t.y), String(t.v), t.cr ? 1 : 0, t.t | 0]),
    k: world.mk && world.mk.t > 0 ? [r1(world.mk.x), r1(world.mk.y), world.mk.t | 0] : null,
  };
  return JSON.stringify(snap);
}

export function unpackSnapshot(raw) {
  let o = raw;
  if (typeof raw === 'string') {
    try { o = JSON.parse(raw); } catch { return null; }
  }
  if (!o || typeof o !== 'object' || !Array.isArray(o.p)) return null;
  return {
    s: o.s | 0, f: o.f | 0, st: o.st || 1, w: typeof o.w === 'number' ? o.w : -1,
    p: o.p.map(unpackFighter),
    e: (o.e || []).map(unpackEffect),
    t: (o.t || []).map((t) => ({ id: t[0], x: t[1], y: t[2], v: t[3], cr: !!t[4], t: t[5] })),
    k: Array.isArray(o.k) ? o.k : null,
  };
}
