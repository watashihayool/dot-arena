/**
 * tests/unit.js — 헤드리스 브라우저에서 실행하는 도트 아레나 단위/통합 테스트
 * (Firebase 없이 MemoryHub 로 1대1 세션 두 개를 실제처럼 연결해 검증)
 */
import { World, cdTicks, PVP_SCALE, BOUNDS, W, H, advanceMove } from '../src/sim.js';
import { CH, SKILL_KEYS } from '../src/characters.js';
import { packSnapshot, unpackSnapshot } from '../src/snapshot.js';
import { DuelSession, generateRoomCode, normalizeCode, isValidCode, mapDbError } from '../src/duel.js';
import { createMemoryHub } from '../src/net/memory.js';
import { CONFIG, roomPath } from '../src/config.js';
import { drawWorld, drawSkillHud } from '../src/render.js';

const results = [];
let current = '';
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'eq') + `: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
function approx(a, b, eps, msg) { if (Math.abs(a - b) > eps) throw new Error((msg || 'approx') + `: expected ~${b}, got ${a}`); }
async function test(name, fn) {
  current = name;
  try { await fn(); results.push({ name, ok: true }); }
  catch (e) { results.push({ name, ok: false, err: e && e.stack ? e.stack : String(e) }); }
}
const flush = async (n = 5) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

const userA = { uid: 'uid_host', email: 'host@test.dev', displayName: '호스트' };
const userB = { uid: 'uid_guest', email: 'guest@test.dev', displayName: '게스트' };
const fixedRng = (v = 0.5) => () => v;

export async function runTests() {
  // ── 1. 기본 유틸 ──
  await test('방 코드: 6자리 허용 문자만 생성', () => {
    const c = generateRoomCode(fixedRng(0.37));
    eq(c.length, 6);
    assert(/^[A-Z0-9]{6}$/.test(c));
    eq(normalizeCode(' ab-c12 '), 'ABC12'); // 5자로 잘림? 실제로는 6자리 입력
    eq(normalizeCode('ab12cd'), 'AB12CD');
    assert(isValidCode('AB12CD'));
    assert(!isValidCode('AB12C'));
    assert(!isValidCode('ab12cd'));
  });
  await test('클릭 이동(advanceMove): 클릭 지점까지 걷고 도착하면 멈춘다', () => {
    const f = { x: 80, y: 104, charIndex: 0, go: { x: 140, y: 130 }, tg: false, ang: 0 };
    let moved = 0;
    for (let i = 0; i < 200; i++) if (advanceMove(f, null, CH[0].spd)) moved++;
    assert(moved > 10, 'movement ticks=' + moved);
    eq(f.go, null, '도착 후 목표 해제');
    approx(f.x, 140, 0.001); approx(f.y, 130, 0.001);
  });
  await test('쿨타임 배율: 연습장(원본) vs 1대1', () => {
    const sword = CH[0].sk;
    eq(cdTicks(sword.a, 'a', false), 21);
    eq(cdTicks(sword.q, 'q', false), 600);
    eq(cdTicks(sword.r, 'r', false), 3600);
    eq(cdTicks(sword.q, 'q', true), 300);
    eq(cdTicks(sword.r, 'r', true), 1500);
  });
  await test('DB 경로 모드: 기본은 현재 라이브 규칙과 호환되는 rooms/dotArena_{code}/events/arena', () => {
    eq(CONFIG.DB_MODE, 'live-events');
    eq(roomPath('ABC123', CONFIG), 'rooms/dotArena_ABC123/events/arena');
    eq(roomPath('ABC123', { ...CONFIG, DB_MODE: 'standard' }), 'dotArenaRooms/ABC123');
  });
  await test('1대1 통합(standard 모드): dotArenaRooms/{code} 경로에 방 생성·입장', async () => {
    const hub = createMemoryHub();
    const cfg = { ...CONFIG, DB_MODE: 'standard' };
    const host = await DuelSession.create({ adapter: hub.adapterFor('h'), user: userA, name: 'H', charIndex: 0, callbacks: {}, rng: fixedRng(0.5), config: cfg });
    eq(host.root, `dotArenaRooms/${host.code}`);
    eq(hub.get(`dotArenaRooms/${host.code}/meta/state`), 'lobby');
    const guest = await DuelSession.join({ adapter: hub.adapterFor('g'), user: userB, code: host.code, name: 'G', charIndex: 2, callbacks: {}, rng: fixedRng(0.5), config: cfg });
    eq(guest.root, host.root);
    await flush();
    eq(host.guestUid, userB.uid);
  });
  await test('DB 에러 메시지 매핑 (권한 거부 안내 포함)', () => {
    const msg = mapDbError({ code: 'PERMISSION_DENIED' });
    assert(msg.includes('database.rules.json'));
    assert(msg.includes('dotArenaRooms') || msg.includes('규칙'));
  });

  // ── 2. 연습장(pvp=false) 원본 동작 ──
  await test('연습장: 검사 베기 → 더미 피해·초당 피해 기록', () => {
    const w = new World({ pvp: false, rng: fixedRng(0.99) });
    const f = w.addFighter(0, 200, 104, 0);
    assert(w.cast(0, 'a', 215, 98));
    assert(w.E.length === 1 && w.E[0].kind === 'a');
    for (let i = 0; i < 8; i++) w.step();
    assert(w.total > 0, 'total damage');
    eq(w.total, 9);
    assert(w.dummy.hp < 1000);
    // 쿨다운 중 재사용 불가
    f.cd.a = 10;
    assert(!w.cast(0, 'a', 215, 98));
  });
  await test('연습장: 허수아비 클릭(tg) 시 사거리까지 이동 후 자동 평타', () => {
    const w = new World({ pvp: false, rng: fixedRng(0.99) });
    const f = w.addFighter(0, 80, 104, 0);
    f.tg = true;
    for (let i = 0; i < 200; i++) w.step();
    assert(w.total >= 9, '\uc790\ub3d9 \ud3c9\ud0c0 \ubc1c\uc0dd');
    assert(Math.hypot(f.x - 215, f.y - 104) <= 41, '사거리 안에 정지');
  });
  await test('연습장: 마법사 Q 파이어볼 폭발, W 장판, E 순간이동, R 메테오', () => {
    const w = new World({ pvp: false, rng: fixedRng(0.99) });
    const f = w.addFighter(1, 100, 104, 0);
    w.cast(0, 'q', 215, 104);
    assert(w.E.some((e) => e.kind === 'p' && e.exp));
    for (let i = 0; i < 90; i++) w.step();
    assert(w.total >= 30, 'fireball hit total=' + w.total);
    w.cast(0, 'w', 215, 104);
    assert(w.E.some((e) => e.kind === 'z'));
    const before = w.total;
    for (let i = 0; i < 60; i++) w.step();
    assert(w.total > before, 'zone tick damage');
    const x0 = f.x;
    w.cast(0, 'e', 300, 104);
    for (let i = 0; i < 5; i++) w.step();
    assert(f.x > x0 + 40, 'teleport moved ' + f.x);
    f.cd = {};
    const eBefore = w.E.length;
    w.cast(0, 'r', 215, 104);
    assert(w.E.some((e) => e.fall === 1), 'meteor delayed');
    for (let i = 0; i < 90; i++) w.step();
    assert(w.total > before + 100, 'meteor damage ' + w.total);
  });
  await test('연습장: 궁수 삼연사 3발, 백스텝 뒤로 이동, 화살비 장판', () => {
    const w = new World({ pvp: false, rng: fixedRng(0.99) });
    const f = w.addFighter(2, 100, 104, 0);
    w.cast(0, 'q', 215, 104);
    eq(w.E.filter((e) => e.kind === 'p').length, 3);
    f.cd = {}; w.E = [];
    const x0 = f.x;
    w.cast(0, 'w', 215, 104);
    for (let i = 0; i < 10; i++) w.step();
    assert(f.x < x0 - 10, 'backstep ' + f.x);
    f.cd = {};
    w.cast(0, 'r', 215, 104);
    assert(w.E.some((e) => e.kind === 'z'));
  });

  // ── 3. 1대1 시뮬레이션 밸런스/판정 ──
  await test('1대1: PVP 스케일·크리티컬·넉백·KO', () => {
    const w = new World({ pvp: true, rng: fixedRng(0.99) });
    const a = w.addFighter(0, 200, 104, 0), b = w.addFighter(1, 222, 104, 1);
    assert(w.cast(0, 'a', 222, 104));
    const atk = w.E[0];
    eq(atk.dmg, Math.round(9 * PVP_SCALE));
    for (let i = 0; i < 6; i++) w.step();
    eq(b.hp, 1000 - 27);
    assert(b.kbx > 0, 'knockback applied');
    // 크리티컬
    const w2 = new World({ pvp: true, rng: fixedRng(0.0) });
    w2.addFighter(0, 200, 104, 0); const b2 = w2.addFighter(1, 222, 104, 1);
    w2.cast(0, 'a', 222, 104);
    eq(w2.E[0].crit, 1);
    eq(w2.E[0].dmg, Math.round(27 * 1.75));
    for (let i = 0; i < 6; i++) w2.step();
    eq(b2.hp, 1000 - Math.round(27 * 1.75));
    // KO
    b2.hp = 5;
    w2.rng = fixedRng(0.99);
    for (let k in w2.fighters[0].cd) w2.fighters[0].cd[k] = 0;
    w2.cast(0, 'a', 222, 104);
    for (let i = 0; i < 8; i++) w2.step();
    assert(w2.over, 'world over');
    eq(w2.winner, 0);
    assert(b2.dead);
  });
  await test('1대1: 마법사 화염구가 상대에게 피격 (owner=1 → fighter 0)', () => {
    const w = new World({ pvp: true, rng: fixedRng(0.99) });
    const a = w.addFighter(0, 66, 112, 0), b = w.addFighter(1, 160, 112, 1);
    b.cd = {};
    w.cast(1, 'q', 66, 112);
    assert(w.E.length >= 1);
    let hit = false;
    for (let i = 0; i < 60 && !hit; i++) { w.step(); if (a.hp < 1000) hit = true; }
    assert(hit, 'fireball hit host');
    assert(a.hp <= 1000 - 96, 'Q direct+explosion damage: ' + (1000 - a.hp));
  });
  await test('1대1: 장판은 상대에게만, 아군은 맞지 않음', () => {
    const w = new World({ pvp: true, rng: fixedRng(0.99) });
    const a = w.addFighter(0, 160, 112, 0); // 검사(방장)
    const b = w.addFighter(1, 100, 112, 1); // 마법사(게스트)
    w.cast(1, 'w', 180, 112); // 얼음 장판 (180,112 반경 30) — 마법사는 100 에 있어 범위 밖
    assert(w.E.some((e) => e.kind === 'z'));
    for (let i = 0; i < 80; i++) w.step();
    assert(b.hp === 1000, 'caster untouched');
    assert(a.hp < 1000, 'opponent damaged by zone');
  });

  await test('1대1: 클릭 이동(go)으로 걸어가고, 타겟(tg)이 없으면 자동 평타 없음', () => {
    const w = new World({ pvp: true, rng: fixedRng(0.99) });
    const a = w.addFighter(0, 66, 112, 0);
    const b = w.addFighter(1, 254, 112, 1);
    a.go = { x: 160, y: 112 };
    for (let i = 0; i < 120; i++) w.step();
    approx(a.x, 160, 0.6, '클릭 지점으로 이동');
    eq(a.go, null, '도착하면 목표 해제');
    eq(b.hp, 1000, '타겟 없으면 평타 없음');
  });
  await test('1대1: 상대 클릭(tg) → 평타 사거리까지 다가가 자동 평타', () => {
    const w = new World({ pvp: true, rng: fixedRng(0.99) });
    const a = w.addFighter(0, 66, 112, 0); // 검사 사거리 40
    const b = w.addFighter(1, 254, 112, 1);
    a.tg = true;
    for (let i = 0; i < 240; i++) w.step();
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    assert(d <= 41, '사거리 안에서 멈춤: ' + d);
    assert(b.hp < 1000, '자동 평타 피해: ' + (1000 - b.hp));
    assert(a.cd.a >= 0, '평타 쿨다운 동작');
  });

  // ── 4. 스냅샷 직렬화 ──
  await test('스냅샷 pack/unpack 라운드트립', () => {
    const w = new World({ pvp: true, rng: fixedRng(0.99) });
    w.addFighter(0, 66, 112, 0); w.addFighter(1, 254, 112, 1);
    w.cast(0, 'q', 254, 112);
    for (let i = 0; i < 4; i++) w.step();
    const json = packSnapshot(w, 7);
    assert(typeof json === 'string' && json.length < 24000);
    const u = unpackSnapshot(json);
    eq(u.s, 7);
    eq(u.p.length, 2);
    approx(u.p[0].x, w.fighters[0].x, 0.2);
    eq(u.p[1].hp, 1000);
    eq(u.e.length, w.E.length);
    // 깨진 데이터는 null
    eq(unpackSnapshot('not json'), null);
  });

  await test('스냅샷 직렬화: 타겟(tg)과 클릭 이동 링(mk)도 함께 전달', () => {
    const w = new World({ pvp: true, rng: fixedRng(0.99) });
    w.addFighter(0, 66, 112, 0); w.addFighter(1, 254, 112, 1);
    w.fighters[0].tg = true;
    w.mk = { x: 120, y: 140, t: 18, c: '#7dff8a' };
    const u = unpackSnapshot(packSnapshot(w, 3));
    eq(u.p[0].tg, true, '방장 타겟 표시');
    eq(u.p[1].tg, false);
    assert(u.k && u.k[0] === 120 && u.k[1] === 140 && u.k[2] === 18, 'mk ring: ' + JSON.stringify(u.k));
    w.mk = null;
    eq(unpackSnapshot(packSnapshot(w, 4)).k, null);
  });

  // ── 5. 1대1 세션 통합 흐름 (MemoryHub + 가짜 시계) ──
  await test('1대1 통합: 방 생성 → 입장 → 준비 → 시작 → 전투 → 피격 → KO → 재대결', async () => {
    const hub = createMemoryHub();
    const events = { host: {}, guest: {} };
    const cb = (side) => ({
      onLobby: () => { events[side].lobby = (events[side].lobby || 0) + 1; },
      onMeta: (m) => { events[side].meta = m.state; },
      onSnapshot: () => { events[side].snap = (events[side].snap || 0) + 1; },
      onClosed: (r) => { events[side].closed = r; },
      onError: (msg) => { events[side].error = msg; },
      onOpponentLeft: (r) => { events[side].oppLeft = r; },
    });
    const host = await DuelSession.create({
      adapter: hub.adapterFor('host'), user: userA, name: '호스트', charIndex: 0,
      callbacks: cb('host'), rng: fixedRng(0.5),
    });
    assert(/^[A-Z0-9]{6}$/.test(host.code));
    eq(host.role, 'host');
    eq(hub.get(`${host.root}/meta/state`), 'lobby');
    eq(hub.get(`${host.root}/lobby/${userA.uid}/name`), '호스트');

    const guest = await DuelSession.join({
      adapter: hub.adapterFor('guest'), user: userB, code: host.code, name: '게스트', charIndex: 1,
      callbacks: cb('guest'), rng: fixedRng(0.5),
    });
    await flush();
    eq(host.guestUid, userB.uid);
    eq(Object.keys(host.lobby).length, 2);
    eq(Object.keys(guest.lobby).length, 2);
    assert(!host.canStart(), '아직 준비 전');

    await guest.setReady(true); await host.setReady(true); await flush();
    assert(host.canStart(), '양쪽 준비 완료 → 시작 가능');
    assert(host.start(), 'start returns true');
    await flush();
    eq(host.hostState, 'countdown');
    eq(guest.meta.state, 'countdown');
    const startedAt = guest.meta.startedAt;
    eq(startedAt, hub.clock.now() + CONFIG.COUNTDOWN_MS);

    // 카운트다운 종료
    hub.clock.advance(CONFIG.COUNTDOWN_MS + 50);
    host.hostFrame(16.67);
    await flush();
    eq(host.hostState, 'fighting');
    eq(guest.meta.state, 'fighting');
    assert(host.world && host.world.pvp);
    eq(host.world.fighters[0].charIndex, 0);
    eq(host.world.fighters[1].charIndex, 1);

    // 20Hz 스냅샷 전송 확인
    hub.clock.advance(16.67); host.hostFrame(16.67);
    hub.clock.advance(16.67); host.hostFrame(16.67);
    hub.clock.advance(16.67); host.hostFrame(16.67);
    await flush();
    assert(guest.latestSnap, 'guest received snapshot');
    assert(events.guest.snap >= 1);
    eq(guest.latestSnap.p.length, 2);

    // 게스트 이동 입력 → 방장 시뮬레이션에 반영
    const gx0 = host.world.fighters[1].x;
    guest.setLocalInput({ go: { x: 120, y: 112 }, tg: false, ax: 66, ay: 112 }); // 클릭 이동
    hub.clock.advance(16.67); host.hostFrame(16.67);
    hub.clock.advance(16.67); host.hostFrame(16.67);
    await flush();
    assert(host.world.fighters[1].x < gx0, 'guest moved left: ' + host.world.fighters[1].x);

    // 게스트 스킬 Q(파이어볼) → 방장이 처리 → 방장 피격
    assert(guest.cast('q', 66, 112), 'guest cast q');
    for (let i = 0; i < 90; i++) { hub.clock.advance(16.67); host.hostFrame(16.67); }
    await flush();
    assert(host.world.fighters[1].cd.q > 0 || host.world.fighters[1].cd.q === 0, 'cd processed');
    assert(host.world.fighters[0].hp < 1000, 'host hp reduced by guest fireball: ' + host.world.fighters[0].hp);
    assert(guest.latestSnap.p[0].hp < 1000, 'snapshot carries hp to guest');

    // 게스트 뷰 보간 렌더 데이터
    const view = guest.buildGuestView();
    eq(view.fighters.length, 2);
    eq(view.fighters[1].charIndex, 1);
    assert(Number.isFinite(view.fighters[1].x));

    // KO: 게스트를 약하게 만들고 방장 평타로 마무리
    host.world.fighters[0].hp = 1000;
    host.world.fighters[1].hp = 10;
    host.world.fighters[0].x = 230; host.world.fighters[0].y = 112;
    host.world.fighters[1].x = 252; host.world.fighters[1].y = 112;
    hub.clock.advance(16.67); host.hostFrame(16.67);
    host.castLocal('a', 252, 112);
    for (let i = 0; i < 20; i++) { hub.clock.advance(16.67); host.hostFrame(16.67); }
    await flush();
    assert(host.world.over, 'KO triggered');
    eq(host.world.winner, 0);
    eq(host.hostState, 'ko');

    // KO 연출 후 finished
    hub.clock.advance(CONFIG.KO_MS + 100);
    host.hostFrame(16.67);
    await flush();
    eq(host.hostState, 'finished');
    eq(guest.meta.state, 'finished');
    eq(guest.meta.winnerUid, userA.uid);

    // 재대결: 양쪽 모두 다시 싸우기 → 2라운드 카운트다운
    guest.requestRematch();
    await flush();
    eq(host.hostState, 'finished');
    host.requestRematch();
    await flush();
    eq(host.hostState, 'countdown');
    eq(guest.meta.round, 2);
    eq(guest.meta.state, 'countdown');
    hub.clock.advance(CONFIG.COUNTDOWN_MS + 50);
    host.hostFrame(16.67);
    await flush();
    eq(host.hostState, 'fighting');
    eq(host.world.fighters[0].hp, 1000);
    eq(host.world.fighters[1].hp, 1000);
    eq(host.world.fighters[1].x, 254);

    // 게스트 나가기 → 방장 로비 복귀
    await guest.leave();
    await flush();
    eq(host.meta.state, 'lobby');
    eq(host.hostState, 'lobby');
    eq(events.host.oppLeft, 'left');
    eq(host.guestUid, null);

    // 방장 방 닫기 → 방 삭제
    await host.leave();
    eq(hub.get(host.root), null);
  });

  await test('1대1 통합: 방장이 방을 닫으면 게스트 onClosed(host-closed)', async () => {
    const hub = createMemoryHub();
    let closed = null;
    const host = await DuelSession.create({
      adapter: hub.adapterFor('h'), user: userA, name: 'H', charIndex: 0, callbacks: {}, rng: fixedRng(0.5),
    });
    const guest = await DuelSession.join({
      adapter: hub.adapterFor('g'), user: userB, code: host.code, name: 'G', charIndex: 2,
      callbacks: { onClosed: (r) => { closed = r; } }, rng: fixedRng(0.5),
    });
    await host.leave();
    await flush();
    eq(closed, 'host-closed');
  });

  await test('1대1 통합: 없는 방 코드는 NOT_FOUND, 정원 초과는 ROOM_FULL', async () => {
    const hub = createMemoryHub();
    let err1 = null;
    try { await DuelSession.join({ adapter: hub.adapterFor('x'), user: userB, code: 'ZZZZZZ', name: 'x', charIndex: 0, callbacks: {} }); } catch (e) { err1 = e; }
    assert(err1 && err1.code === 'NOT_FOUND', 'not found code=' + (err1 && err1.code));
    let errBad = null;
    try { await DuelSession.join({ adapter: hub.adapterFor('x'), user: userB, code: 'abc', name: 'x', charIndex: 0, callbacks: {} }); } catch (e) { errBad = e; }
    eq(errBad && errBad.code, 'BAD_CODE');
    const host = await DuelSession.create({ adapter: hub.adapterFor('h'), user: userA, name: 'H', charIndex: 0, callbacks: {}, rng: fixedRng(0.5) });
    await DuelSession.join({ adapter: hub.adapterFor('g1'), user: userB, code: host.code, name: 'G1', charIndex: 0, callbacks: {} });
    let errFull = null;
    try { await DuelSession.join({ adapter: hub.adapterFor('g2'), user: { uid: 'uid_third' }, code: host.code, name: 'G2', charIndex: 0, callbacks: {} }); } catch (e) { errFull = e; }
    eq(errFull && errFull.code, 'ROOM_FULL');
  });

  await test('1대1 통합: 상대 접속 끊김(onDisconnect online=false) 시 방장이 로비로 복귀', async () => {
    const hub = createMemoryHub();
    const ev = {};
    const host = await DuelSession.create({ adapter: hub.adapterFor('h'), user: userA, name: 'H', charIndex: 0, callbacks: { onOpponentLeft: (r) => { ev.left = r; } }, rng: fixedRng(0.5) });
    const guest = await DuelSession.join({ adapter: hub.adapterFor('g'), user: userB, code: host.code, name: 'G', charIndex: 1, callbacks: {} });
    await guest.setReady(true); await host.setReady(true); await flush();
    host.start(); await flush();
    hub.clock.advance(CONFIG.COUNTDOWN_MS + 50); host.hostFrame(16.67); await flush();
    eq(host.hostState, 'fighting');
    hub.simulateDisconnect('g');
    await flush();
    eq(ev.left, 'offline');
    eq(host.meta.state, 'lobby');
  });

  await test('1대1 통합: 카운트다운 중에는 스킬 발동 불가, 게스트 낙관적 쿨다운', async () => {
    const hub = createMemoryHub();
    const host = await DuelSession.create({ adapter: hub.adapterFor('h'), user: userA, name: 'H', charIndex: 0, callbacks: {}, rng: fixedRng(0.5) });
    const guest = await DuelSession.join({ adapter: hub.adapterFor('g'), user: userB, code: host.code, name: 'G', charIndex: 1, callbacks: {}, rng: fixedRng(0.5) });
    await guest.setReady(true); await host.setReady(true); await flush();
    host.start(); await flush();
    eq(guest.cast('q', 50, 100), false, 'countdown 중 cast 거부');
    hub.clock.advance(CONFIG.COUNTDOWN_MS + 50); host.hostFrame(16.67); await flush();
    eq(guest.cast('q', 50, 100), true);
    assert(guest.optimisticCd.q > 0, 'optimistic cd');
    eq(guest.cast('q', 50, 100), false, '연속 발동 차단');
  });

  await test('1대1 통합: 게스트 클릭 이동·상대 타겟 → 방장 시뮬레이션에서 자동 접근·자동 평타', async () => {
    const hub = createMemoryHub();
    const host = await DuelSession.create({ adapter: hub.adapterFor('h'), user: userA, name: 'H', charIndex: 0, callbacks: {}, rng: fixedRng(0.99) });
    const guest = await DuelSession.join({ adapter: hub.adapterFor('g'), user: userB, code: host.code, name: 'G', charIndex: 0, callbacks: {}, rng: fixedRng(0.99) });
    await guest.setReady(true); await host.setReady(true); await flush();
    host.start(); await flush();
    hub.clock.advance(CONFIG.COUNTDOWN_MS + 50); host.hostFrame(16.67); await flush();
    eq(host.hostState, 'fighting');

    const x0 = host.world.fighters[1].x;
    guest.setLocalInput({ go: { x: 180, y: 112 }, tg: false, ax: 66, ay: 112 });
    await flush();
    for (let i = 0; i < 80; i++) { hub.clock.advance(16.67); host.hostFrame(16.67); }
    await flush();
    assert(host.world.fighters[1].x < x0 - 15, '게스트 클릭 이동: ' + host.world.fighters[1].x);
    eq(host.world.fighters[1].moving, 0, '도착하면 걷기 모션 멈춤');
    approx(host.world.fighters[1].x, 180, 1.5, '클릭 지점 도착');

    guest.setLocalInput({ go: null, tg: true, ax: 66, ay: 112 });
    await flush();
    hub.clock.advance(16.67); host.hostFrame(16.67);
    await flush();
    assert(host.world.fighters[1].tg === true, '게스트 타겟 반영');
    for (let i = 0; i < 240; i++) { hub.clock.advance(16.67); host.hostFrame(16.67); }
    await flush();
    assert(host.world.fighters[0].hp < 1000, '게스트 자동 평타로 방장 피해: ' + host.world.fighters[0].hp);
    const view = guest.buildGuestView();
    const own = view.fighters[1];
    const d = Math.hypot(view.fighters[0].x - own.x, view.fighters[0].y - own.y);
    assert(d <= 41, '게스트 화면에서도 사거리 안: ' + d);
    eq(own.tg, true, '게스트 화면 타겟 표시');
    await host.leave();
  });

  // ── 6. 캔버스 안 스킬 칸·대상 테두리 렌더 ──
  await test('렌더: 캔버스 왼쪽 아래 네모난(20×20) 스킬 칸 5개 — 준비 시 노란 테두리, 쿨타임 시 회색 테두리', () => {
    const mkCv = () => {
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      return { cv, g };
    };
    const { g } = mkCv();
    drawSkillHud(g, 0, { a: 0, q: 0, w: 0, e: 0, r: 0 }, false);
    const px = (ctx, x, y) => { const d = ctx.getImageData(x, y, 1, 1).data; return d[0] + ',' + d[1] + ',' + d[2]; };
    for (let i = 0; i < 5; i++) {
      const x = 6 + i * 24, y = H - 26;
      eq(px(g, x, y), '255,209,102', `slot ${i} 왼쪽 위 테두리`);
      eq(px(g, x + 19, y + 19), '255,209,102', `slot ${i} 오른쪽 아래 테두리`);
      eq(px(g, x + 21, y), '0,0,0', `slot ${i} 사이 간격(20px 정사각형)`);
      eq(px(g, x, y + 20), '0,0,0', `slot ${i} 아래 여백`);
    }
    eq(px(g, 6 + 5 * 24, H - 26), '0,0,0', '칸은 다섯 개까지');

    const { g: g2 } = mkCv();
    drawSkillHud(g2, 0, { q: 600 }, false);
    eq(px(g2, 30, H - 26), '85,104,124', '쿨타임 중에는 회색 테두리');
  });
  await test('렌더: 타겟(tg) 잡힌 상대 도트 외곽에 빨간 테두리(#ff3b3b)', () => {
    const viewWith = (tg) => ({
      pvp: true, fr: 0, E: [], T: [], PT: [], dummy: null, mk: null,
      fighters: [
        { charIndex: 0, side: 0, x: 100, y: 112, ang: 0, hp: 1000, maxHp: 1000, swing: 0, hitFlash: 0, buff: 0, dead: false, moving: 0, cd: {}, tg: false },
        { charIndex: 1, side: 1, x: 220, y: 112, ang: Math.PI, hp: 1000, maxHp: 1000, swing: 0, hitFlash: 0, buff: 0, dead: false, moving: 0, cd: {}, tg },
      ],
    });
    const countRed = (tg) => {
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      drawWorld(g, viewWith(tg));
      const d = g.getImageData(0, 0, W, H).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i + 1] === 59 && d[i + 2] === 59) n++;
      return n;
    };
    eq(countRed(false), 0, '타겟 전에는 빨간 테두리 없음');
    const on = countRed(true);
    assert(on > 40, '빨간 테두리 픽셀 수: ' + on);
  });
  await test('렌더: 연습장 허수아비 타겟 빨간 테두리 + 클릭 이동 초록 링', () => {
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const view = {
      pvp: false, fr: 0, E: [], T: [], PT: [],
      dummy: { x: 215, y: 104, hp: 1000, fl: 0, sh: 0 },
      fighters: [{ charIndex: 0, side: 0, x: 80, y: 104, ang: 0, hp: 1000, maxHp: 1000, swing: 0, hitFlash: 0, buff: 0, dead: false, moving: 0, cd: {}, tg: true }],
      mk: { x: 120, y: 150, t: 20, c: '#7dff8a' },
      hud: { ci: 0, cd: {}, pvp: false },
    };
    drawWorld(g, view);
    const d = g.getImageData(0, 0, W, H).data;
    let red = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i + 1] === 59 && d[i + 2] === 59) red++;
    assert(red > 40, '허수아비 빨간 테두리: ' + red);
    eq(view.mk.t, 19, '클릭 이동 링이 그려지고 수명이 준다');
    // 캔버스 안 스킬 칸도 함께 그려졌는지
    const hudPx = g.getImageData(6, H - 26, 1, 1).data;
    eq(hudPx[0] + ',' + hudPx[1] + ',' + hudPx[2], '255,209,102', '캔버스 내 스킬 칸');
  });

  // 결과 출력
  const out = document.getElementById('out');
  const log = document.getElementById('log');
  const passed = results.filter((r) => r.ok).length;
  out.innerHTML = results.map((r) => `<span class="${r.ok ? 'ok' : 'fail'}">${r.ok ? 'PASS' : 'FAIL'} — ${r.name}</span>`).join('\n') + `\n\n총 ${results.length}개 중 ${passed}개 통과`;
  log.textContent = results.filter((r) => !r.ok).map((r) => `\n[${r.name}]\n${r.err}`).join('\n');
  window.__testResults = { total: results.length, passed, results };
  return window.__testResults;
}
