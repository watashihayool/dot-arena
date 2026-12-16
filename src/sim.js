/**
 * src/sim.js — 도트 아레나 전투 시뮬레이션 (연습장 + 1대1 공용)
 *
 * 원본 도트 아레나의 전투 로직(스킬 정의·판정·이펙트·초당 피해 계산)을
 * World 클래스로 옮기고, 1대1(pvp)에서는 HP 1000·크리티컬·넉백·KO 를 추가한다.
 *
 * 조작은 연습장·1대1 모두 **원본 그대로** 한 가지 틀을 쓴다.
 *   · 클릭(좌/우 모두)으로 이동        → f.go = {x, y}
 *   · 상대를 클릭하면 타겟 고정        → f.tg = true
 *     → 평타 사거리(ch.rng)까지 스스로 다가가서 자동 평타
 *   · 마우스로 조준해 Q W E R 스킬
 */
import { CH, SKILL_KEYS } from './characters.js';

export const W = 320, H = 180;
export const DX = 215, DY = 104, DR = 14; // 연습장 허수아비 (원본 좌표)
export const BOUNDS = { x0: 12, x1: W - 12, y0: 48, y1: H - 18 };
export const CRIT = 0.25;
export const CRIT_MULT = 1.75;
export const PVP_SCALE = 3;
export const HIT_R = 10;
/** 클릭 이동 지점에 퍼지는 초록 링 (원본 p.mk 색) */
export const RING_COLOR = '#7dff8a';
/** 타겟을 잡았을 때 상대 테두리 색 (원본 p.tg 빨간 표시) */
export const TARGET_COLOR = '#ff3b3b';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 스킬 쿨타임(틱, 60틱=1초). 연습장은 원본 배율(일반 ×2, 궁극 ×3), 1대1은 기본 쿨다운. */
export function cdTicks(skill, key, pvp) {
  if (pvp) return Math.max(1, Math.round(skill.cd * 60 * (key === 'r' ? 1.25 : 1)));
  if (key === 'a') return Math.max(1, Math.round(skill.cd * 60));
  return Math.round(skill.cd * 60 * (key === 'r' ? 3 : 2));
}

/**
 * 클릭 이동 / 타겟 접근 이동 (원본 upd() 의 이동 부분을 그대로 함수로 뺀 것)
 *   · f.tg 이고 상대가 사거리(ch.rng) 밖이면 상대에게 다가간다.
 *   · 아니면 f.go(클릭 지점)로 걸어가고, 도착하면 f.go 를 비운다.
 * sp 는 이번 틱에 움직일 거리(px). scale 은 게스트 예측용 배율.
 * 움직였으면 true.
 */
export function advanceMove(f, opp, sp, scale = 1) {
  const ch = CH[f.charIndex];
  let gx = null, gy = null;
  if (f.tg && opp) {
    if (Math.hypot(opp.x - f.x, opp.y - f.y) > ch.rng) { gx = opp.x; gy = opp.y; }
  } else if (f.go) {
    gx = f.go.x; gy = f.go.y;
  }
  if (gx == null) return false;
  const gd = Math.hypot(gx - f.x, gy - f.y) || 1;
  const step = sp * scale;
  if (gd <= step && !f.tg) {
    // 도착(또는 이미 그 자리)이면 걷는 모션 없이 멈춘다
    f.x = gx; f.y = gy; f.go = null;
    return false;
  }
  f.x += ((gx - f.x) / gd) * step;
  f.y += ((gy - f.y) / gd) * step;
  f.ang = Math.atan2(gy - f.y, gx - f.x);
  return true;
}

const EFFECT_DEFAULTS = {
  id: 0, owner: 0, kind: 'a', x: 0, y: 0, vx: 0, vy: 0, r: 6, dmg: 0, life: 30, delay: 0,
  col: '#ffffff', tick: 6, age: 0, hit: 0, kb: 0, pierce: 0, crit: 0, fall: 0, exp: null, pvpDmg: null,
};

export class World {
  constructor({ pvp = false, rng = Math.random, hooks = {} } = {}) {
    this.pvp = pvp;
    this.rng = rng;
    this.hooks = hooks;
    this.fighters = [];
    this.E = [];
    this.T = [];
    this.PT = [];
    this.hist = [];
    this.total = 0;
    this.fr = 0;
    this.nextId = 1;
    this.over = false;
    this.winner = -1;
    this.koAt = 0;
    this.dummy = { x: DX, y: DY, hp: 1000, fl: 0, sh: 0 };
    this.mk = null; // 클릭 이동 링 (원본 p.mk)
  }

  addFighter(charIndex, x, y, side = 0) {
    const f = {
      idx: this.fighters.length,
      charIndex,
      side,
      x, y,
      ang: side ? Math.PI : 0,
      hp: 1000, maxHp: 1000,
      cd: {},
      swing: 0, buff: 0, dash: 0, dvx: 0, dvy: 0,
      kbx: 0, kby: 0, hitFlash: 0, dead: false,
      go: null, tg: false,   // 클릭 이동 지점 / 상대 타겟 고정 (원본 p.mv · p.tg)
      moving: 0,
    };
    this.fighters.push(f);
    return f;
  }

  /** f 가 노리는 상대(연습장은 허수아비, 1대1은 반대편 파이터)의 좌표 */
  opponentOf(f) {
    if (!this.pvp) return { x: this.dummy.x, y: this.dummy.y };
    const o = this.fighters[1 - f.idx];
    return o ? { x: o.x, y: o.y } : null;
  }

  speedNow(f) {
    const ch = CH[f.charIndex];
    return ch.spd * (f.buff > 0 ? 1.5 : 1);
  }

  _makeEffect(o, owner, crit, critMult = 1) {
    const e = Object.assign({}, EFFECT_DEFAULTS, o);
    e.owner = owner;
    e.crit = crit ? 1 : 0;
    if (e.dmg) {
      let base = this.pvp ? (o.pvpDmg != null ? o.pvpDmg : o.dmg * PVP_SCALE) : o.dmg;
      if (crit) base *= CRIT_MULT;
      e.dmg = Math.max(1, Math.round(base));
    }
    delete e.pvpDmg;
    e.id = this.nextId++;
    this.E.push(e);
    return e;
  }

  _ctx(fi, a, ax, ay, crit) {
    const f = this.fighters[fi];
    const c = Math.cos(a), s = Math.sin(a);
    const tgt = (R) => {
      const d = Math.hypot(ax - f.x, ay - f.y);
      const k = Math.min(1, R / (d || 1));
      return [clamp(f.x + (ax - f.x) * k, 0, W), clamp(f.y + (ay - f.y) * k, 0, H)];
    };
    return {
      f, a, c, s, fi, tgt,
      add: (o) => this._makeEffect(o, fi, crit),
      sh: (ang, sp, o) => this._makeEffect(Object.assign({
        kind: 'p', x: f.x + Math.cos(ang) * 12, y: f.y + Math.sin(ang) * 12,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 80,
      }, o), fi, crit),
    };
  }

  /** 스킬 사용. cooldown 중이거나 죽었으면 false */
  cast(fi, key, ax, ay) {
    const f = this.fighters[fi];
    if (!f || f.dead || this.over) return false;
    const ch = CH[f.charIndex];
    const skill = ch.sk[key];
    if (!skill || (f.cd[key] || 0) > 0) return false;
    let cd = cdTicks(skill, key, this.pvp);
    if (key === 'a' && f.buff > 0) cd = Math.max(1, Math.ceil(cd / 2));
    f.cd[key] = cd;
    f.swing = 12;
    const a = Math.atan2(ay - f.y, ax - f.x);
    f.ang = a;
    const crit = (key === 'a' || this.pvp) && this.rng() < CRIT;
    skill.f(this._ctx(fi, a, ax, ay, crit));
    f.x = clamp(f.x, BOUNDS.x0, BOUNDS.x1);
    f.y = clamp(f.y, BOUNDS.y0, BOUNDS.y1);
    this.hooks.onCast?.(key, f.charIndex);
    return true;
  }

  particlesAt(x, y, n, col) {
    for (let i = 0; i < n; i++) {
      this.PT.push({
        x: x + Math.random() * 10 - 5, y: y + Math.random() * 8 - 4,
        vx: Math.random() * (n > 10 ? 7 : 4) - (n > 10 ? 3.5 : 2),
        vy: -Math.random() * 3 - 0.5, t: 22, c: col,
      });
    }
  }

  _hitDummy(dmg, tx, ty, crit) {
    const d = this.dummy;
    this.total += dmg;
    this.hist.push([this.fr, dmg]);
    d.fl = 5; d.sh = crit ? 12 : 6; d.hp -= dmg; if (d.hp <= 0) d.hp = 1000;
    this.T.push({ id: this.nextId++, x: tx + this.rng() * 12 - 6, y: ty - 8 - (crit ? 6 : 0), t: crit ? 60 : 45, v: crit ? dmg + '!' : '' + dmg, cr: !!crit });
    this.particlesAt(DX, DY - 10, crit ? 18 : 8, crit ? '#ff5a3d' : dmg >= 40 ? '#ffd84d' : '#fff6d8');
    this.hooks.onHit?.(dmg, !!crit);
  }

  _hitFighter(i, e) {
    const t = this.fighters[i];
    if (!t || t.dead || !e.dmg) return;
    const dmg = e.dmg;
    t.hp = Math.max(0, t.hp - dmg);
    t.hitFlash = 6;
    const kb = e.kb || 3;
    let dx, dy;
    if (e.kind === 'p' && (e.vx || e.vy)) { dx = e.vx; dy = e.vy; }
    else { const src = this.fighters[e.owner]; dx = t.x - (src ? src.x : e.x); dy = t.y - (src ? src.y : e.y); }
    const dl = Math.hypot(dx, dy) || 1;
    t.kbx += (dx / dl) * kb; t.kby += (dy / dl) * kb;
    this.T.push({ id: this.nextId++, x: t.x + this.rng() * 10 - 5, y: t.y - 20 - (e.crit ? 5 : 0), t: e.crit ? 60 : 45, v: e.crit ? dmg + '!' : '' + dmg, cr: !!e.crit });
    this.particlesAt(t.x, t.y - 4, e.crit ? 18 : 8, e.crit ? '#ff5a3d' : dmg >= 60 ? '#ffd84d' : '#fff6d8');
    this.hooks.onHit?.(dmg, !!e.crit);
    if (t.hp <= 0) {
      t.dead = true;
      this.over = true;
      this.winner = 1 - i;
      this.koAt = this.fr;
      this.T.push({ id: this.nextId++, x: t.x, y: t.y - 28, t: 80, v: 'K.O.', cr: 1 });
      this.particlesAt(t.x, t.y - 6, 30, '#ffd84d');
      this.hooks.onKo?.(this.winner);
    }
  }

  _stepFighter(f) {
    for (const k in f.cd) if (f.cd[k] > 0) f.cd[k]--;
    if (f.swing > 0) f.swing--;
    if (f.buff > 0) f.buff--;
    if (f.hitFlash > 0) f.hitFlash--;
    f.moving = 0;
    if (f.dead || this.over) { f.kbx = 0; f.kby = 0; return; }
    const sp = this.speedNow(f);

    if (f.dash > 0) {
      f.x += f.dvx; f.y += f.dvy; f.dash--;
      if (f.dash === 0) { f.dvx = 0; f.dvy = 0; }
      f.moving = 1;
    } else {
      // 연습장·1대1 공통: 클릭 이동 / 상대 타겟 접근 (원본 upd 계승)
      if (advanceMove(f, this.opponentOf(f), sp)) f.moving = 1;
      if (!this.pvp) {
        // 허수아비와 겹치지 않게 살짝 밀어낸다 (원본 계승)
        const ex = f.x - DX, ey = f.y - DY, ed = Math.hypot(ex, ey);
        if (ed < 30 && ed > 0) { f.x = DX + (ex / ed) * 30; f.y = DY + (ey / ed) * 30; }
      }
    }
    // 넉백
    if (f.kbx || f.kby) {
      f.x += f.kbx; f.y += f.kby;
      f.kbx *= 0.8; f.kby *= 0.8;
      if (Math.abs(f.kbx) < 0.05) f.kbx = 0;
      if (Math.abs(f.kby) < 0.05) f.kby = 0;
    }
    f.x = clamp(f.x, BOUNDS.x0, BOUNDS.x1);
    f.y = clamp(f.y, BOUNDS.y0, BOUNDS.y1);
  }

  /** 1틱(1/60초) 진행 */
  step() {
    this.fr++;
    const fs = this.fighters;
    for (const f of fs) this._stepFighter(f);

    if (this.pvp && fs.length === 2 && !this.over) {
      const [a, b] = fs;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 22) {
        const push = (22 - d) / 2;
        a.x = clamp(a.x - (dx / d) * push, BOUNDS.x0, BOUNDS.x1);
        a.y = clamp(a.y - (dy / d) * push, BOUNDS.y0, BOUNDS.y1);
        b.x = clamp(b.x + (dx / d) * push, BOUNDS.x0, BOUNDS.x1);
        b.y = clamp(b.y + (dy / d) * push, BOUNDS.y0, BOUNDS.y1);
      }
    }

    // 타겟을 잡았으면 사거리 안에서 자동 평타 (연습장 허수아비 / 1대1 상대 공통)
    for (const f of fs) {
      if (this.over || f.dead || !f.tg || f.dash > 0 || f.cd.a > 0) continue;
      const ch = CH[f.charIndex];
      const opp = this.opponentOf(f);
      if (!opp) continue;
      if (Math.hypot(opp.x - f.x, opp.y - f.y) > ch.rng) continue;
      const ay = this.pvp ? opp.y - 2 : opp.y - 6;
      this.cast(f.idx, 'a', opp.x, ay);
    }

    for (const e of this.E) {
      if (e.delay > 0) { e.delay--; continue; }
      e.age++;
      if (e.kind === 'p') {
        e.x += e.vx; e.y += e.vy;
        if (e.x < -24 || e.x > W + 24 || e.y < 24 || e.y > H + 12) e.life = 0;
      }
      if (this.pvp) {
        const other = 1 - e.owner;
        const t = this.fighters[other];
        if (t) {
          const tc = { x: t.x, y: t.y - 2 };
          const d = Math.hypot(e.x - tc.x, e.y - tc.y);
          if (e.kind === 'p') {
            if (!t.dead && !e.hit && d < e.r + HIT_R) {
              e.hit = 1;
              this._hitFighter(other, e);
              if (e.exp) { const o = e.exp(e); o.kind = 'a'; o.life = 10; o.owner = e.owner; this._makeEffect(o, e.owner, !!e.crit); }
              if (!e.pierce) e.life = 0;
            }
          } else if (e.kind === 'a') {
            if (!e.hit) { e.hit = 1; if (!t.dead && d < e.r + HIT_R * 0.6) this._hitFighter(other, e); }
          } else if (e.kind === 'z') {
            if (!t.dead && e.age % e.tick === 0 && d < e.r + 6) this._hitFighter(other, e);
          }
        }
      } else {
        const d = Math.hypot(e.x - DX, e.y - (DY - 6)) < e.r + DR;
        if (e.kind === 'p') {
          if (d && !e.hit) {
            e.hit = 1;
            this._hitDummy(e.dmg, e.x, e.y, e.crit);
            if (e.exp) { const o = e.exp(e); o.kind = 'a'; o.life = 10; o.owner = e.owner; this._makeEffect(o, e.owner, !!e.crit); }
            if (!e.pierce) e.life = 0;
          }
        } else if (e.kind === 'a') {
          if (!e.hit) { e.hit = 1; if (d && e.dmg) this._hitDummy(e.dmg, DX, DY - 24, e.crit); }
        } else if (e.kind === 'z') {
          if (d && e.age % e.tick === 0) this._hitDummy(e.dmg, DX, DY - 24, e.crit);
        }
      }
      e.life--;
    }
    for (let i = this.E.length; i--;) if (this.E[i].life <= 0) this.E.splice(i, 1);
    for (let i = this.T.length; i--;) { this.T[i].y -= 0.5; if (--this.T[i].t <= 0) this.T.splice(i, 1); }
    for (let i = this.PT.length; i--;) {
      const q = this.PT[i]; q.x += q.vx; q.y += q.vy; q.vy += 0.15;
      if (--q.t <= 0) this.PT.splice(i, 1);
    }
    if (this.dummy.fl > 0) this.dummy.fl--;
    if (this.dummy.sh > 0) this.dummy.sh--;
    while (this.hist.length && this.hist[0][0] < this.fr - 180) this.hist.shift();
  }

  /** 연습장 초당 피해(최근 3초) */
  dps() {
    return Math.round(this.hist.reduce((s, h) => s + h[1], 0) / 3);
  }
}

export { SKILL_KEYS };
