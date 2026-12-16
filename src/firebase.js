/**
 * src/firebase.js — Firebase Auth(Google 로그인) + Realtime Database 어댑터
 *
 * 이 파일은 main.js 가 `import('./firebase.js')` 로 동적으로 불러온다.
 * (CDN 에 접속할 수 없는 오프라인 환경에서도 연습장·캐릭터 선택은 그대로 동작하도록 분리)
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  signOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import {
  getDatabase, ref, get, set, update, remove, onValue, onDisconnect,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js';
import { CONFIG } from './config.js';

let app = null, auth = null, db = null, provider = null;
let serverOffset = 0;

export function initFirebase() {
  if (app) return { app, auth, db };
  app = initializeApp(CONFIG.FIREBASE);
  auth = getAuth(app);
  db = getDatabase(app);
  provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
    ...(CONFIG.ALLOWED_DOMAIN ? { hd: String(CONFIG.ALLOWED_DOMAIN).replace(/^@/, '') } : {}),
  });
  try {
    onValue(ref(db, '.info/serverTimeOffset'), (s) => {
      const v = Number(s.val());
      if (Number.isFinite(v)) serverOffset = v;
    }, () => {});
  } catch { /* ignore */ }
  getRedirectResult(auth).catch(() => {});
  return { app, auth, db };
}

export function serverNow() { return Date.now() + serverOffset; }

export function isEmailAllowed(email) {
  if (!CONFIG.ALLOWED_DOMAIN) return true;
  const domain = String(CONFIG.ALLOWED_DOMAIN).replace(/^@/, '').toLowerCase();
  return String(email || '').trim().toLowerCase().endsWith('@' + domain);
}

export function domainDeniedMessage() {
  return `@${String(CONFIG.ALLOWED_DOMAIN).replace(/^@/, '')} Google 계정으로만 로그인할 수 있습니다.`;
}

/** 로그인 상태 구독. 허용 도메인이 아니면 자동 로그아웃 후 onDenied 호출 */
export function watchAuth(cb, onDenied) {
  initFirebase();
  return onAuthStateChanged(auth, async (u) => {
    if (u && !isEmailAllowed(u.email)) {
      try { await signOut(auth); } catch { /* ignore */ }
      cb(null);
      onDenied?.(domainDeniedMessage());
      return;
    }
    cb(u ? publicUser(u) : null);
  });
}

function publicUser(u) {
  return {
    uid: u.uid,
    email: u.email || '',
    displayName: u.displayName || (u.email ? u.email.split('@')[0] : '플레이어'),
    photoURL: u.photoURL || '',
  };
}

export async function signInGoogle() {
  initFirebase();
  try {
    const res = await signInWithPopup(auth, provider);
    const u = res.user;
    if (!isEmailAllowed(u.email)) {
      await signOut(auth);
      const err = new Error(domainDeniedMessage());
      err.code = 'auth/domain-not-allowed';
      throw err;
    }
    return publicUser(u);
  } catch (err) {
    if (err && (err.code === 'auth/popup-blocked' || err.code === 'auth/operation-not-supported-in-this-environment')) {
      // 팝업이 막히면 리디렉션 방식으로 한 번 더 시도
      try { await signInWithRedirect(auth, provider); return null; } catch (e2) { throw e2; }
    }
    throw err;
  }
}

export async function signOutUser() {
  initFirebase();
  try { await signOut(auth); } catch { /* ignore */ }
}

/** Realtime Database 어댑터 (DuelSession 이 사용) */
export function createFirebaseAdapter() {
  initFirebase();
  return {
    now: serverNow,
    get: async (path) => (await get(ref(db, path))).val(),
    set: async (path, val) => { await set(ref(db, path), val); },
    update: async (path, obj) => { await update(ref(db, path), obj); },
    remove: async (path) => { await remove(ref(db, path)); },
    onValue: (path, cb) => onValue(ref(db, path), (s) => cb(s.val()), (err) => cb(undefined, err)),
    onDisconnectSet: (path, val) => {
      try { onDisconnect(ref(db, path)).set(val).catch(() => {}); } catch { /* ignore */ }
      return () => { try { onDisconnect(ref(db, path)).cancel().catch(() => {}); } catch { /* ignore */ } };
    },
  };
}
