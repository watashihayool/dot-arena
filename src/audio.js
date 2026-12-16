/**
 * src/audio.js — WebAudio 로 만든 아주 가벼운 픽셀 게임 효과음 (외부 파일 없음)
 */
let ctx = null;
let muted = false;
try { muted = localStorage.getItem('dotarena-mute') === '1'; } catch { /* ignore */ }

function ac() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function tone({ freq = 440, to = null, dur = 0.08, type = 'square', vol = 0.06, delay = 0 }) {
  const a = ac(); if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(Math.max(30, to), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

function noise({ dur = 0.08, vol = 0.08, delay = 0, hp = 600 }) {
  const a = ac(); if (!a) return;
  const t0 = a.currentTime + delay;
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  const g = a.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t0);
}

export const sfx = {
  get muted() { return muted; },
  toggle() {
    muted = !muted;
    try { localStorage.setItem('dotarena-mute', muted ? '1' : '0'); } catch { /* ignore */ }
    if (!muted) sfx.click();
    return muted;
  },
  click() { tone({ freq: 660, to: 880, dur: 0.05, type: 'square', vol: 0.04 }); },
  cast(key, cls = 0) {
    const base = [220, 330, 440][cls % 3];
    if (key === 'r') { tone({ freq: base * 0.75, to: base * 2.2, dur: 0.28, type: 'sawtooth', vol: 0.07 }); noise({ dur: 0.2, vol: 0.05, hp: 300 }); }
    else if (key === 'a') tone({ freq: base * 2, to: base * 1.2, dur: 0.05, type: 'square', vol: 0.035 });
    else tone({ freq: base * 1.5, to: base * 2.6, dur: 0.12, type: 'triangle', vol: 0.055 });
  },
  hit(crit = false) {
    noise({ dur: crit ? 0.12 : 0.06, vol: crit ? 0.13 : 0.07, hp: crit ? 500 : 900 });
    tone({ freq: crit ? 180 : 260, to: crit ? 70 : 120, dur: crit ? 0.14 : 0.07, type: 'square', vol: crit ? 0.1 : 0.05 });
  },
  ko() {
    tone({ freq: 520, to: 130, dur: 0.5, type: 'sawtooth', vol: 0.1 });
    noise({ dur: 0.35, vol: 0.1, hp: 200, delay: 0.05 });
  },
  ui(up = true) { tone({ freq: up ? 520 : 360, to: up ? 760 : 260, dur: 0.09, type: 'square', vol: 0.05 }); },
};
