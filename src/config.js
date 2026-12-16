/**
 * src/config.js — 도트 아레나 설정 (단일 출처)
 *
 * · ALLOWED_DOMAIN: null 이면 모든 Google 계정 허용, 'ya.or.kr' 로 바꾸면 학교 계정만 허용.
 * · DB_ROOT: Firebase Realtime Database 안에서 도트 아레나가 쓰는 최상위 경로.
 *   기존 bible-quiz-racing 의 `rooms/` · `quizSets/` 와 겹치지 않도록 별도 루트를 쓴다.
 *   (보안 규칙 게시는 firebase/database.rules.notes.md 참고)
 */
export const CONFIG = Object.freeze({
  /** null = 모든 Google 계정 허용 / 'ya.or.kr' = @ya.or.kr 학교 계정만 허용 */
  ALLOWED_DOMAIN: null,

  /** Realtime Database 루트 (기존 rooms/·quizSets/ 와 분리) */
  DB_ROOT: 'dotArenaRooms',

  /**
   * 1대1 방을 저장할 경로 방식
   *  · 'live-events' (기본): rooms/dotArena_{code}/events/arena
   *      → 2026-12-16 현재 콘솔에 게시된 기존 레이싱 규칙을 그대로 두고도 바로 동작한다.
   *        (라이브 규칙은 rooms/$roomCode/events 와 results 에 auth != null 자유 읽기/쓰기를 허용.
   *         레이싱 방 코드는 6자 영문·숫자라 '_'가 든 dotArena_ 방과 겹치지 않는다.)
   *      → 단, events 경로는 방장 전용 쓰기 제한이 없어 코드를 아는 로그인 사용자는 쓸 수 있다.
   *  · 'standard': dotArenaRooms/{code}
   *      → 방장 전용 쓰기 보호 규칙(firebase/database.rules.json)을 콘솔에 게시한 뒤 사용.
   */
  DB_MODE: 'live-events',

  /** 방 코드 길이·문자 (혼동되는 0/O/1/I 제외) */
  ROOM_CODE_LENGTH: 6,
  ROOM_CODE_CHARS: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',

  /** 1대1 설정 */
  MAX_HP: 1000,
  COUNTDOWN_MS: 3200,
  KO_MS: 1400,
  SNAPSHOT_EVERY_TICKS: 3,

  /** Firebase 프로젝트 (bible-quiz-racing, Spark 무료 요금제) */
  FIREBASE: Object.freeze({
    apiKey: 'AIzaSyDPranC7gfj1FQNM2qsRLZQ_SHSEs1zijc',
    authDomain: 'bible-quiz-racing.firebaseapp.com',
    projectId: 'bible-quiz-racing',
    storageBucket: 'bible-quiz-racing.firebasestorage.app',
    messagingSenderId: '560529102006',
    appId: '1:560529102006:web:565ff29b676f1459080217',
    databaseURL: 'https://bible-quiz-racing-default-rtdb.asia-southeast1.firebasedatabase.app',
  }),
});

/** 방 코드에 대한 실제 DB 루트 경로 */
export function roomPath(code, cfg = CONFIG) {
  return cfg.DB_MODE === 'standard'
    ? `${cfg.DB_ROOT}/${code}`
    : `rooms/dotArena_${code}/events/arena`;
}

