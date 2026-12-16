# 도트 아레나 — Firebase Realtime Database 경로·보안 규칙 메모

## 1. 콘솔에 실제 게시된 규칙 (2026-12-16 브라우저로 직접 확인)

Firebase 콘솔(프로젝트 `bible-quiz-racing` → Realtime Database → 규칙, 읽기만 함·수정 안 함)에
게시된 라이브 규칙은 아래와 같습니다.

```json
{"rules":{
  ".read": false, ".write": false,
  "rooms": { "$roomCode": {
    ".read": "auth != null",
    "meta": { ".write": "auth != null && (!data.exists() || data.child('hostUid').val() === auth.uid)",
              ".validate": "newData.hasChildren(['hostUid','mapId','laps','state'])", ... },
    "players": { ".read": "auth != null", "$uid": { ".write": "auth != null && auth.uid === $uid", ".validate": "newData.hasChildren(['nickname','slot','ready'])", ... } },
    "events":  { ".read": "auth != null", ".write": "auth != null" },
    "results": { ".read": "auth != null", ".write": "auth != null" }
  }},
  "quizSets": { ... }
}}
```

- **`dotArenaRooms` 경로는 라이브 규칙에 없습니다.** 루트가 `.read/.write: false` 라서
  `dotArenaRooms/...` 읽기·쓰기는 **PERMISSION_DENIED** 가 됩니다.
  (익명 REST 확인: `GET .../dotArenaRooms/PROBE.json` → `401 Permission denied`.)
- 반면 `rooms/$roomCode/events` 와 `rooms/$roomCode/results` 는
  **`auth != null` 이면 자유롭게 읽기/쓰기**가 가능합니다. (레이싱 게임이 이벤트 알림에 쓰는 경로)

## 2. 그래서 기본값은 `DB_MODE: 'live-events'` — 규칙 게시 없이 바로 동작

`src/config.js` 의 `DB_MODE` 기본값이 `'live-events'` 이고, 이때 방 경로는 다음과 같습니다.

```
rooms/dotArena_{6자리코드}/events/arena/
  meta        lobby/{uid}        input/{uid}        state
```

- 레이싱 방 코드는 6자리 영문·숫자(`_` 없음)라 `dotArena_{code}` 와 절대 겹치지 않아
  기존 레이싱 방·이벤트와 충돌하지 않습니다.
- 게시된 라이브 규칙(`events`: auth != null 자유 읽기/쓰기) 안에서 그대로 동작하므로
  **별도 콘솔 작업 없이 1대1 대전이 열립니다.**
- 주의(보안): `events` 경로는 방장 전용 쓰기 제한이 없습니다. 방 코드를 아는 로그인 사용자라면
  누구나 그 방의 데이터를 쓸 수 있습니다(교내 친구끼리 쓰는 수준에서는 허용 가능).
  또 라이브 레이싱 규칙이 나중에 `events` 쓰기를 좁히면 이 모드는 막힐 수 있습니다.

## 3. 더 안전한 `dotArenaRooms` 모드 (선택 — 규칙 게시 필요)

규칙을 게시할 수 있으면 `src/config.js` 에서 **한 줄만** 바꾸세요.

```js
DB_MODE: 'standard',   // → dotArenaRooms/{code}
```

그다음 아래 둘 중 하나로 콘솔 규칙을 게시합니다.

- **A. 기존 규칙에 블록만 추가(권장)**: 콘솔 규칙 편집기에서 `"quizSets": {...}` 뒤에 쉼표를 찍고
  `firebase/dotArenaRooms.rules.snippet.json` 내용을 붙여 넣고 **게시**
- **B. 전체 교체**: `firebase/database.rules.json` 은 현재 라이브 규칙과 같은 `rooms`·`quizSets` 에
  `dotArenaRooms` 를 더한 전체 파일입니다. 그대로 붙여 넣고 **게시**.
  *(이 저장소의 전체 파일은 `bible-quiz-racing-repo` 의 최신 초안 기준이라, 그 초안에만 있는
  `rooms` 하위 규칙(quiz/answers/items)도 포함되어 있습니다. 라이브 `rooms` 규칙을 그대로
  유지하려면 A 방법을 쓰세요.)*

### `dotArenaRooms` 규칙 요약

| 경로 | 읽기 | 쓰기 |
|---|---|---|
| `dotArenaRooms/$code` | 로그인 사용자 | 방장만, **방 삭제(전체 null)** 일 때만 |
| `.../meta` | 로그인 사용자 | 방장(`hostUid`)만. state·round·문자열 길이 검증 |
| `.../lobby/$uid` | 로그인 사용자 | 본인 또는 방장(준비·재대결 초기화) |
| `.../input/$uid` | 로그인 사용자 | 본인(입력·스킬 발동). 방장은 삭제만 |
| `.../state` | 로그인 사용자 | 방장만. 압축 JSON 스냅샷 문자열(≤ 24,000자) |

게시 시점과 무관하게 앱 코드는 동일합니다. `src/net/memory.js` 로 두 모드 모두 테스트되어 있습니다.

## 4. 승인된 도메인 · 로그인

- `bible-quiz-racing` Firebase Auth 승인 도메인에 `watashihayool.github.io` 가 이미 있어
  `https://watashihayool.github.io/<저장소명>/` 배포 시 그대로 Google 로그인이 동작합니다.
- 계정 제한은 `src/config.js` 의 `ALLOWED_DOMAIN` 한 줄: `null`(기본, 전체 허용) ↔ `'ya.or.kr'`(학교 계정만).
- 로그인하지 않았거나 권한이 거부되면 앱은 상단 토스트로 원인과 안내를 보여줍니다.
