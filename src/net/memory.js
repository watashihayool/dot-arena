/**
 * src/net/memory.js — 테스트용 인메모리 Realtime Database 어댑터
 *
 * Firebase 없이도 1대1 동기화 로직(방 생성→입장→준비→전투→KO→재대결)을 그대로 검증할 수 있도록
 * 실제 어댑터와 같은 인터페이스(get/set/update/remove/onValue/onDisconnectSet/now)를 제공한다.
 */
const clone = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
const segs = (p) => String(p).split('/').filter(Boolean);

export function createMemoryHub() {
  const data = {};
  const listeners = new Set();
  const disconnects = new Map();

  function getAt(path) {
    let cur = data;
    for (const s of segs(path)) {
      if (cur == null || typeof cur !== 'object') return null;
      cur = cur[s];
    }
    return cur === undefined ? null : clone(cur);
  }
  function setAt(path, val) {
    const ss = segs(path);
    let cur = data;
    for (let i = 0; i < ss.length - 1; i++) {
      if (cur[ss[i]] == null || typeof cur[ss[i]] !== 'object') cur[ss[i]] = {};
      cur = cur[ss[i]];
    }
    if (val === null || val === undefined) delete cur[ss[ss.length - 1]];
    else cur[ss[ss.length - 1]] = clone(val);
  }
  function updateAt(path, obj) {
    const base = getAt(path) || {};
    if (typeof base !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      const ks = segs(k);
      let cur = base;
      for (let i = 0; i < ks.length - 1; i++) { if (cur[ks[i]] == null || typeof cur[ks[i]] !== 'object') cur[ks[i]] = {}; cur = cur[ks[i]]; }
      if (v === null) delete cur[ks[ks.length - 1]];
      else cur[ks[ks.length - 1]] = clone(v);
    }
    setAt(path, base);
  }
  function related(a, b) {
    return a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
  }
  function notify(path) {
    for (const l of [...listeners]) if (related(path, l.path)) l.cb(getAt(l.path));
  }

  const hub = {
    data,
    clock: { t: 1_000_000, now() { return this.t; }, advance(ms) { this.t += ms; }, set(ms) { this.t = ms; } },
    listeners,
    get: getAt,
    /** 연결 끊김 시뮬레이션: 등록된 onDisconnect 값을 적용하고 리스너에게 알린다 */
    simulateDisconnect(clientId) {
      for (const [key, entry] of [...disconnects.entries()]) {
        if (entry.clientId === clientId) { setAt(entry.path, entry.val); notify(entry.path); disconnects.delete(key); }
      }
    },
    adapterFor(clientId = 'client') {
      const tag = (path, handler) => { disconnects.set(clientId + '|' + path, { clientId, path, val: handler.val }); };
      return {
        now: () => hub.clock.now(),
        get: async (p) => getAt(p),
        set: async (p, v) => { setAt(p, v); notify(p); },
        update: async (p, o) => { updateAt(p, o); notify(p); },
        remove: async (p) => { setAt(p, null); notify(p); },
        onValue: (p, cb) => {
          const l = { path: p, cb };
          listeners.add(l);
          cb(getAt(p));
          return () => listeners.delete(l);
        },
        onDisconnectSet: (p, v) => {
          tag(p, { val: v });
          return () => { disconnects.delete(clientId + '|' + p); };
        },
      };
    },
  };
  return hub;
}
