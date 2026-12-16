/**
 * src/characters.js — 캐릭터 3종(검사·마법사·궁수), 팔레트, 스킬 정의
 *
 * 스킬 수치는 원본 도트 아레나의 연습장 밸런스를 그대로 계승한다.
 * 1대1(pvp)에서는 World 가 PVP_SCALE 을 곱해(또는 pvpDmg 로 대체해) HP 1000 기준에 맞춘다.
 */

export function dk(hex, f) {
  return '#' + [1, 3, 5]
    .map((i) => Math.min(255, Math.round(parseInt(hex.substr(i, 2), 16) * f)).toString(16).padStart(2, '0'))
    .join('');
}

export function pal(h, b, l, extra = {}) {
  return {
    h, H: dk(h, 0.65), J: dk(h, 1.45),
    b, B: dk(b, 0.65), K: dk(b, 1.35),
    l, L: dk(l, 0.55),
    s: '#f2c9a0', S: '#d9a77c', o: '#1a1420', e: '#241c2e',
    ...extra,
  };
}

const GOLD = '#ffd84d';
const GOLD_D = '#c79a2a';
const WHITE = '#ffffff';
const BLUSH = '#ff9aa8';
const MOUTH = '#a84e3c';

export const CH = [
  {
    id: 'knight',
    n: '검사',
    d: '가까이서 베고 돌진하는 근접 전사',
    pal: pal('#8a4a22', '#3f6fd8', '#2a3f7a', {
      i: '#6fb0ff', r: '#e8483c', rL: '#ff8070', rD: '#a82a22',
      m: '#dbe4ee', M: '#93a5b8', g: GOLD, G: GOLD_D, k: '#5a3a22', kL: '#8a5a32', w: WHITE, p: BLUSH, mo: MOUTH,
    }),
    w: 'sword',
    spd: 1.3,
    rng: 40,
    sk: {
      a: { n: '베기', d: '조준 방향의 가까운 적을 벤다', cd: 0.35, f: (c) => c.add({ x: c.f.x + c.c * 20, y: c.f.y + c.s * 20, r: 17, dmg: 9, delay: 3, life: 8, kb: 3, col: '#fff3c4' }) },
      q: { n: '돌진 베기', d: '앞으로 돌진하며 크게 벤다', cd: 5, f: (c) => { c.f.dash = 8; c.f.dvx = c.c * 7; c.f.dvy = c.s * 7; c.add({ x: c.f.x + c.c * 58, y: c.f.y + c.s * 58, r: 22, dmg: 28, delay: 8, life: 10, kb: 9, col: '#8ec5ff' }); } },
      w: { n: '광폭화', d: '3초간 이동과 공격이 빨라진다', cd: 8, f: (c) => { c.f.buff = 180; } },
      e: { n: '회전 베기', d: '주변을 두 번 휩쓴다', cd: 6, f: (c) => { c.add({ x: c.f.x, y: c.f.y, r: 36, dmg: 22, delay: 3, kb: 7, col: '#cfe3ff' }); c.add({ x: c.f.x, y: c.f.y, r: 36, dmg: 22, delay: 15, kb: 7, col: '#cfe3ff' }); } },
      r: { n: '대검기', d: '관통하는 거대한 검기를 날린다', cd: 20, f: (c) => c.sh(c.a, 5, { r: 14, dmg: 90, kb: 14, pierce: 1, life: 70, col: '#ffe27a' }) },
    },
  },
  {
    id: 'mage',
    n: '마법사',
    d: '멀리서 폭발과 장판을 쓰는 원거리 딜러',
    pal: pal('#6a3fa0', '#6f46b8', '#3d2a6b', {
      i: '#c08cff', g: GOLD, G: GOLD_D, k: '#4a3320', kL: '#7a5630', w: WHITE, p: BLUSH, mo: MOUTH, orb: '#d7a6ff',
    }),
    w: 'staff',
    spd: 1.1,
    rng: 120,
    sk: {
      a: { n: '마력탄', d: '작은 마력 구체를 쏜다', cd: 0.45, f: (c) => c.sh(c.a, 4.5, { r: 4, dmg: 7, life: 80, kb: 2, col: '#d7a6ff' }) },
      q: { n: '파이어볼', d: '맞으면 폭발하는 불덩이', cd: 4, f: (c) => c.sh(c.a, 3.5, { r: 8, dmg: 32, kb: 5, life: 80, col: '#ff8a3d', exp: (e) => ({ x: e.x, y: e.y, r: 24, dmg: 15, kb: 6, col: '#ffb36b' }) }) },
      w: { n: '얼음 장판', d: '마우스 위치에 지속 피해 장판', cd: 7, f: (c) => { const [x, y] = c.tgt(130); c.add({ kind: 'z', x, y, r: 30, dmg: 5, pvpDmg: 16, tick: 10, life: 150, col: '#9be7ff' }); } },
      e: { n: '순간이동', d: '조준 방향으로 이동, 출발지가 폭발', cd: 8, f: (c) => { c.add({ x: c.f.x, y: c.f.y, r: 26, dmg: 12, kb: 5, col: '#d7a6ff' }); c.f.x += c.c * 75; c.f.y += c.s * 75; } },
      r: { n: '메테오', d: '잠시 후 마우스 위치에 운석 낙하', cd: 22, f: (c) => { const [x, y] = c.tgt(170); c.add({ x, y, r: 44, dmg: 130, pvpDmg: 360, kb: 14, delay: 70, life: 14, col: '#ff5a3d', fall: 1 }); } },
    },
  },
  {
    id: 'archer',
    n: '궁수',
    d: '화살로 거리를 유지하며 싸우는 사수',
    pal: pal('#7a4a24', '#2f8a46', '#1f5c31', {
      i: '#7de06f', g: GOLD, G: GOLD_D, k: '#5a3a22', kL: '#8a5a32', w: WHITE, p: BLUSH, mo: MOUTH, q: '#9a6a3a',
    }),
    w: 'bow',
    spd: 1.4,
    rng: 140,
    sk: {
      a: { n: '화살', d: '빠른 화살을 쏜다', cd: 0.3, f: (c) => c.sh(c.a, 6.5, { r: 3, dmg: 8, life: 60, kb: 2, col: '#eaffd9' }) },
      q: { n: '삼연사', d: '부채꼴로 화살 세 발', cd: 4, f: (c) => [-0.18, 0, 0.18].forEach((o) => c.sh(c.a + o, 6, { r: 3, dmg: 14, life: 60, kb: 3, col: '#eaffd9' })) },
      w: { n: '백스텝', d: '뒤로 물러나며 화살 한 발', cd: 6, f: (c) => { c.f.dash = 8; c.f.dvx = -c.c * 6.5; c.f.dvy = -c.s * 6.5; c.sh(c.a, 6, { r: 3, dmg: 12, life: 60, kb: 4, col: '#ffd166' }); } },
      e: { n: '폭발 화살', d: '맞으면 폭발하는 화살', cd: 7, f: (c) => c.sh(c.a, 5, { r: 4, dmg: 22, kb: 4, life: 80, col: '#ffd166', exp: (e) => ({ x: e.x, y: e.y, r: 28, dmg: 28, kb: 8, col: '#ffb36b' }) }) },
      r: { n: '화살비', d: '마우스 위치에 화살이 쏟아진다', cd: 20, f: (c) => { const [x, y] = c.tgt(150); c.add({ kind: 'z', x, y, r: 52, dmg: 9, pvpDmg: 14, tick: 8, delay: 20, life: 100, col: '#9ee37d' }); } },
    },
  },
];

export const SKILL_KEYS = ['a', 'q', 'w', 'e', 'r'];
