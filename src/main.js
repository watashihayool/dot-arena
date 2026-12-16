/**
 * src/main.js — 도트 아레나 앱 컨트롤러
 *   · 화면 전환(메뉴·캐릭터·연습장·1대1 입장·대기실·1대1 전투)
 *   · Google 로그인 UI (Firebase Auth)
 *   · 연습장(World pvp=false) / 1대1(DuelSession) 루프 & HUD
 */
import { CONFIG } from './config.js';
import { CH, SKILL_KEYS } from './characters.js';
import { World, W, H, DX, DY, clamp, cdTicks } from './sim.js';
import { drawWorld } from './render.js';
import { drawPreview } from './sprites.js';
import { iconSet } from './icons.js';
import { sfx } from './audio.js';
import { DuelSession, normalizeCode, isValidCode } from './duel.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const app = {
  screen: 'menu',
  sel: 0,
  user: null,
  fb: null,
  fbState: 'loading', // loading | ready | unavailable
  authMsg: '',
  solo: null,
  session: null,
  lastView: null,
  keys: new Set(),
  pointer: { x: 160, y: 112, active: false },
  touchMove: null,
  toastTimer: null,
  _duelLast: 0,
  _koSfxPlayed: false,
};

// ── 공통 UI ────────────────────────────────────────────────────
function showToast(msg, ms = 3000) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}

function show(id) {
  if (app.screen === 'play' && id !== 'play') app.solo = null;
  $$('.scr').forEach((s) => s.classList.toggle('on', s.id === id));
  app.screen = id;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  if (id === 'chars') buildCards();
  if (id === 'play') startSolo();
  if (id === 'duel') updateDuelEntry();
  if (id === 'lobby') renderLobby();
  if (id === 'menu') refreshMuteBtn();
}

function refreshMuteBtn() {
  const b = $('#bmute');
  if (b) b.textContent = '소리: ' + (sfx.muted ? '꺼짐' : '켜짐');
}

// ── Google 로그인 (Firebase Auth) ──────────────────────────────
async function initOnline() {
  try {
    const mod = await import('./firebase.js');
    mod.initFirebase();
    app.fb = mod;
    app.fbState = 'ready';
    mod.watchAuth((u) => {
      app.user = u;
      if (u && $('#nick') && !$('#nick').value) $('#nick').value = defaultNick();
      renderAuth();
      if (app.screen === 'duel') updateDuelEntry();
    }, (msg) => { app.authMsg = msg; renderAuth(); });
  } catch (e) {
    app.fbState = 'unavailable';
    renderAuth();
  }
}

function renderAuth() {
  $$('[data-auth]').forEach((box) => {
    if (app.fbState === 'loading') { box.innerHTML = '<span class="authn">온라인 로그인 준비 중…</span>'; return; }
    if (app.fbState === 'unavailable') { box.innerHTML = '<span class="authn">오프라인 — 로그인 없이 연습장만 이용할 수 있어요</span>'; return; }
    if (app.user) {
      const u = app.user;
      box.innerHTML = `<div class="authuser">${u.photoURL ? `<img src="${esc(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : ''}<div><div class="an">${esc(u.displayName)}</div><div class="ae">${esc(u.email)}</div></div></div><button class="btn s" type="button" data-act="logout">로그아웃</button>`;
    } else {
      box.innerHTML = `<button class="btn s google" type="button" data-act="login"><span class="gicon">G</span> Google 로그인</button>` + (app.authMsg ? `<span class="authn">${esc(app.authMsg)}</span>` : '');
    }
  });
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === 'login') {
    if (!app.fb || app.fbState !== 'ready') { showToast('지금은 로그인 서버에 연결할 수 없습니다.'); return; }
    app.authMsg = '';
    btn.disabled = true;
    try {
      await app.fb.signInGoogle();
      sfx.ui(true);
    } catch (err) {
      const code = (err && err.code) || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') { /* 사용자가 닫음 */ }
      else if (code === 'auth/domain-not-allowed') app.authMsg = err.message;
      else if (code === 'auth/network-request-failed') app.authMsg = '네트워크 오류로 로그인하지 못했습니다.';
      else if (code === 'auth/unauthorized-domain') app.authMsg = '이 도메인은 Firebase 승인 도메인에 없습니다.';
      else if (code === 'auth/operation-not-allowed') app.authMsg = 'Firebase 콘솔에서 Google 로그인 제공업체가 켜져 있어야 합니다.';
      else app.authMsg = '로그인하지 못했습니다. (' + (code || 'error') + ')';
    }
    renderAuth();
  } else if (act === 'logout') {
    try {
      if (app.session) await leaveSession();
      if (app.fb) await app.fb.signOutUser();
    } catch { /* ignore */ }
    app.user = null; app.authMsg = '';
    renderAuth();
    if (['duel', 'lobby', 'duelplay'].includes(app.screen)) show('menu');
  }
});

// ── 메뉴 / 캐릭터 선택 ─────────────────────────────────────────
function buildCards() {
  const box = $('#cards');
  box.innerHTML = '';
  CH.forEach((ch, i) => {
    const d = document.createElement('div');
    d.className = 'card' + (i === app.sel ? ' sel' : '');
    d.tabIndex = 0;
    d.innerHTML = '<canvas class="pv" width="56" height="48"></canvas>' +
      `<h2>${esc(ch.n)}</h2><p>${esc(ch.d)}</p>` +
      SKILL_KEYS.map((k) => `<div class="sk"><b>${k === 'a' ? '평타' : k.toUpperCase()}</b><span><u>${esc(ch.sk[k].n)}</u> ${esc(ch.sk[k].d)}</span></div>`).join('') +
      `<button class="btn s" type="button">${i === app.sel ? '선택됨' : '선택'}</button>`;
    box.appendChild(d);
    drawPreview(d.querySelector('canvas').getContext('2d'), ch, 0, -0.5, 0);
    const pick = (e) => {
      if (e) e.stopPropagation();
      app.sel = i;
      try { localStorage.setItem('dotarena-char', String(i)); } catch { /* ignore */ }
      sfx.ui(true);
      buildCards();
    };
    d.addEventListener('click', pick);
    d.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(e); });
  });
}

function heroLoop(t) {
  const hc = $('#hero');
  if (!hc) return;
  const c = hc.getContext('2d');
  const swing = (Math.floor(t / 2200) % 3 === 0 && (t % 2200) < 260) ? 8 : 0;
  drawPreview(c, CH[app.sel], Math.sin(t / 260) > 0 ? 0 : -1, -0.5, swing);
}

// ── 연습장 (허수아비) ──────────────────────────────────────────
function startSolo() {
  const world = new World({
    pvp: false,
    hooks: { onHit: (d, cr) => sfx.hit(cr), onCast: (k, ci) => sfx.cast(k, ci) },
  });
  const f = world.addFighter(app.sel, 80, 104, 0);
  app.solo = { world, f, mx: DX, my: DY - 10, acc: 0, lastT: 0, mouseInside: false };
  $('#info').textContent = '총 피해 0 / 초당 피해 0';
  buildHud($('#hud'), app.sel);
}

function soloLoop(t) {
  const s = app.solo;
  if (!s) return;
  if (!s.lastT) s.lastT = t;
  const dt = Math.min(50, t - s.lastT);
  s.lastT = t;
  s.acc += dt;
  while (s.acc >= 16.67) {
    if (s.mouseInside) s.f.ang = Math.atan2(s.my - s.f.y, s.mx - s.f.x);
    s.world.step();
    s.acc -= 16.67;
  }
  drawWorld($('#c').getContext('2d'), s.world);
  updateHud($('#hud'), s.f.charIndex, s.f.cd, false);
  if (s.world.fr % 6 === 0) $('#info').textContent = `총 피해 ${s.world.total} / 초당 피해 ${s.world.dps()}`;
}

const cvsSolo = $('#c');
function soloPos(e) {
  const r = cvsSolo.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
cvsSolo.addEventListener('pointermove', (e) => {
  if (app.screen !== 'play' || !app.solo) return;
  const p = soloPos(e);
  app.solo.mx = p.x; app.solo.my = p.y; app.solo.mouseInside = true;
});
cvsSolo.addEventListener('pointerdown', (e) => {
  if (app.screen !== 'play' || !app.solo) return;
  e.preventDefault();
  const s = app.solo;
  const p = soloPos(e);
  s.mx = p.x; s.my = p.y; s.mouseInside = true;
  if (Math.abs(s.mx - DX) < 18 && s.my > DY - 36 && s.my < DY + 22) {
    s.f.tg = true; s.f.go = null;
  } else {
    s.f.tg = false;
    const tx = clamp(s.mx, 12, W - 12), ty = clamp(s.my, 48, H - 18);
    s.f.go = { x: tx, y: ty };
    s.world.mk = { x: tx, y: ty, t: 20, c: '#7dff8a' };
  }
});
cvsSolo.addEventListener('pointerleave', () => { if (app.solo) app.solo.mouseInside = false; });
cvsSolo.addEventListener('contextmenu', (e) => e.preventDefault());

// ── HUD (스킬 슬롯) ────────────────────────────────────────────
function buildHud(container, charIndex) {
  const ch = CH[charIndex];
  const icons = iconSet()[charIndex];
  container.innerHTML = '';
  SKILL_KEYS.forEach((k) => {
    const s = ch.sk[k];
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'slot'; b.dataset.k = k;
    const cvs = document.createElement('canvas');
    cvs.width = 16; cvs.height = 16; cvs.className = 'ic';
    cvs.getContext('2d').drawImage(icons[k], 0, 0);
    const lab = document.createElement('b'); lab.textContent = k === 'a' ? '평타' : k.toUpperCase();
    const nm = document.createElement('span'); nm.textContent = s.n;
    const fill = document.createElement('i');
    const sec = document.createElement('em');
    b.append(cvs, lab, nm, fill, sec);
    b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); onHudSlot(k); });
    container.appendChild(b);
  });
}

function updateHud(container, charIndex, cds, pvp, extraCds) {
  const ch = CH[charIndex];
  const slots = container.children;
  SKILL_KEYS.forEach((k, i) => {
    const el = slots[i];
    if (!el) return;
    const cd = Math.max((cds && cds[k]) || 0, (extraCds && extraCds[k]) || 0);
    const max = cdTicks(ch.sk[k], k, pvp);
    const pct = cd > 0 ? clamp((cd / max) * 100, 0, 100) : 0;
    el.children[3].style.height = pct + '%';
    if (cd > 0) { el.classList.add('cooling'); el.children[4].textContent = String(Math.max(1, Math.ceil(cd / 60))); }
    else { el.classList.remove('cooling'); el.children[4].textContent = ''; }
  });
}

function onHudSlot(k) {
  if (app.screen === 'play' && app.solo) {
    const s = app.solo;
    s.f.ang = Math.atan2(s.my - s.f.y, s.mx - s.f.x);
    s.world.cast(0, k, s.mx, s.my);
  } else if (app.screen === 'duelplay' && app.session) {
    doDuelCast(k, enemyPoint());
  }
}

// ── 1대1 입장 화면 ────────────────────────────────────────────
function defaultNick() {
  let saved = '';
  try { saved = localStorage.getItem('dotarena-nick') || ''; } catch { /* ignore */ }
  if (saved) return saved;
  if (app.user) return (app.user.displayName || (app.user.email || '').split('@')[0] || '플레이어').slice(0, 12);
  return '';
}

function saveNick() {
  const n = ($('#nick').value || '').trim().slice(0, 12) || defaultNick() || '플레이어';
  $('#nick').value = n;
  try { localStorage.setItem('dotarena-nick', n); } catch { /* ignore */ }
  return n;
}

function setDuelMsg(text, kind = 'info') {
  const m = $('#duelmsg');
  if (!m) return;
  m.textContent = text || '';
  m.dataset.kind = kind;
}

function updateDuelEntry() {
  const nick = $('#nick');
  if (nick && !nick.value) nick.value = defaultNick();
  const m = $('#duelmsg');
  if (!m) return;
  if (app.fbState === 'unavailable') { m.textContent = '지금은 온라인 기능을 불러올 수 없습니다. 새로고침 후 다시 시도해 주세요.'; m.dataset.kind = 'login'; }
  else if (!app.user) { m.textContent = 'Google 로그인 후 방을 만들거나 입장할 수 있습니다.'; m.dataset.kind = 'login'; }
  else if (m.dataset.kind === 'login') { m.textContent = ''; delete m.dataset.kind; }
}

function requireLogin() {
  if (app.fbState === 'loading') { setDuelMsg('로그인 준비 중입니다. 잠시 후 다시 눌러 주세요.', 'login'); return false; }
  if (!app.fb || app.fbState !== 'ready') { setDuelMsg('온라인 기능을 불러올 수 없습니다. 새로고침 후 다시 시도해 주세요.', 'error'); return false; }
  if (!app.user) { setDuelMsg('Google 로그인 후 이용할 수 있습니다.', 'login'); return false; }
  return true;
}

$('#bcreate').addEventListener('click', async () => {
  if (!requireLogin()) return;
  const btn = $('#bcreate');
  btn.disabled = true;
  setDuelMsg('방을 만드는 중…');
  try {
    const s = await DuelSession.create({
      adapter: app.fb.createFirebaseAdapter(), user: app.user, name: saveNick(),
      charIndex: app.sel, callbacks: makeCallbacks(),
    });
    enterLobby(s);
  } catch (e) {
    setDuelMsg(e && e.message ? e.message : '방을 만들지 못했습니다.', 'error');
  } finally { btn.disabled = false; }
});

$('#bjoin').addEventListener('click', async () => {
  if (!requireLogin()) return;
  const code = normalizeCode($('#code').value);
  if (!isValidCode(code)) { setDuelMsg('방 코드는 영문·숫자 6자리입니다.', 'error'); return; }
  const btn = $('#bjoin');
  btn.disabled = true;
  setDuelMsg('방에 입장하는 중…');
  try {
    const s = await DuelSession.join({
      adapter: app.fb.createFirebaseAdapter(), user: app.user, code, name: saveNick(),
      charIndex: app.sel, callbacks: makeCallbacks(),
    });
    enterLobby(s);
  } catch (e) {
    setDuelMsg(e && e.message ? e.message : '입장하지 못했습니다.', 'error');
  } finally { btn.disabled = false; }
});

$('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#bjoin').click(); });
$('#nick').addEventListener('change', () => { try { localStorage.setItem('dotarena-nick', $('#nick').value.trim().slice(0, 12)); } catch { /* ignore */ } });

// ── 대기실 ────────────────────────────────────────────────────
function enterLobby(s) {
  app.session = s;
  $('#lobbycode').textContent = s.code;
  setLobbyMsg('');
  show('lobby');
  buildLobbyChars();
  renderLobby();
}

function setLobbyMsg(text, kind = 'info') {
  const m = $('#lobbymsg');
  if (!m) return;
  m.textContent = text || '';
  if (text) m.dataset.sticky = '1'; else delete m.dataset.sticky;
}

function buildLobbyChars() {
  const box = $('#lobby-chars');
  box.innerHTML = '';
  CH.forEach((ch, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'charbtn'; b.dataset.i = String(i);
    const cvs = document.createElement('canvas');
    cvs.width = 56; cvs.height = 48;
    drawPreview(cvs.getContext('2d'), ch, 0, -0.5, 0);
    const sp = document.createElement('span'); sp.textContent = ch.n;
    b.append(cvs, sp);
    b.addEventListener('click', () => {
      const s = app.session;
      if (!s) return;
      s.setChar(i);
      app.sel = i;
      try { localStorage.setItem('dotarena-char', String(i)); } catch { /* ignore */ }
      sfx.ui(true);
      setLobbyMsg('');
      renderLobby();
    });
    box.appendChild(b);
  });
}

function renderPCard(el, entry, uid, roleLabel) {
  const s = app.session;
  el.innerHTML = '';
  el.className = 'pcard' + (uid && uid === s?.uid ? ' me' : '') + (!entry ? ' empty' : '');
  if (!entry) {
    const pn = document.createElement('div'); pn.className = 'pn';
    pn.textContent = roleLabel === '방장' ? '방장 자리' : '상대를 기다리는 중…';
    el.appendChild(pn);
    if (roleLabel !== '방장') { const pr = document.createElement('div'); pr.className = 'pr'; pr.textContent = '방 코드를 공유해 주세요'; el.appendChild(pr); }
    return;
  }
  const ch = CH[clamp(entry.charIndex | 0, 0, 2)] || CH[0];
  const cvs = document.createElement('canvas');
  cvs.width = 56; cvs.height = 48;
  el.appendChild(cvs);
  drawPreview(cvs.getContext('2d'), ch, 0, -0.5, 0);
  const pn = document.createElement('div'); pn.className = 'pn';
  pn.textContent = `${entry.name || '플레이어'}${uid === s?.uid ? ' (나)' : ''}`;
  const pc = document.createElement('div'); pc.className = 'pc';
  pc.textContent = `${roleLabel} · ${ch.n}`;
  const pr = document.createElement('div');
  pr.className = 'pr' + (entry.online === false ? ' off' : entry.ready ? ' ok' : '');
  pr.textContent = entry.online === false ? '연결 끊김' : entry.ready ? '준비 완료!' : '준비 중…';
  el.append(pn, pc, pr);
}

function renderLobby() {
  const s = app.session;
  if (!s) return;
  const meta = s.meta || {};
  const lobby = s.lobby || {};
  const hostUid = meta.hostUid || (s.role === 'host' ? s.uid : null);
  const guestUid = Object.keys(lobby).find((u) => u !== hostUid) || null;
  $('#lobbycode').textContent = s.code;
  renderPCard($('#pc0'), hostUid ? lobby[hostUid] : null, hostUid, '방장');
  renderPCard($('#pc1'), guestUid ? lobby[guestUid] : null, guestUid, '도전자');

  const me = lobby[s.uid] || null;
  const myChar = me && Number.isFinite(me.charIndex) ? me.charIndex : s.charIndex;
  $$('#lobby-chars .charbtn').forEach((b) => b.classList.toggle('sel', Number(b.dataset.i) === myChar));

  const amReady = !!(me && me.ready);
  const readyBtn = $('#bready');
  readyBtn.textContent = amReady ? '준비 취소' : '준비하기';
  readyBtn.classList.toggle('ready-on', amReady);

  const startBtn = $('#bstart');
  startBtn.style.display = s.role === 'host' ? '' : 'none';
  startBtn.disabled = !s.canStart();

  let msg = '';
  if (!me) msg = '';
  else if (!guestUid) msg = '친구에게 방 코드를 알려 주세요!';
  else if (guestUid && lobby[guestUid] && lobby[guestUid].online === false) msg = '상대 연결이 끊겼습니다.';
  else if (!amReady) msg = '준비하기를 누르면 시작할 수 있습니다.';
  else if (lobby[guestUid] && lobby[guestUid].ready && amReady) msg = s.role === 'host' ? '모두 준비 완료! 시작하기를 누르세요.' : '방장이 시작하기를 기다리는 중…';
  else if (s.role === 'host') msg = '상대가 준비하기를 기다리는 중…';
  else msg = '다른 참가자를 기다리는 중…';
  const lm = $('#lobbymsg');
  if (!lm.dataset.sticky) lm.textContent = msg;
}

$('#bready').addEventListener('click', () => {
  const s = app.session;
  if (!s) return;
  const me = s.lobby[s.uid];
  s.setReady(!(me && me.ready));
  setLobbyMsg('');
  sfx.ui(true);
});

$('#bstart').addEventListener('click', () => {
  const s = app.session;
  if (!s) return;
  if (s.start()) { sfx.ui(true); setLobbyMsg(''); }
  else sfx.ui(false);
});

$('#bcopy').addEventListener('click', async () => {
  const s = app.session;
  if (!s) return;
  let ok = false;
  try { await navigator.clipboard.writeText(s.code); ok = true; } catch { /* fallback */ }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = s.code; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch { /* ignore */ }
  }
  showToast(ok ? `방 코드 ${s.code} 를 복사했습니다!` : `방 코드: ${s.code}`, 2200);
  sfx.click();
});

$('#bleave').addEventListener('click', async () => {
  const s = app.session;
  const wasHost = s && s.role === 'host';
  await leaveSession();
  sfx.click();
  show('duel');
  setDuelMsg(wasHost ? '방을 닫았습니다.' : '방에서 나왔습니다.', 'info');
});

async function leaveSession() {
  const s = app.session;
  if (!s) return;
  app.session = null;
  app.touchMove = null;
  app.keys.clear();
  try { await s.leave(); } catch { /* ignore */ }
}

// ── 1대1 대전 화면 ────────────────────────────────────────────
function makeCallbacks() {
  return {
    onLobby: () => {
      if (!app.session) return;
      if (app.screen === 'lobby') renderLobby();
      else if (app.screen === 'duelplay') {
        updateDuelNames();
        if (app.session.meta && app.session.meta.state === 'finished') showResult();
      }
    },
    onMeta: (meta, prev) => { if (!app.session) return; handleMeta(meta, prev); },
    onError: (msg) => {
      showToast(msg, 6500);
      if (app.screen === 'lobby') setLobbyMsg(msg);
      else if (app.screen === 'duel') setDuelMsg(msg, 'error');
      else if (app.screen === 'duelplay') {
        $('#resulttitle').textContent = '오류';
        $('#resultdesc').textContent = msg;
        $('#brematch').style.display = 'none';
        $('#resultbox').classList.add('on');
      }
    },
    onHit: (d, cr) => { if (app.screen === 'duelplay') sfx.hit(cr); },
    onCast: (k, ci) => { if (app.screen === 'duelplay') sfx.cast(k, ci); },
    onKo: () => { if (app.screen === 'duelplay') sfx.ko(); },
    onRemoteHit: (v, cr) => { if (app.screen === 'duelplay') sfx.hit(!!cr); },
    onRemoteKo: () => { if (app.screen === 'duelplay') sfx.ko(); },
    onOpponentLeft: (reason) => handleOpponentLeft(reason),
    onHostOffline: () => handleHostOffline(),
    onClosed: (reason) => handleClosed(reason),
  };
}

function handleMeta(meta, prev) {
  const s = app.session;
  if (!s || !meta) return;
  if (meta.state === 'countdown' || meta.state === 'fighting') {
    if (app.screen !== 'duelplay') enterDuelPlay();
    if (meta.state !== 'finished') hideResult();
  }
  if (meta.state === 'finished') {
    if (app.screen !== 'duelplay') enterDuelPlay();
    showResult();
  }
  if (meta.state === 'lobby' && app.screen === 'duelplay') {
    exitDuelPlay();
    show('lobby');
    renderLobby();
  }
  if (meta.state === 'lobby' && app.screen === 'lobby') renderLobby();
}

function enterDuelPlay() {
  const s = app.session;
  if (!s) return;
  app.pointer.active = false;
  app.touchMove = null;
  app.keys.clear();
  app._duelLast = 0;
  app._koSfxPlayed = false;
  $$('.scr').forEach((el) => el.classList.toggle('on', el.id === 'duelplay'));
  app.screen = 'duelplay';
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  $('#resultbox').classList.remove('on');
  $('#kooverlay').classList.remove('on');
  $('#cdoverlay').classList.remove('on');
  $('#brematch').style.display = '';
  const lobby = s.lobby || {};
  const myChar = (lobby[s.uid] && Number.isFinite(lobby[s.uid].charIndex)) ? lobby[s.uid].charIndex : s.charIndex;
  buildHud($('#hud2'), myChar);
  updateDuelNames();
  updateDuelBars(1000, 1000);
  app.lastView = null;
}

function exitDuelPlay() {
  $('#resultbox').classList.remove('on');
  $('#kooverlay').classList.remove('on');
  $('#cdoverlay').classList.remove('on');
}

function hideResult() { $('#resultbox').classList.remove('on'); }

function showResult() {
  const s = app.session;
  if (!s) return;
  const meta = s.meta || {};
  const won = meta.winnerUid && meta.winnerUid === s.uid;
  const draw = !meta.winnerUid;
  const title = $('#resulttitle');
  title.textContent = draw ? '무승부' : (won ? '승리!' : '패배…');
  title.style.color = draw ? '#ffd166' : (won ? '#7dff8a' : '#ff8a7a');
  const lobby = s.lobby || {};
  const hostUid = meta.hostUid;
  const otherUid = s.role === 'host' ? s.guestUid : hostUid;
  const other = otherUid ? lobby[otherUid] : null;
  const rb = $('#brematch');
  rb.style.display = '';
  const desc = $('#resultdesc');
  if (s.rematchVoted) {
    rb.disabled = true;
    rb.textContent = '상대를 기다리는 중…';
    desc.textContent = '상대가 다시 싸우기를 누르면 새 라운드가 시작됩니다.';
  } else {
    rb.disabled = false;
    rb.textContent = '다시 싸우기';
    const otherVoted = otherUid && lobby[otherUid] && lobby[otherUid].rematch;
    const bits = [];
    if (other) bits.push(`${other.name} 와의 대결`);
    bits.push(`ROUND ${meta.round || 1}`);
    if (otherVoted) bits.push('상대가 다시 싸우기를 눌렀습니다!');
    desc.textContent = bits.join(' · ');
  }
  $('#resultbox').classList.add('on');
  $('#kooverlay').classList.remove('on');
  $('#cdoverlay').classList.remove('on');
}

function updateDuelNames() {
  const s = app.session;
  if (!s) return;
  const meta = s.meta || {};
  const lobby = s.lobby || {};
  const hostUid = meta.hostUid || (s.role === 'host' ? s.uid : null);
  const guestUid = Object.keys(lobby).find((u) => u !== hostUid) || (s.role === 'guest' ? s.uid : null);
  const h = hostUid ? lobby[hostUid] : null;
  const g = guestUid ? lobby[guestUid] : null;
  $('#hpname0').textContent = (h && h.name) || meta.hostName || 'P1';
  $('#hpname1').textContent = (g && g.name) || 'P2';
  const hc = CH[clamp((h && h.charIndex != null ? h.charIndex : 0) | 0, 0, 2)] || CH[0];
  const gc = CH[clamp((g && g.charIndex != null ? g.charIndex : 1) | 0, 0, 2)] || CH[0];
  $('#hpchar0').textContent = hc.n;
  $('#hpchar1').textContent = gc.n;
  $('#roundbox').textContent = 'ROUND ' + (meta.round || 1);
}

function updateDuelBars(hp0, hp1) {
  const a = clamp(hp0 || 0, 0, 1000), b = clamp(hp1 || 0, 0, 1000);
  $('#hpfill0').style.width = (a / 10) + '%';
  $('#hpfill1').style.width = (b / 10) + '%';
  $('#hpnum0').textContent = `${Math.round(a)} / 1000`;
  $('#hpnum1').textContent = `${Math.round(b)} / 1000`;
}

function enemyPoint() {
  const s = app.session;
  if (!s) return { x: 160, y: 112 };
  if (s.role === 'host' && s.world && s.world.fighters[1]) {
    const f = s.world.fighters[1];
    return { x: f.x, y: f.y - 2 };
  }
  const v = app.lastView;
  if (v && v.fighters && v.fighters[0]) return { x: v.fighters[0].x, y: v.fighters[0].y - 2 };
  return { x: 160, y: 112 };
}

function aimPoint() {
  if (app.pointer.active && !app.touchMove) return { x: app.pointer.x, y: app.pointer.y };
  return enemyPoint();
}

function doDuelCast(key, pt) {
  const s = app.session;
  if (!s || s.closed) return;
  if ((s.meta && s.meta.state) !== 'fighting') return;
  const p = pt || aimPoint();
  if (s.role === 'host') s.castLocal(key, p.x, p.y);
  else s.cast(key, p.x, p.y);
}

const c2cv = $('#c2');
function duelPos(e) {
  const r = c2cv.getBoundingClientRect();
  return { x: clamp((e.clientX - r.left) * W / r.width, 0, W), y: clamp((e.clientY - r.top) * H / r.height, 0, H) };
}
c2cv.addEventListener('pointerdown', (e) => {
  if (app.screen !== 'duelplay' || !app.session) return;
  e.preventDefault();
  if (e.pointerType === 'touch') {
    app.touchMove = { id: e.pointerId, ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 };
  } else {
    const p = duelPos(e);
    app.pointer.x = p.x; app.pointer.y = p.y; app.pointer.active = true;
    if (e.button === 0) doDuelCast('a', { x: p.x, y: p.y });
  }
  try { c2cv.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
c2cv.addEventListener('pointermove', (e) => {
  if (app.screen !== 'duelplay') return;
  if (e.pointerType === 'touch') {
    if (app.touchMove && app.touchMove.id === e.pointerId) {
      app.touchMove.dx = e.clientX - app.touchMove.ox;
      app.touchMove.dy = e.clientY - app.touchMove.oy;
    }
  } else {
    const p = duelPos(e);
    app.pointer.x = p.x; app.pointer.y = p.y; app.pointer.active = true;
  }
});
function endDuelTouch(e) { if (app.touchMove && app.touchMove.id === e.pointerId) app.touchMove = null; }
c2cv.addEventListener('pointerup', endDuelTouch);
c2cv.addEventListener('pointercancel', endDuelTouch);
c2cv.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') app.pointer.active = false; });
c2cv.addEventListener('contextmenu', (e) => e.preventDefault());

function touchToMask(tm) {
  if (!tm) return 0;
  const L = Math.hypot(tm.dx, tm.dy);
  if (L < 12) return 0;
  const nx = tm.dx / L, ny = tm.dy / L;
  let k = 0;
  if (nx > 0.38) k |= 8;
  if (nx < -0.38) k |= 4;
  if (ny > 0.38) k |= 2;
  if (ny < -0.38) k |= 1;
  return k;
}

function duelLoop(t) {
  const s = app.session;
  if (!s) return;
  const dt = app._duelLast ? Math.min(100, t - app._duelLast) : 16.67;
  app._duelLast = t;
  const g = c2cv.getContext('2d');

  let k = 0;
  if (app.touchMove) k = touchToMask(app.touchMove);
  else {
    if (app.keys.has('ArrowUp')) k |= 1;
    if (app.keys.has('ArrowDown')) k |= 2;
    if (app.keys.has('ArrowLeft')) k |= 4;
    if (app.keys.has('ArrowRight')) k |= 8;
  }

  let view;
  const meta = s.meta || {};
  if (s.role === 'host') {
    const w = s.world;
    const enemy = w && w.fighters[1] ? { x: w.fighters[1].x, y: w.fighters[1].y - 2 } : { x: 254, y: 112 };
    const aim = app.pointer.active && !app.touchMove ? { x: app.pointer.x, y: app.pointer.y } : enemy;
    s.setHostInput(k, aim.x, aim.y);
    s.hostFrame(dt);
    view = s.world;
    app.lastView = view;
    if (view) {
      drawWorld(g, view);
      const f0 = view.fighters[0];
      updateHud($('#hud2'), f0.charIndex, f0.cd, true);
      updateDuelBars(view.fighters[0].hp, view.fighters[1].hp);
    }
  } else {
    view = s.buildGuestView();
    app.lastView = view;
    const enemy = view.fighters[0] ? { x: view.fighters[0].x, y: view.fighters[0].y - 2 } : { x: 66, y: 112 };
    const aim = app.pointer.active && !app.touchMove ? { x: app.pointer.x, y: app.pointer.y } : enemy;
    s.setLocalInput(k, aim.x, aim.y);
    drawWorld(g, view);
    const own = view.fighters[1];
    updateHud($('#hud2'), own.charIndex, own.cd, true, s.optimisticCd);
    updateDuelBars(view.fighters[0].hp, view.fighters[1].hp);
  }

  // 오버레이
  const cd = $('#cdoverlay'), ko = $('#kooverlay');
  if (meta.state === 'countdown') {
    const remain = (meta.startedAt || 0) - s.adapter.now();
    cd.textContent = remain > 250 ? String(Math.max(1, Math.ceil(remain / 1000))) : 'GO!';
    cd.classList.add('on');
    ko.classList.remove('on');
  } else if (meta.state === 'fighting') {
    cd.classList.remove('on');
    if (view && view.over) { ko.classList.add('on'); ko.textContent = 'K.O.'; }
    else ko.classList.remove('on');
  } else {
    cd.classList.remove('on');
    if (meta.state !== 'finished') ko.classList.remove('on');
  }
}

$('#brematch').addEventListener('click', () => {
  const s = app.session;
  if (!s) return;
  s.requestRematch();
  sfx.ui(true);
  showResult();
});

$('#bresultmenu').addEventListener('click', async () => {
  const s = app.session;
  const wasHost = s && s.role === 'host';
  await leaveSession();
  sfx.click();
  exitDuelPlay();
  show(wasHost ? 'menu' : 'duel');
  if (!wasHost) setDuelMsg('대전에서 나왔습니다.', 'info');
});

function handleOpponentLeft(reason) {
  const s = app.session;
  if (!s) return;
  if (app.screen === 'duelplay') { exitDuelPlay(); show('lobby'); }
  renderLobby();
  setLobbyMsg(reason === 'offline' ? '상대 연결이 끊겨 로비로 돌아왔습니다.' : '상대가 나갔습니다. 새 친구를 기다려 주세요.', 'warn');
  showToast(reason === 'offline' ? '상대 연결이 끊겼습니다.' : '상대가 방을 나갔습니다.');
}

function handleHostOffline() {
  showToast('방장의 연결이 끊겼습니다. 메뉴로 돌아가 다시 입장해 주세요.', 6000);
  if (app.screen === 'duelplay') {
    $('#resulttitle').textContent = '연결 끊김';
    $('#resulttitle').style.color = '#ff8a7a';
    $('#resultdesc').textContent = '방장과의 연결이 끊겼습니다.';
    $('#brematch').style.display = 'none';
    $('#resultbox').classList.add('on');
    $('#kooverlay').classList.remove('on');
    $('#cdoverlay').classList.remove('on');
  } else if (app.screen === 'lobby') {
    setLobbyMsg('방장의 연결이 끊겼습니다. 나가기를 눌러 주세요.', 'warn');
  }
}

function handleClosed(reason) {
  app.session = null;
  if (app.screen === 'lobby' || app.screen === 'duelplay') {
    exitDuelPlay();
    show('duel');
    setDuelMsg(reason === 'host-closed' ? '방장이 방을 닫았습니다.' : '방이 종료되었습니다.', 'info');
    showToast(reason === 'host-closed' ? '방장이 방을 닫았습니다.' : '방이 종료되었습니다.');
  }
}

// ── 키보드 ────────────────────────────────────────────────────
window.addEventListener('keydown', (e) => {
  if (app.screen === 'play') {
    if (!e.repeat && ['KeyQ', 'KeyW', 'KeyE', 'KeyR'].includes(e.code) && app.solo) {
      const k = e.code[3].toLowerCase();
      const s = app.solo;
      s.f.ang = Math.atan2(s.my - s.f.y, s.mx - s.f.x);
      s.world.cast(0, k, s.mx, s.my);
    }
    return;
  }
  if (app.screen === 'duelplay') {
    const moved = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    if (moved.includes(e.code)) { e.preventDefault(); app.keys.add(e.code); return; }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) doDuelCast('a', aimPoint()); return; }
    if (!e.repeat && ['KeyQ', 'KeyW', 'KeyE', 'KeyR'].includes(e.code)) { e.preventDefault(); doDuelCast(e.code[3].toLowerCase(), aimPoint()); return; }
  }
  if (e.code === 'Escape') {
    if (app.screen === 'chars') show('menu');
  }
});
window.addEventListener('keyup', (e) => { app.keys.delete(e.code); });
window.addEventListener('blur', () => { app.keys.clear(); app.touchMove = null; });

// ── 전역 루프 ─────────────────────────────────────────────────
function loop(t) {
  if (app.screen === 'menu') heroLoop(t);
  else if (app.screen === 'play') soloLoop(t);
  else if (app.screen === 'duelplay') duelLoop(t);
  requestAnimationFrame(loop);
}

// ── 버튼 배선 & 시작 ──────────────────────────────────────────
$('#bplay').addEventListener('click', () => { sfx.ui(true); show('play'); });
$('#bduel').addEventListener('click', () => { sfx.ui(true); show('duel'); });
$('#bchar').addEventListener('click', () => { sfx.ui(true); show('chars'); });
$('#bback').addEventListener('click', () => { sfx.click(); show('menu'); });
$('#bmenu').addEventListener('click', () => { sfx.click(); show('menu'); });
$('#bduelback').addEventListener('click', () => { sfx.click(); show('menu'); });
$('#breset').addEventListener('click', () => { sfx.click(); if (app.screen === 'play') startSolo(); });
$('#bmute').addEventListener('click', () => { sfx.toggle(); refreshMuteBtn(); });

try {
  const saved = parseInt(localStorage.getItem('dotarena-char') || '0', 10);
  app.sel = clamp(Number.isFinite(saved) ? saved : 0, 0, CH.length - 1);
} catch { app.sel = 0; }
try { const n = localStorage.getItem('dotarena-nick'); if (n && $('#nick')) $('#nick').value = n; } catch { /* ignore */ }
refreshMuteBtn();
renderAuth();
initOnline();
requestAnimationFrame(loop);

// 테스트/디버그용 (브라우저 콘솔·Playwright 검증에서 사용)
window.__dotArena = { app, show, renderAuth, CH, World, DuelSession, CONFIG };
