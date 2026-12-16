# ⚔️ 도트 아레나 (Dot Arena)

2등신(치비) 도트 캐릭터 **검사 · 마법사 · 궁수**가 싸우는 픽셀 아트 아레나.
원본 `도트 아레나` HTML(허수아비 연습장)을 발전시켜 **Google 로그인**과
**6자리 방 코드 기반 실시간 1대1 대전**을 추가한 정적 웹 게임입니다.

바닐라 ES 모듈 + Canvas 2D, 빌드 도구 없음 → GitHub Pages 루트(`index.html`)에서 바로 열립니다.

## 게임 모드

- **허수아비 연습**: 클릭 이동 · 허수아비 클릭 시 사거리까지 다가가 자동 평타 ·
  마우스 조준 + Q W E R 스킬 · 총 피해/초당 피해 · 더미 초기화 (원본 감성·수치 계승)
- **1대1 대전**: Google 로그인 → 방 만들기(6자리 코드) 또는 코드 입력 입장 →
  대기실(닉네임·직업 실시간 표시, 준비/방장 시작) → 3-2-1 카운트다운 →
  HP 1000 실시간 전투 → K.O. → 결과 화면(다시 싸우기 / 메뉴로)

두 모드 모두 **원본 도트 아레나와 똑같은 기본 틀**로 조작합니다.

## 조작 (연습장 · 1대1 공통 — 원본 틀 그대로)

| 입력 | 동작 |
|---|---|
| 클릭(좌/우 모두) | 그 지점으로 이동 · 바닥에 **초록 이동 링**이 퍼진다 (`World.mk`, `#7dff8a`) |
| 상대(허수아비·1대1 상대) 클릭 | **타겟 고정**(`f.tg`) → 상대 도트 외곽에 **빨간 테두리**(`#ff3b3b`) → 평타 사거리까지 스스로 다가가 **자동 평타** |
| 마우스 이동 | 조준 (Q W E R 은 마우스 방향으로 발사) |
| Q / W / E / R | 스킬 발동 |
| 캔버스 왼쪽 아래 네모난 칸 | 스킬 쿨타임 (원본 `hudDraw` — 20×20 픽셀 칸 5개, 준비 시 노란 테두리, 쿨타임 중 어두운 오버레이 + 남은 초) |

캔버스 아래 HTML 스킬 슬롯(`#hud`, `#hud2`)은 원본 CSS처럼 PC에서 숨기고(`#hud{display:none}`),
터치 기기에서만 보입니다(`body.touch`). 터치 슬롯을 누르면 그 스킬이 발동합니다.

## 2등신 도트 캐릭터

`src/sprites.js` — 24×32 픽셀 캔버스에 머리 약 16px(전체의 절반 이상), 몸통 8px,
짧은 다리·부츠 5px의 확실한 2등신 비율로 다시 그렸습니다.

- **검사**: 갈색 삐죽머리 + 빨간 머리띠(매듭) · 파란 튜닉 · 가슴 판금과 황금 문장 ·
  강철 견갑 · 왼팔 방패 · 동적으로 그리는 검(베기 궤적)
- **마법사**: 금띠와 별이 달린 뾰족한 보라 모자(끝이 살짝 굽음) · 보라 로브(금테·단추) ·
  보랏빛 옆머리 · 수정 구슬 지팡이
- **궁수**: 깃털이 꽂힌 초록 후드(꼭다리) · 얼굴 창 · 가죽 끈·허리띠·등 뒤 화살통 ·
  조준선을 따라 휘어지는 활과 화살
- 걷기 2프레임(다리 번갈아 들기), 피격 시 흰 실루엣 플래시, 사망 시 쓰러지는 연출
- 시작 화면 큰 프리뷰(`#hero`, 224×192), 캐릭터 선택 카드(`.pv`), 대기실 카드,
  인게임 전장(`#c`, `#c2`)에 모두 같은 스프라이트 사용

## Google 로그인 (Firebase Auth)

- `src/firebase.js` 가 CDN 에서 Firebase v11.0.2 모듈을 동적으로 불러옵니다.
  (오프라인이어도 연습장·캐릭터 선택은 그대로 동작)
- `bible-quiz-racing` 프로젝트 재사용 (`authDomain: bible-quiz-racing.firebaseapp.com`,
  `databaseURL: https://bible-quiz-racing-default-rtdb.asia-southeast1.firebasedatabase.app`)
- 시작 화면 · 1대1 화면 상단에 도트 UI 스타일 **Google 로그인** 버튼,
  로그인 후에는 프로필 사진·이름·이메일·**로그아웃** 표시
- `src/config.js` 의 `ALLOWED_DOMAIN` 한 줄로 제한 전환:
  - `ALLOWED_DOMAIN: null` (기본) → 모든 Google 계정 허용
  - `ALLOWED_DOMAIN: 'ya.or.kr'` → `@ya.or.kr` 학교 계정만 허용
    (로그인 후 도메인 불일치 시 자동 로그아웃 + 안내, Google 계정 선택창에 `hd` 힌트)

## 1대1 실시간 대전 구조

기본 `DB_MODE: 'live-events'` 는 **지금 콘솔에 게시된 기존 레이싱 규칙을 그대로 두고도 동작**하도록
`rooms/dotArena_{code}/events/arena` 아래에 방을 만듭니다. (레이싱 방 코드는 `_`가 없는
6자리라 충돌 없음. 자세한 배경은 `firebase/database.rules.notes.md`)

```
rooms/dotArena_{code}/events/arena/          (또는 DB_MODE:'standard' + 규칙 게시 후 dotArenaRooms/{code}/)
  meta           { hostUid, hostName, state: lobby|countdown|fighting|finished,
                   round, winnerUid, startedAt, createdAt, updatedAt }
  lobby/{uid}    { uid, name, charIndex, ready, rematch, online, joinedAt }
  input/{uid}    { k, ax, ay, cs, ck, cax, cay, at }   ← 참가자의 이동/조준/스킬 발동
  state          "<압축 JSON 스냅샷 문자열>"             ← 방장만 기록
```

- `DB_MODE`: `'live-events'`(기본, 즉시 동작) ↔ `'standard'`(`dotArenaRooms/{code}`,
  `firebase/database.rules.json` 게시 후 더 안전한 방장 전용 쓰기 보호). `src/config.js` 한 줄 전환.

- **방장 권위 판정**: 방장 클라이언트가 두 참가자의 입력을 받아 `World(pvp=true)` 를 60Hz 로
  시뮬레이션하고, 3틱마다(20Hz) `state` 에 스냅샷을 기록합니다.
- **게스트**: 스냅샷을 약 90ms 지연 보간(위치·투사체)으로 부드럽게 그리고, 자기 이동은
  로컬 예측 후 스냅샷과 보정합니다. 스킬은 낙관적 쿨다운으로 즉시 반응.
- **전투**: HP 1000 · 평타/스킬 쿨타임 HUD · 대미지·크리티컬(25%, ×1.75)·넉백 ·
  투사체/폭발/장판/지연 낙하 판정 · KO 연출 · 결과 화면 · 양쪽 투표 재대결(ROUND 증가)
- **밸런스**: 연습장 수치는 원본 그대로, 1대1은 `PVP_SCALE = 3` 배(장판·메테오는 개별 `pvpDmg`)로
  HP 1000 기준 약 10~15초 승부. 궁극기 쿨다운은 1.25배.
- **접속 끊김**: `onDisconnect` 로 `lobby/{uid}/online=false` → 상대에게 알림, 방장은 로비 복귀.
- **방 코드**: 혼동 문자(0/O/1/I)를 뺀 6자리, 복사 버튼 제공.

### Firebase 규칙 확인 결과

2026-12-16 Firebase 콘솔에서 직접 확인한 라이브 규칙에는 `rooms` + `quizSets` 뿐이고
`dotArenaRooms` 는 없습니다(루트 잠김 → 접근 거부). 다만 `rooms/$code/events` 가
`auth != null` 자유 읽기/쓰기라서, 기본값 `DB_MODE:'live-events'` 로 규칙 게시 없이도
1대1이 동작합니다. 더 안전한 전용 루트(`dotArenaRooms`)를 쓰려면
`firebase/database.rules.json` 또는 `dotArenaRooms.rules.snippet.json` 을 콘솔에 게시하고
`DB_MODE` 를 `'standard'` 로 바꾸면 됩니다. 자세한 내용은 `firebase/database.rules.notes.md`.

## 파일 구조

```
index.html            화면 마크업 (메뉴·캐릭터·연습장·1대1 입장·대기실·1대1 전투)
styles.css            도트 UI 스타일
src/
  config.js           ALLOWED_DOMAIN·DB_MODE·HP·타이밍·Firebase 설정 (단일 출처)
  characters.js       3종 캐릭터 팔레트·스킬 정의 (원본 계승 + pvp 수치)
  sprites.js          2등신 도트 스프라이트·무기·미리보기 렌더링
  icons.js            16×16 스킬 아이콘 15종
  audio.js            WebAudio 합성 효과음 (타격/스킬/KO, 소리 끄기)
  sim.js              World 전투 시뮬레이션 (연습장 + 1대1 공용)
  snapshot.js         스냅샷 pack/unpack
  render.js           배경·이펙트·전투 장면 렌더링
  duel.js             DuelSession — 방/로비/권위 시뮬레이션/게스트 예측·보간/재대결
  firebase.js         Firebase Auth + Realtime Database 어댑터 (동적 import)
  net/memory.js       테스트용 인메모리 어댑터 (동일 인터페이스)
  main.js             화면 전환·로그인 UI·루프·HUD·입력
firebase/             콘솔 라이브 규칙 확인 결과·보안 규칙(전체/스니펫)·게시 안내
tests/                Playwright 검증 스크립트 (unit / solo / ui_flow / preview)
```

## 검증 (로컬 HTTP 서버 + Playwright 헤드리스)

```bash
python3 tests/run_unit.py    # 단위·세션 통합 테스트 (26개 — 클릭 이동·타겟/링/테두리 렌더 포함)
python3 tests/solo_check.py  # 연습장 3종 캐릭터 이동·평타·QWER·캔버스 HUD·초기화 (52개)
python3 tests/ui_flow.py     # 1대1 UI E2E: 방 생성→복사→입장→준비→시작→클릭 이동·타겟→KO→재대결→이탈 (50개)
python3 tests/preview.py     # 시작·캐릭터 선택 스크린샷 → work/dot-arena-preview.png
python3 tests/live_check.py  # 배포된 라이브 URL 검증 (HTTP 200·콘솔 에러 0건·캐릭터/캔버스 HUD/링/테두리)
```

- 콘솔 에러·pageerror 0건 확인
- 1대1 UI 테스트는 `src/net/memory.js` 인메모리 허브를 어댑터 자리에 주입해
  실제 화면·세션 로직을 그대로 구동합니다 (Firebase 로그인 없이).
- 실제 Firebase Auth/RTDB 연동은 콘솔 규칙 게시 후 두 Google 계정으로 확인이 필요합니다.

## GitHub Pages 배포

1. 새 저장소(예: `dot-arena`, Public)를 만들고 이 폴더를 push
2. Settings → Pages → Branch: `main` / `/ (root)` 저장
3. `https://<아이디>.github.io/dot-arena/` 접속
4. Firebase 콘솔에서 `dotArenaRooms` 규칙 게시 (`firebase/database.rules.notes.md`)
