/**
 * src/duel.js — 1대1 실시간 대전 세션 (방장 권위 시뮬레이션)
 *
 * ─ 데이터 구조 (Firebase Realtime Database, 기본 루트 `dotArenaRooms/{code}`)
 *   meta            : { hostUid, hostName, state:'lobby'|'countdown'|'fighting'|'finished', round, winnerUid, startedAt, createdAt, updatedAt }
 *   lobby/{uid}     : { uid, name, charIndex, ready, rematch, online, joinedAt }
 *   input/{uid}     : { k, ax, ay, cs, ck, cax, cay, at }   ← 참가자가 자기 입력/스킬 발동을 기록
 *   state           : 압축 JSON 스냅샷 문자열 (방장만 기록, 참가자 모두 읽기)
 *
 * ─ 흐름
 *   방장이 두 참가자의 입력을 받아 World(pvp=true) 를 60Hz 로 돌리고 20Hz 로 스냅샷을 기록.
 *   게스트는 스냅샷을 보간해 렌더링하고, 자기 이동만 로컬 예측(뒤에서 보정)한다.
 */
import { CONFIG, roomPath } from './config.js';
import { CH, SKILL_KEYS } from './characters.js';
import { World, clamp, BOUNDS, W, H, cdTicks, advanceMove } from './sim.js';
import { packSnapshot, unpackSnapshot } from './snapshot.js';

export function duelError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

export function generateRoomCode(rng = Math.random, len = CONFIG.ROOM_CODE_LENGTH, chars = CONFIG.ROOM_CODE_CHARS) {
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(rng() * chars.length) % chars.length];
  return out;
}

export function normalizeCode(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CONFIG.ROOM_CODE_LENGTH);
}

export function isValidCode(s) {
  return /^[A-Z0-9]{6}$/.test(String(s || ''));
}

/** 이동 입력을 DB에 기록하는 최소 주기(ms). 입력이 바뀌면 즉시 보낸다. */
const INPUT_KEEPALIVE_MS = 200;

export function mapDbError(err) {
  const code = String(err && err.code || '');
  if (code.includes('PERMISSION_DENIED')) {
    return '데이터베이스 접근이 거부되었습니다. Firebase 콘솔에 firebase/database.rules.json 의 dotArenaRooms 규칙을 게시해야 1대1 대전을 사용할 수 있습니다.';
  }
  if (code.includes('auth/')) return '로그인이 필요합니다.';
  if (code.includes('NETWORK')) return '네트워크 연결을 확인해 주세요.';
  return '온라인 연결 중 문제가 발생했습니다. (' + (code || (err && err.message) || 'unknown') + ')';
}

const SPAWN = [{ x: 66, y: 112 }, { x: 254, y: 112 }];
const INTERP_DELAY_MS = 90;

export class DuelSession {
  constructor({ adapter, user, role, code = null, name, charIndex = 0, callbacks = {}, rng = Math.random, config = CONFIG }) {
    this.adapter = adapter;
    this.user = user;
    this.uid = user.uid;
    this.role = role;
    this.code = code;
    this.root = roomPath(code, config);
    this.name = String(name || '플레이어').slice(0, 16);
    this.charIndex = charIndex | 0;
    this.callbacks = callbacks;
    this.rng = rng;
    this.config = config;

    this.meta = null;
    this.lobby = {};
    this.closed = false;
    this.failed = false;
    this.unsubs = [];
    this.presenceCancel = null;

    // host
    this.hostState = 'lobby'; // lobby | countdown | fighting | ko | finished
    this.world = null;
    this.acc = 0;
    this.snapTick = 0;
    this.seq = 0;
    this.round = 1;
    this.guestUid = null;
    this.guestInputs = {};
    this.guestQueue = [];
    this.hostLocalInput = { go: null, tg: false, ax: 100, ay: 112 };
    this.koDeadline = 0;
    this._hadGuest = false;

    // guest
    this.localInput = { go: null, tg: false, ax: 200, ay: 112 };
    this.localMk = null;
    this.castSeq = 0;
    this.lastInputSent = 0;
    this.snapshots = [];
    this.latestSnap = null;
    this.pred = { x: SPAWN[1].x, y: SPAWN[1].y, init: false };
    this.lastPredSeq = -1;
    this.lastGuestFrame = 0;
    this.guestTexts = [];
    this.guestTextIds = new Set();
    this.guestPT = [];
    this.guestFr = 0;
    this.optimisticCd = { a: 0, q: 0, w: 0, e: 0, r: 0 };
    this.rematchVoted = false;
  }

  // ── 생성 / 입장 ─────────────────────────────────────────────
  static async create({ adapter, user, name, charIndex, callbacks, rng, config = CONFIG }) {
    let code = null;
    for (let i = 0; i < 10; i++) {
      const cand = generateRoomCode(rng, config.ROOM_CODE_LENGTH, config.ROOM_CODE_CHARS);
      let taken = null;
      try { taken = await adapter.get(`${roomPath(cand, config)}/meta`); } catch (e) { throw duelError('DB', mapDbError(e)); }
      if (!taken) { code = cand; break; }
    }
    if (!code) code = generateRoomCode(rng, config.ROOM_CODE_LENGTH, config.ROOM_CODE_CHARS);
    const s = new DuelSession({ adapter, user, role: 'host', code, name, charIndex, callbacks, rng, config });
    try {
      const now = adapter.now();
      const meta = {
        v: 1, hostUid: s.uid, hostName: s.name, state: 'lobby', round: 1,
        winnerUid: '', createdAt: now, updatedAt: now, startedAt: 0,
      };
      await adapter.set(`${s.root}/meta`, meta);
      await adapter.update(`${s.root}/lobby/${s.uid}`, {
        uid: s.uid, name: s.name, charIndex: s.charIndex, ready: false, rematch: false, online: true, joinedAt: now,
      });
      s.meta = meta;
      s.lobby = { [s.uid]: { uid: s.uid, name: s.name, charIndex: s.charIndex, ready: false, rematch: false, online: true } };
      s._attach();
      s._bindPresence();
      return s;
    } catch (e) {
      if (e && e.code === 'DB') throw e;
      try { await adapter.remove(`${s.root}`); } catch { /* ignore */ }
      throw duelError('DB', mapDbError(e));
    }
  }

  static async join({ adapter, user, code, name, charIndex, callbacks, rng, config = CONFIG }) {
    const c = normalizeCode(code);
    if (!isValidCode(c)) throw duelError('BAD_CODE', '방 코드는 영문·숫자 6자리입니다.');
    const base = roomPath(c, config);
    let meta, lobby;
    try {
      meta = await adapter.get(`${base}/meta`);
      if (!meta) throw duelError('NOT_FOUND', '방을 찾을 수 없습니다. 코드를 확인해 주세요.');
      lobby = (await adapter.get(`${base}/lobby`)) || {};
    } catch (e) {
      if (e && (e.code === 'NOT_FOUND' || e.code === 'BAD_CODE')) throw e;
      throw duelError('DB', mapDbError(e));
    }
    const others = Object.keys(lobby).filter((u) => u !== user.uid);
    const hasGuest = others.some((u) => u !== meta.hostUid);
    if (hasGuest) throw duelError('ROOM_FULL', '방이 가득 찼습니다. 새 방을 만들거나 다른 코드로 입장해 주세요.');
    if (meta.state !== 'lobby') throw duelError('ROOM_BUSY', '이미 대전 중인 방입니다. 잠시 후 다시 시도해 주세요.');
    const s = new DuelSession({ adapter, user, role: 'guest', code: c, name, charIndex, callbacks, rng, config });
    try {
      const now = adapter.now();
      await adapter.update(`${base}/lobby/${s.uid}`, {
        uid: s.uid, name: s.name, charIndex: s.charIndex, ready: false, rematch: false, online: true, joinedAt: now,
      });
      s.meta = meta;
      s.lobby = { ...lobby, [s.uid]: { uid: s.uid, name: s.name, charIndex: s.charIndex, ready: false, rematch: false, online: true } };
      s._attach();
      s._bindPresence();
      return s;
    } catch (e) {
      try { await adapter.remove(`${base}/lobby/${s.uid}`); } catch { /* ignore */ }
      throw duelError('DB', mapDbError(e));
    }
  }

  _attach() {
    this._sub(`${this.root}/meta`, (v) => this._onMeta(v));
    this._sub(`${this.root}/lobby`, (v) => this._onLobby(v));
    if (this.role === 'guest') this._sub(`${this.root}/state`, (v) => this._onState(v));
    else this._sub(`${this.root}/input`, (v) => this._onInputs(v));
  }

  _sub(path, cb) {
    let un;
    try {
      un = this.adapter.onValue(path, (v, err) => {
        if (err) { this._fail(err); return; }
        if (this.closed) return;
        cb(v);
      });
    } catch (e) { this._fail(e); return; }
    if (typeof un === 'function') this.unsubs.push(un);
  }

  _bindPresence() {
    try { this.presenceCancel = this.adapter.onDisconnectSet(`${this.root}/lobby/${this.uid}/online`, false); } catch { /* ignore */ }
  }

  _detach() {
    for (const un of this.unsubs) { try { un(); } catch { /* ignore */ } }
    this.unsubs = [];
    if (this.presenceCancel) { try { this.presenceCancel(); } catch { /* ignore */ } this.presenceCancel = null; }
  }

  _fail(err) {
    if (this.closed || this.failed) return;
    this.failed = true;
    this.callbacks.onError?.(mapDbError(err), err);
  }

  // ── 수신 처리 ───────────────────────────────────────────────
  _onMeta(v) {
    if (v == null) {
      if (this.role === 'guest') this._closed('host-closed');
      return;
    }
    const prev = this.meta;
    this.meta = v;
    if (this.role === 'guest' && prev && prev.state !== v.state) {
      if (v.state === 'countdown' || v.state === 'fighting') {
        // 새 라운드 시작 → 예측 위치/텍스트 초기화
        if (v.state === 'countdown') {
          this.rematchVoted = false;
          this._resetGuestRound();
        }
      }
    }
    if (this.role === 'host') {
      const guestEntry = this.guestUid ? (this.lobby || {})[this.guestUid] : null;
      if (this.hostState === 'finished' && guestEntry && guestEntry.rematch && (this.lobby[this.uid] || {}).rematch) {
        if (v.state === 'finished') this._startCountdown((v.round || 1) + 1);
      }
    }
    this.callbacks.onMeta?.(v, prev);
  }

  _onLobby(v) {
    const prevLobby = this.lobby || {};
    this.lobby = v || {};
    if (this.role === 'host') {
      const guestUid = Object.keys(this.lobby).find((u) => u !== this.uid && u !== this.meta?.hostUid) || (this.meta && Object.keys(this.lobby).find((u) => u !== this.meta.hostUid)) || null;
      const prevGuest = this.guestUid;
      if (guestUid) { this.guestUid = guestUid; this._hadGuest = true; }
      else if (prevGuest) {
        // 상대가 나감
        this.guestUid = null;
        this._hadGuest = false;
        this._onGuestLeft('left');
      }
      if (this.guestUid) {
        const g = this.lobby[this.guestUid];
        if (g && g.online === false && this.hostState !== 'lobby') this._onGuestLeft('offline');
      }
      if (this.hostState === 'finished' && this.guestUid) {
        const me = this.lobby[this.uid], g = this.lobby[this.guestUid];
        if (me && me.rematch && g && g.rematch && this.meta && this.meta.state === 'finished') {
          this._startCountdown((this.meta.round || 1) + 1);
        }
      }
    } else {
      const hostUid = this.meta?.hostUid;
      const host = hostUid ? this.lobby[hostUid] : null;
      if (host && host.online === false) this.callbacks.onHostOffline?.();
    }
    this.callbacks.onLobby?.(this.lobby, prevLobby);
  }

  _onInputs(v) {
    if (!v || typeof v !== 'object') return;
    for (const [uid, inp] of Object.entries(v)) {
      if (uid === this.uid || !inp || typeof inp !== 'object') continue;
      const prev = this.guestInputs[uid];
      const prevCs = prev ? Number(prev.cs) || 0 : 0;
      if (Number(inp.cs) > prevCs && typeof inp.ck === 'string' && SKILL_KEYS.includes(inp.ck)) {
        if (this.guestQueue.length < 12) {
          this.guestQueue.push({ key: inp.ck, ax: Number(inp.cax ?? inp.ax), ay: Number(inp.cay ?? inp.ay) });
        }
      }
      this.guestInputs[uid] = inp;
      if (!this.guestUid) this.guestUid = uid;
    }
  }

  _onState(raw) {
    const data = unpackSnapshot(raw);
    if (!data) return;
    const now = this.adapter.now();
    const prev = this.latestSnap;
    this.snapshots.push({ t: now, d: data });
    if (this.snapshots.length > 10) this.snapshots.shift();
    this.latestSnap = data;
    // 새로 나타난 대미지 텍스트 → 로컬 파티클/사운드 힌트
    for (const tx of data.t) {
      if (!this.guestTextIds.has(tx.id)) {
        this.guestTextIds.add(tx.id);
        this.guestTexts.push({ ...tx });
        const n = tx.cr ? 12 : 5;
        for (let i = 0; i < n; i++) this.guestPT.push({ x: tx.x + Math.random() * 10 - 5, y: tx.y + 6, vx: Math.random() * 5 - 2.5, vy: -Math.random() * 2.5 - 0.4, t: 20, c: tx.cr ? '#ff5a3d' : '#fff6d8' });
        if (!tx.v.includes('K.O.')) this.callbacks.onRemoteHit?.(tx.v, !!tx.cr);
      }
    }
    if (data.st === 2 && (!prev || prev.st !== 2)) this.callbacks.onRemoteKo?.(data.w);
    this.callbacks.onSnapshot?.(data, prev);
  }

  _closed(reason) {
    if (this.closed) return;
    this.closed = true;
    this._detach();
    this.callbacks.onClosed?.(reason);
  }

  _onGuestLeft(reason) {
    if (this.hostState === 'countdown' || this.hostState === 'fighting' || this.hostState === 'ko' || this.hostState === 'finished') {
      const now = this.adapter.now();
      this.hostState = 'lobby';
      if (this.meta && this.meta.state !== 'lobby') {
        this.adapter.update(`${this.root}/meta`, { state: 'lobby', winnerUid: '', updatedAt: now }).catch((e) => this._fail(e));
        this.meta = { ...this.meta, state: 'lobby', winnerUid: '' };
      }
      this.world = null;
      this.callbacks.onOpponentLeft?.(reason);
    }
  }

  // ── 로비 조작 ───────────────────────────────────────────────
  _updateOwnLobby(patch) {
    if (this.closed) return Promise.resolve();
    return Promise.resolve(this.adapter.update(`${this.root}/lobby/${this.uid}`, patch)).catch((e) => this._fail(e));
  }

  setChar(idx) {
    idx = clamp(idx | 0, 0, CH.length - 1);
    this.charIndex = idx;
    if (this.lobby[this.uid]) this.lobby[this.uid].charIndex = idx;
    return this._updateOwnLobby({ charIndex: idx });
  }

  setReady(ready) {
    if (this.lobby[this.uid]) this.lobby[this.uid].ready = !!ready;
    return this._updateOwnLobby({ ready: !!ready });
  }

  setName(name) {
    const n = String(name || '').trim().slice(0, 16) || '플레이어';
    this.name = n;
    return this._updateOwnLobby({ name: n });
  }

  canStart() {
    if (this.role !== 'host' || this.closed) return false;
    const me = this.lobby[this.uid], g = this.guestUid ? this.lobby[this.guestUid] : null;
    return !!(me && me.ready && g && g.ready && g.online !== false && this.meta && this.meta.state === 'lobby' && this.hostState === 'lobby');
  }

  start() {
    if (!this.canStart()) return false;
    this._startCountdown(this.meta.round || 1);
    return true;
  }

  _startCountdown(round) {
    const lob = this.lobby || {};
    const hostEntry = lob[this.uid] || { charIndex: this.charIndex };
    const guestEntry = this.guestUid ? lob[this.guestUid] : null;
    if (!guestEntry) return;
    const world = new World({ pvp: true, rng: this.rng, hooks: this._worldHooks() });
    world.addFighter(clamp(hostEntry.charIndex | 0, 0, 2), SPAWN[0].x, SPAWN[0].y, 0);
    world.addFighter(clamp(guestEntry.charIndex | 0, 0, 2), SPAWN[1].x, SPAWN[1].y, 1);
    this.world = world;
    this.acc = 0; this.snapTick = 0; this.seq = 0;
    this.guestQueue = []; this.guestInputs = {};
    this.round = round;
    const now = this.adapter.now();
    const startedAt = now + this.config.COUNTDOWN_MS;
    this.hostState = 'countdown';
    const patch = { state: 'countdown', round, winnerUid: '', startedAt, updatedAt: now };
    this.meta = { ...(this.meta || {}), ...patch };
    this.adapter.update(`${this.root}/meta`, patch).catch((e) => this._fail(e));
    if (this.guestUid) this._updateLobbyOf(this.guestUid, { rematch: false, ready: true });
    this._updateOwnLobby({ rematch: false, ready: true });
    this.callbacks.onMeta?.(this.meta);
  }

  _updateLobbyOf(uid, patch) {
    return Promise.resolve(this.adapter.update(`${this.root}/lobby/${uid}`, patch)).catch(() => {});
  }

  _worldHooks() {
    return {
      onHit: (d, cr) => this.callbacks.onHit?.(d, cr),
      onCast: (k, ci) => this.callbacks.onCast?.(k, ci),
      onKo: (w) => this.callbacks.onKo?.(w),
    };
  }

  requestRematch() {
    if (this.closed) return;
    this.rematchVoted = true;
    if (this.lobby[this.uid]) this.lobby[this.uid].rematch = true;
    this._updateOwnLobby({ rematch: true });
    this.callbacks.onMeta?.(this.meta);
  }

  // ── 전투: 방장 ──────────────────────────────────────────────
  /** 방장 입력: 클릭 이동 지점(go) · 상대 타겟(tg) · 마우스 조준(ax, ay) */
  setHostInput(input) {
    const o = input || {};
    this.hostLocalInput = {
      go: o.go ? { x: clamp(Number(o.go.x) || 0, 0, W), y: clamp(Number(o.go.y) || 0, 0, H) } : null,
      tg: !!o.tg,
      ax: clamp(Number(o.ax) || 0, 0, W),
      ay: clamp(Number(o.ay) || 0, 0, H),
    };
  }

  castLocal(key, ax, ay) {
    if (this.role !== 'host' || !this.world || this.hostState !== 'fighting' || this.closed) return false;
    if (!SKILL_KEYS.includes(key)) return false;
    return this.world.cast(0, key, clamp(ax, 0, W), clamp(ay, 0, H));
  }

  hostFrame(dtMs) {
    if (this.role !== 'host' || this.closed || !this.meta) return;
    const now = this.adapter.now();
    if (this.hostState === 'countdown') {
      if (now >= (this.meta.startedAt || 0)) {
        this.hostState = 'fighting';
        this.meta = { ...this.meta, state: 'fighting' };
        this.adapter.update(`${this.root}/meta`, { state: 'fighting', updatedAt: now }).catch((e) => this._fail(e));
        this.callbacks.onMeta?.(this.meta);
      }
      return;
    }
    if (this.hostState === 'fighting') {
      if (!this.world) return;
      this.acc += Math.min(Math.max(dtMs || 16.67, 0), 100);
      const tickMs = 1000 / 60;
      let steps = 0;
      while (this.acc >= tickMs && steps < 6) {
        this._hostTick();
        this.acc -= tickMs;
        steps++;
        if (this.world.over) break;
      }
      if (this.world.over) {
        this.hostState = 'ko';
        this.koDeadline = now + this.config.KO_MS;
        this._writeSnapshot();
      }
      return;
    }
    if (this.hostState === 'ko') {
      // KO 연출 시간 동안 텍스트/파티클만 조금 더 진행
      if (this.world) {
        const steps = Math.min(3, (dtMs || 16.67) / 16.67 | 0);
        for (let i = 0; i < steps; i++) {
          this.world.step();
          if (++this.snapTick % this.config.SNAPSHOT_EVERY_TICKS === 0) this._writeSnapshot();
        }
      }
      if (now >= this.koDeadline) {
        const winnerUid = this.world.winner === 0 ? this.uid : (this.guestUid || '');
        this.hostState = 'finished';
        this.meta = { ...this.meta, state: 'finished', winnerUid };
        this.adapter.update(`${this.root}/meta`, { state: 'finished', winnerUid, updatedAt: now }).catch((e) => this._fail(e));
        this._writeSnapshot();
        this.callbacks.onMeta?.(this.meta);
      }
      return;
    }
    if (this.hostState === 'finished') {
      // 최종 스냅샷은 finished 진입 시 한 번 기록했으므로 추가 전송 없음
      return;
    }
  }

  _hostTick() {
    const w = this.world;
    const f0 = w.fighters[0], f1 = w.fighters[1];
    const hi = this.hostLocalInput;
    f0.go = hi.go ? { x: hi.go.x, y: hi.go.y } : null;
    f0.tg = !!hi.tg;
    if (!f0.dead) f0.ang = Math.atan2(hi.ay - f0.y, hi.ax - f0.x);

    const gi = this.guestUid ? this.guestInputs[this.guestUid] : null;
    if (gi) {
      const gx = gi.gx == null ? NaN : Number(gi.gx);
      const gy = gi.gy == null ? NaN : Number(gi.gy);
      f1.go = Number.isFinite(gx) && Number.isFinite(gy) ? { x: clamp(gx, 0, W), y: clamp(gy, 0, H) } : null;
      f1.tg = !!(gi.tg === 1 || gi.tg === true || gi.tg === '1');
      if (!f1.dead && Number.isFinite(Number(gi.ax)) && Number.isFinite(Number(gi.ay))) {
        f1.ang = Math.atan2(Number(gi.ay) - f1.y, Number(gi.ax) - f1.x);
      }
    } else {
      f1.go = null; f1.tg = false;
    }
    while (this.guestQueue.length) {
      const c = this.guestQueue.shift();
      if (c && SKILL_KEYS.includes(c.key)) {
        w.cast(1, c.key, clamp(Number.isFinite(c.ax) ? c.ax : f1.x, 0, W), clamp(Number.isFinite(c.ay) ? c.ay : f1.y, 0, H));
      }
    }
    w.step();
    this.snapTick++;
    if (this.snapTick % this.config.SNAPSHOT_EVERY_TICKS === 0) this._writeSnapshot();
  }

  _writeSnapshot() {
    if (!this.world) return;
    this.seq++;
    let json;
    try { json = packSnapshot(this.world, this.seq); } catch { return; }
    Promise.resolve(this.adapter.set(`${this.root}/state`, json)).catch((e) => this._fail(e));
  }

  /** 테스트/디버그용: 현재 라운드를 즉시 시작 상태로 (ko 시간 등) */
  getHostView() {
    return this.world;
  }

  // ── 전투: 게스트 ────────────────────────────────────────────
  /** 게스트 입력: 클릭 이동 지점(go) · 상대 타겟(tg) · 마우스 조준(ax, ay) */
  setLocalInput(input) {
    if (this.role !== 'guest' || this.closed) return;
    const o = input || {};
    const go = o.go ? { x: clamp(Number(o.go.x) || 0, 0, W), y: clamp(Number(o.go.y) || 0, 0, H) } : null;
    const ax = clamp(Number(o.ax) || 0, 0, W);
    const ay = clamp(Number(o.ay) || 0, 0, H);
    const prev = this.localInput;
    this.localInput = { go, tg: !!o.tg, ax, ay };
    const moved = (!prev.go) !== (!go)
      || (go && prev.go && (Math.abs(go.x - prev.go.x) > 0.5 || Math.abs(go.y - prev.go.y) > 0.5));
    const changed = moved || this.localInput.tg !== prev.tg
      || Math.abs(ax - prev.ax) > 1 || Math.abs(ay - prev.ay) > 1;
    const now = this.adapter.now();
    if (changed || now - this.lastInputSent >= INPUT_KEEPALIVE_MS) this._sendInput();
  }

  _sendInput(extra = null) {
    if (this.role !== 'guest' || this.closed) return;
    const now = this.adapter.now();
    this.lastInputSent = now;
    const go = this.localInput.go;
    const payload = {
      gx: go ? Math.round(go.x * 10) / 10 : null,
      gy: go ? Math.round(go.y * 10) / 10 : null,
      tg: this.localInput.tg ? 1 : 0,
      ax: Math.round(this.localInput.ax * 10) / 10,
      ay: Math.round(this.localInput.ay * 10) / 10,
      cs: this.castSeq,
      at: now,
      ...(extra || {}),
    };
    Promise.resolve(this.adapter.update(`${this.root}/input/${this.uid}`, payload)).catch((e) => this._fail(e));
  }

  cast(key, ax, ay) {
    if (this.role !== 'guest' || this.closed) return false;
    if (!SKILL_KEYS.includes(key)) return false;
    const snap = this.latestSnap;
    const own = snap ? snap.p[1] : null;
    const ch = CH[this.charIndex] || CH[0];
    const skill = ch.sk[key];
    if (!skill) return false;
    if (this.meta?.state !== 'fighting') return false;
    if (this.optimisticCd[key] > 0) return false;
    if (own && own.dead) return false;
    const cx = clamp(Number(ax) || 0, 0, W), cy = clamp(Number(ay) || 0, 0, H);
    this.castSeq++;
    this.optimisticCd[key] = cdTicks(skill, key, true);
    this._sendInput({ ck: key, cax: Math.round(cx * 10) / 10, cay: Math.round(cy * 10) / 10 });
    this.callbacks.onCast?.(key, this.charIndex);
    return true;
  }

  _resetGuestRound() {
    this.snapshots = [];
    this.latestSnap = null;
    this.pred = { x: SPAWN[1].x, y: SPAWN[1].y, init: false };
    this.lastPredSeq = -1;
    this.guestTexts = [];
    this.guestTextIds = new Set();
    this.guestPT = [];
    this.localMk = null;
    this.localInput = { go: null, tg: false, ax: this.localInput.ax, ay: this.localInput.ay };
    this.optimisticCd = { a: 0, q: 0, w: 0, e: 0, r: 0 };
  }

  _lobbyChar(uid, fallbackIdx) {
    const e = this.lobby && uid ? this.lobby[uid] : null;
    const idx = e && Number.isFinite(e.charIndex) ? e.charIndex : fallbackIdx;
    return clamp(idx | 0, 0, CH.length - 1);
  }

  /** 게스트 렌더링용 뷰 생성 (보간 + 자기 위치 예측) */
  buildGuestView() {
    const now = this.adapter.now();
    const meta = this.meta || {};
    const hostUid = meta.hostUid;
    const hostChar = this._lobbyChar(hostUid, 0);
    const guestChar = this._lobbyChar(this.uid, this.charIndex);
    const baseFighters = () => [
      { charIndex: hostChar, side: 0, x: SPAWN[0].x, y: SPAWN[0].y, ang: 0, hp: 1000, maxHp: 1000, swing: 0, hitFlash: 0, buff: 0, dead: false, moving: 0, dash: 0, cd: {}, tg: false, go: null },
      { charIndex: guestChar, side: 1, x: SPAWN[1].x, y: SPAWN[1].y, ang: Math.PI, hp: 1000, maxHp: 1000, swing: 0, hitFlash: 0, buff: 0, dead: false, moving: 0, dash: 0, cd: {}, tg: false, go: null },
    ];
    const dtMs = Math.min(60, Math.max(0, now - (this.lastGuestFrame || now)));
    this.lastGuestFrame = now;
    this.guestFr++;

    // 낙관적 쿨다운 감소
    for (const k of SKILL_KEYS) if (this.optimisticCd[k] > 0) this.optimisticCd[k] = Math.max(0, this.optimisticCd[k] - dtMs / (1000 / 60));

    // 로컬 텍스트/파티클 애니메이션
    for (let i = this.guestTexts.length; i--;) {
      const t = this.guestTexts[i];
      t.y -= 0.5 * (dtMs / 16.67);
      t.t -= dtMs / 16.67;
      if (t.t <= 0) { this.guestTexts.splice(i, 1); }
    }
    for (let i = this.guestPT.length; i--;) {
      const q = this.guestPT[i];
      q.x += q.vx * (dtMs / 16.67); q.y += q.vy * (dtMs / 16.67); q.vy += 0.15 * (dtMs / 16.67);
      q.t -= dtMs / 16.67;
      if (q.t <= 0) this.guestPT.splice(i, 1);
    }

    const snaps = this.snapshots;
    const myMk = this.localMk && this.localMk.t > 0 ? this.localMk : null;
    if (!snaps.length) {
      return { pvp: true, fr: this.guestFr, fighters: baseFighters(), E: [], T: this.guestTexts, PT: this.guestPT, over: false, winner: -1, dummy: null, mk: myMk };
    }
    const L = snaps[snaps.length - 1].d;
    const targetT = now - INTERP_DELAY_MS;
    let s0 = null, s1 = null, alpha = 1;
    for (let i = 0; i < snaps.length - 1; i++) {
      if (snaps[i].t <= targetT && targetT <= snaps[i + 1].t) {
        s0 = snaps[i].d; s1 = snaps[i + 1].d;
        alpha = clamp((targetT - snaps[i].t) / Math.max(1, snaps[i + 1].t - snaps[i].t), 0, 1);
        break;
      }
    }
    if (!s0) {
      if (targetT < snaps[0].t) { s0 = snaps[0].d; s1 = snaps[0].d; alpha = 0; }
      else { s0 = snaps.length >= 2 ? snaps[snaps.length - 2].d : L; s1 = L; alpha = 1; }
    }
    const curSnap = s1 || L;
    const lerp = (a, b) => a + (b - a) * alpha;
    const fighters = [0, 1].map((i) => {
      const cur = curSnap.p[i] || {};
      const old = s0 && s0.p ? s0.p[i] : null;
      const f = {
        charIndex: i === 0 ? hostChar : guestChar,
        side: i,
        x: old ? lerp(old.x, cur.x) : cur.x,
        y: old ? lerp(old.y, cur.y) : cur.y,
        ang: cur.ang || 0,
        hp: cur.hp, maxHp: 1000,
        swing: cur.swing || 0, hitFlash: cur.hitFlash || 0, buff: cur.buff || 0,
        dead: !!cur.dead, moving: cur.moving || 0, dash: cur.dash || 0,
        cd: cur.cd || {},
        tg: !!cur.tg,
        go: null,
      };
      return f;
    });

    // 내 캐릭터(게스트 = index 1): 로컬 예측 + 보정
    const ownHost = curSnap.p[1] || L.p[1] || {};
    if (this.meta?.state === 'fighting' || curSnap.st === 2) {
      if (!this.pred.init) { this.pred.x = ownHost.x; this.pred.y = ownHost.y; this.pred.init = true; this.lastPredSeq = L.s; }
      if (!ownHost.dead) {
        const ch = CH[guestChar];
        const sp = ch.spd * (ownHost.buff > 0 ? 1.5 : 1);
        const predF = { x: this.pred.x, y: this.pred.y, charIndex: guestChar, go: this.localInput.go, tg: this.localInput.tg, ang: fighters[1].ang };
        const opp = curSnap.p[0] ? { x: curSnap.p[0].x, y: curSnap.p[0].y } : null;
        this.pred.x = predF.x; this.pred.y = predF.y;
        if (advanceMove(predF, opp, sp, dtMs / (1000 / 60))) {
          this.pred.x = predF.x; this.pred.y = predF.y;
          fighters[1].moving = 1;
        }
        this.pred.x = clamp(this.pred.x, BOUNDS.x0, BOUNDS.x1);
        this.pred.y = clamp(this.pred.y, BOUNDS.y0, BOUNDS.y1);
        if (L.s !== this.lastPredSeq) {
          this.lastPredSeq = L.s;
          const err = Math.hypot(this.pred.x - ownHost.x, this.pred.y - ownHost.y);
          if (err > 30) { this.pred.x = ownHost.x; this.pred.y = ownHost.y; }
          else { this.pred.x += (ownHost.x - this.pred.x) * 0.25; this.pred.y += (ownHost.y - this.pred.y) * 0.25; }
        }
      } else {
        this.pred.x = ownHost.x; this.pred.y = ownHost.y;
      }
      fighters[1].x = this.pred.x;
      fighters[1].y = this.pred.y;
      // 조준 각도는 내 커서 기준으로 즉시 반영
      fighters[1].ang = Math.atan2(this.localInput.ay - this.pred.y, this.localInput.ax - this.pred.x);
      // 타겟 여부는 내 클릭이 즉시 반영(상대 쪽 표시가 바로 뜨도록)
      fighters[1].tg = !!this.localInput.tg;
    }

    // 이펙트 보간 (id 매칭)
    const prevE = new Map();
    if (s0 && s0.e) for (const e of s0.e) prevE.set(e.id, e);
    const E = (curSnap.e || []).map((e) => {
      const pe = prevE.get(e.id);
      if (!pe) return e;
      return { ...e, x: pe.x + (e.x - pe.x) * alpha, y: pe.y + (e.y - pe.y) * alpha };
    });

    return {
      pvp: true,
      fr: curSnap.f || this.guestFr,
      fighters,
      E,
      T: this.guestTexts,
      PT: this.guestPT,
      over: curSnap.st === 2,
      winner: curSnap.w,
      dummy: null,
      mk: myMk || (curSnap.k ? { x: curSnap.k[0], y: curSnap.k[1], t: curSnap.k[2], c: '#7dff8a' } : null),
    };
  }

  // ── 종료 ────────────────────────────────────────────────────
  async leave() {
    if (this.closed) { this._detach(); return; }
    this.closed = true;
    this._detach();
    try {
      if (this.role === 'host') await this.adapter.remove(this.root);
      else {
        await Promise.resolve(this.adapter.remove(`${this.root}/lobby/${this.uid}`)).catch(() => {});
        await Promise.resolve(this.adapter.remove(`${this.root}/input/${this.uid}`)).catch(() => {});
      }
    } catch { /* ignore */ }
  }

  /** 방장: 연결 끊긴 상대를 로비에서 내보낸다 */
  async kickGuest() {
    if (this.role !== 'host' || !this.guestUid) return;
    const g = this.guestUid;
    try {
      await this.adapter.remove(`${this.root}/lobby/${g}`);
      await this.adapter.remove(`${this.root}/input/${g}`);
    } catch { /* ignore */ }
    this.guestUid = null;
  }
}
