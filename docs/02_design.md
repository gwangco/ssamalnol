# 2공정: 시스템 설계서 (`docs/02_design.md`)

- **서비스명**: 싸우지말고놀러가자 (약칭: **싸말놀**)
- **작성일**: 2026-12-18
- **버전**: v1.1 (분리 대화 리뷰 #2 반영 완료)
- **기반 문서**: `docs/01_requirements.md` (v1.1)

---

## 1. 시스템 아키텍처 및 기술 스택 선택 근거

### 아키텍처 다이어그램
```mermaid
flowchart LR
    U1["사용자 브라우저 (방장/일행/열람자)"] -->|HTTPS / App Router| NEXT["Next.js 15 (Vercel)"]
    U1 <-->|WebSocket Realtime / Auth / RPC| SUPA["Supabase (Auth · PostgreSQL · private RLS · Realtime)"]
    NEXT -->|GET /api/weather (5s 타임아웃)| METEO["Open-Meteo Geocoding & Forecast API"]
    NEXT -->|POST /api/ai-itinerary (12s 타임아웃, 서버 키)| GEMINI["Google Gemini API (gemini-3.5-flash-lite 등)"]
    NEXT -->|사용자 세션 JWT로 save_ai_recommendation RPC| SUPA
```

### 스택 선택 근거
| 구성 요소 | 선택 기술 | 선택 근거 |
| :--- | :--- | :--- |
| **프레임워크** | Next.js 15 (App Router, TypeScript) | 서버 컴포넌트/Route Handler를 한 프로젝트에 담아 `GEMINI_API_KEY`를 서버에 격리할 수 있고, Vercel에 0-config로 배포 가능하다. |
| **스타일링** | Tailwind CSS v4 + `lucide-react` | 반응형 2단/1단 보드 레이아웃과 상태 배지를 빠르게 구축하고 일관된 시각 시스템을 유지하기 적합하다. |
| **인증·DB·실시간** | Supabase (Auth + PostgreSQL + RLS + RPC + Realtime) | 무료 티어 안에서 이메일 인증, `private` 스키마 격리 헬퍼, 원자적 `SECURITY DEFINER` RPC, DB Trigger, 다중 사용자 실시간 동기화를 단일 백엔드로 통합한다. |
| **외부 API** | Open-Meteo (날씨) + Gemini API (AI 동선) | Open-Meteo는 API 키·결제 없이 무료 기상 예보를 제공하고, Gemini는 무료 티어로 장소·득표·날씨 기반 갈등 조정 추천을 생성한다. |
| **테스트** | Vitest | TypeScript 도메인 규칙(상태 전이, 유효성, 투표 집계) 및 `fetch` 모킹 기반 외부 API 폴백 경로를 빠르게 단위 검증한다. |

---

## 2. 데이터 모델 (ERD 및 설계 근거)

### ERD
```mermaid
erDiagram
    profiles ||--o{ trips : creates
    profiles ||--o{ trip_members : joins
    trips ||--|| trip_invites : has
    trips ||--o{ trip_members : contains
    trips ||--o{ places : contains
    trips ||--o{ votes : scopes
    trips ||--o{ ai_recommendations : stores
    places ||--o{ votes : receives

    profiles {
        uuid id PK
        text nickname
        timestamptz updated_at
    }
    trips {
        uuid id PK
        text title
        text destination
        date start_date
        date end_date
        text status "planning | locked"
        boolean is_public_shared
        uuid created_by FK
        timestamptz created_at
    }
    trip_invites {
        uuid trip_id PK, FK
        text invite_code UK
        timestamptz created_at
    }
    trip_members {
        uuid id PK
        uuid trip_id FK
        uuid user_id FK
        text role "host | member"
        text nickname
        timestamptz joined_at
    }
    places {
        uuid id PK
        uuid trip_id FK
        uuid created_by FK
        text creator_nickname
        text name
        text category "food|sightseeing|cafe|stay|etc"
        text memo
        integer estimated_cost
        integer preferred_day
        text status "proposed|voting|confirmed|rejected"
        integer confirmed_day
        integer confirmed_order
        timestamptz created_at
    }
    votes {
        uuid id PK
        uuid trip_id FK
        uuid place_id FK
        uuid user_id FK
        smallint value "+1 | -1"
        timestamptz created_at
    }
    ai_recommendations {
        uuid id PK
        uuid trip_id FK
        uuid requested_by FK
        text requester_nickname
        text source "gemini | fallback"
        text summary
        jsonb itinerary_json
        text conflict_tip
        text weather_tip
        text fallback_reason
        timestamptz created_at
    }
```

### 주요 설계 결정 근거
1. **`trip_invites` 테이블 분리 (`invite_code` 유출 원천 차단)**:
   - `trips`를 공개 열람(`is_public_shared = true`) 허용하면 비로그인/비멤버도 `trips`를 SELECT하고 Realtime으로 수신한다. `trip_invites`를 별도 테이블로 분리해 `private.is_trip_member(trip_id)`일 때만 SELECT를 허용하고, 초대 코드 가입은 `join_trip_by_code` RPC로만 수행한다.
2. **`private` 스키마 헬퍼 격리 & `GRANT EXECUTE` 최소화**:
   - `is_trip_member`, `is_trip_host`, `is_trip_readable`, `is_trip_planning` 함수는 PostgREST에 노출되는 `public` 대신 **`private` 스키마**에 두어 비인가자가 `/rest/v1/rpc/...`로 방 존재 여부나 잠금 상태를 탐지(Oracle)하는 것을 차단한다.
   - 모든 쓰기 RPC는 `REVOKE ALL FROM PUBLIC; GRANT EXECUTE ... TO authenticated;`로 제한하며, 초대 코드 생성 시 암호학적으로 안전한 `gen_random_bytes()`를 사용한다.
3. **원자적 RPC 캡슐화 (`create_trip_with_host`, `join_trip_by_code`, `transition_place_status`, `move_confirmed_place`, `save_ai_recommendation`, `update_trip_settings`)**:
   - 단순 RLS `UPDATE/DELETE`는 잠금/권한 충돌 시 에러 없이 **0행 무음 성공**으로 끝날 수 있다. 핵심 상태 변경·확정 순서 스왑·AI 저장을 `FOR UPDATE`/`FOR SHARE` 행 잠금을 건 `SECURITY DEFINER` RPC로 구현해 동시성 충돌 시 명확한 한국어 오류를 반환하고 순서 중복(`confirmed_order`)을 원천 방지한다.
   - `ai_recommendations`는 클라이언트 직접 `INSERT` RLS를 제거하고 `save_ai_recommendation` RPC(PostgreSQL advisory lock 기반 10초 쿨다운 + 활성 후보 ≥ 1개 검증 + 서버 측 닉네임 조회)로만 저장되도록 차단해 REST 직접 우회를 막는다.
4. **이중 무결성 트리거 (`places`, `votes`, `trips`)**:
   - `places`: `INSERT` 시 `creator_nickname`을 `trip_members.nickname`에서 강제 덮어쓰고 제어문자·앞뒤 공백을 정제. `UPDATE` 시 `name, category, memo, estimated_cost, preferred_day, creator_nickname` 불변 강제(`W-05` 우회 방지).
   - `votes`: `BEFORE INSERT OR UPDATE OR DELETE` 트리거로 `trips`/`places`를 `FOR SHARE` 잠금 검증하고, `UPDATE` 시 `id, trip_id, place_id, user_id, created_at` 변조를 전면 차단한다.
5. **실시간 동기화 & 갭 복구 전략**:
   - `trips` 채널 구독 필터는 **`id=eq.<tripId>`**, `trip_members` / `places` / `votes` / `ai_recommendations`는 **`trip_id=eq.<tripId>`**를 사용한다.
   - `ai_recommendations`와 `trip_members`는 `UPDATE`/`DELETE` 빈도가 없고 대용량 JSON 페이로드 낭비를 막기 위해 `REPLICA IDENTITY DEFAULT`를 유지한다(`trips`, `places`, `votes`는 `FULL`).
   - 방장이 `is_public_shared=false`로 전환 시 Realtime Broadcast(`visibility_revoked`)를 발행해 열람자 화면을 즉시 접근 제한 화면으로 전환한다.
   - 채널 `SUBSCRIBED` 진입/재연결 시, `online`·`visibilitychange` 복귀 시, 그리고 `onAuthStateChange` 시 `supabase.realtime.setAuth()` 적용 및 스냅샷 재조회를 수행해 누락 이벤트를 복구한다. 로그아웃(`SIGNED_OUT`) 시에는 `invite_code` 등 멤버 상태를 즉시 폐기한다.

---

## 3. 상태 전이 및 경계 처리 설계

### 3.1 라우팅·세션·404/403 경계 규칙 (`/trips/[id]`, `/auth`)
- `/trips/[id]` 접속 시 먼저 UUID 형식을 검증한다(비정상 UUID → 즉시 `404`).
- `trips` 조회 결과가 없을 때:
  - **비로그인 상태**: 비공개 방이거나 미존재 방일 수 있으므로 `/auth?next=/trips/[id]` 로그인 유도 안내 화면(Next.js App Router UI) 표시.
  - **로그인 비멤버 상태**: `is_public_shared=false` 비공개 방이거나 미존재 방임을 안내하고 홈에서 초대 코드로 참여할 수 있는 CTA 제공.
- `/auth?next=...`: 반드시 `/`로 시작하고 `//`로 시작하지 않는 내부 경로만 허용(Open Redirect 차단). 이미 로그인된 사용자가 `/auth` 방문 시 안전 경로로 리다이렉트.

### 3.2 여행 방 상태 (`trips.status`)
| 현재 상태 | 이벤트 | 행위자 | 다음 상태 | 부수 효과 및 제약 |
| :--- | :--- | :--- | :--- | :--- |
| `planning` | 방 잠금 토글 (`update_trip_settings`) | `host` | `locked` | 모든 장소 추가/삭제/투표/상태전이/일차이동/신규초대/AI요청 차단 |
| `locked` | 잠금 해제 토글 (`update_trip_settings`) | `host` | `planning` | 모든 협업 기능 재개 |

### 3.3 장소 후보 상태 (`places.status`) — 방이 `planning`일 때만 허용
| 현재 상태 | 이벤트 | 허용 권한 | 다음 상태 | 부수 효과 / 데이터 변경 |
| :--- | :--- | :--- | :--- | :--- |
| `proposed` | 투표 시작 (`start_voting`) | `host` | `voting` | 작성자 본인 삭제 권한 잠김(방장만 삭제 가능) |
| `proposed` | 보류 (`reject`) | `host` | `rejected` | `confirmed_day = null`, `confirmed_order = null` |
| `voting` | 제안 되돌리기 (`demote`) | `host` | `proposed` | 기존 `votes` 유지 (단, **표가 1개라도 있으면 작성자 삭제 불가**, 방장만 삭제 가능) |
| `voting` | 일정 확정 (`confirm`) | `host` | `confirmed` | `confirmed_day`(1..N 필수), `confirmed_order = coalesce(MAX+1, 0)` 원자 할당 |
| `voting` | 보류 (`reject`) | `host` | `rejected` | `confirmed_day = null`, `confirmed_order = null` |
| `confirmed` | 확정 철회 (`unconfirm`) | `host` | `voting` | 기존 `votes` 유지, `confirmed_day = null`, `confirmed_order = null` |
| `rejected` | 재논의 복원 (`reopen`) | `host` | `proposed` | 기존 `votes` 유지, `confirmed_day = null`, `confirmed_order = null` |

---

## 4. 역할별 권한 매트릭스 및 DB/API 보호 수단

| 기능 / 액션 | `host` (`planning`) | `member` (`planning`) | `host` (`locked`) | `member` (`locked`) | 로그인 비멤버 | 비로그인 (`anon`) | DB/API 보호 수단 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| 방 보드 열람 (`is_public_shared=true`) | O | O | O | O | O (읽기전용) | O (읽기전용) | `private.is_trip_readable` RLS |
| 방 보드 열람 (`is_public_shared=false`) | O | O | O | O | X (비공개안내) | X (`/auth`유도) | `private.is_trip_readable` RLS |
| `invite_code` 조회 | O | O | O | O | **X** | **X** | `trip_invites` 분리 + `anon` SELECT 미부여 + `is_trip_member` RLS |
| 방 잠금 / 공유 설정 변경 | O | X | O(잠금해제/공유만) | **X** | X | X | `update_trip_settings` RPC + `trips` Trigger |
| 초대 코드로 방 참여 | N/A(이동) | N/A(이동) | **X** | **X** | O (`planning`만) | X (`/auth` 유도) | `join_trip_by_code` RPC (`FOR SHARE`, 멱등) |
| 장소 후보 추가 | O | O | X | X | X | X | `places` INSERT RLS + `enforce_place_insert_rules` |
| 본인 `proposed` (무투표) 장소 삭제 | O | O | X | X | X | X | `places` DELETE RLS (`NOT EXISTS votes`) + `.select()` 검증 |
| 투표 있는 `proposed`·기타 상태·타인 장소 삭제 | O | X | X | X | X | X | `places` DELETE RLS (`is_trip_host`) |
| 장소 투표 (`+1/-1`, `proposed/voting`) | O | O | X | X | X | X | `votes` RLS + `enforce_vote_write_rules` Trigger(`FOR SHARE`) |
| 장소 상태 전이 / 확정 일정 순서·일차 이동 | O | X | X | X | X | X | `transition_place_status` / `move_confirmed_place` RPC |
| AI 동선 추천 요청 (`/api/ai-itinerary`) | O | O (10초 쿨다운) | X (403) | X (403) | X (403) | X (401) | API Route 검증 + `save_ai_recommendation` RPC |

---

## 5. 외부 API 및 실패·지연 처리 설계

### 5.1 날씨 예보 API (`GET /api/weather?destination=...&startDate=...&endDate=...`)
- `DESTINATION_ALIASES` 보조 매핑 + Open-Meteo Geocoding(`count=1&language=ko`) + Forecast(`5초 타임아웃`).
- 예보 범위(오늘~+16일)만 날씨 데이터 매핑, 범위 밖 날짜는 `status: 'out_of_range'` 표시.
- 실패 시(`city_not_found`, `timeout`, `upstream_error`, `invalid_params`) 구조화된 폴백 JSON 반환 + 재시도 버튼(3초 디바운스).

### 5.2 AI 동선 추천 API (`POST /api/ai-itinerary`)
- 인증(`401`) → 멤버(`403`) → `planning` 상태(`403`) → 활성 후보 ≥ 1개(`400`) → 최근 요청 10초 쿨다운(`429`, UI에서는 DB 최신 `created_at` 기준으로 새로고침 후에도 쿨다운 유지).
- 프롬프트 인젝션 방어(장소 JSON 분리) + `gemini-3.5-flash-lite` (12초 타임아웃, `404`/빈 응답 시 `gemini-flash-latest` → `gemini-3-flash-preview` 순차 재시도; 실 API 검증에서 `2.5-flash`/`2.0-flash` 종료 확인에 따라 현행 모델 반영) + 스키마/`place_id` 중복·존재 여부/`day(1..N)` 범위 검증.
- 실패·타임아웃·파싱 오류·키 미설정 시 `buildFallbackItinerary()` 실행 후 `save_ai_recommendation` RPC로 DB 저장.

---

## 6. 분리 대화 리뷰 #2 반영 이력 (`UX·보안 설계 리뷰어`, conversationId: `19fc8cde`)

| 리뷰 지적 요약 | 나의 판단 | 반영 위치 및 조치 |
| :--- | :---: | :--- |
| `votes` `UPDATE` 시 `place_id`/`trip_id` 변조, `places` `UPDATE` 불변 컬럼(`W-05` 우회) 및 `creator_nickname` 사칭 가능 | **수용** | `enforce_vote_write_rules` 트리거(불변 컬럼 + `FOR SHARE`), `enforce_place_insert_rules` 닉네임 강제 덮어쓰기, `enforce_place_update_rules` 내용 불변 강제 추가 |
| `ai_recommendations` 직접 `INSERT` RLS 우회 및 쿨다운 레이스 컨디션 | **수용** | 클라이언트 직접 `INSERT` RLS 제거 후 `save_ai_recommendation` `SECURITY DEFINER` RPC(advisory lock 10초 쿨다운 + 후보≥1 검증) 도입 |
| `public` 헬퍼 함수 RPC 노출, `GRANT` 누락, `random()` 초대코드, `join_trip_by_code` 동시성 | **수용** | 헬퍼 함수 `private` 스키마 격리, `REVOKE/GRANT EXECUTE TO authenticated`, `gen_random_bytes()`, `FOR SHARE` + `ON CONFLICT DO NOTHING` 적용 |
| `confirmed_order` 0번 충돌, 위/아래 이동 시 부분 실패, `0행 무음 실패` | **수용** | `transition_place_status`·`move_confirmed_place`·`update_trip_settings` 원자적 RPC 도입 및 `.select()` 0행 검증 설계 |
| `is_public_shared=false` 전환 시 열람자 미차단, 재연결 갭, `trips` 필터 키(`id=eq.`), 로그아웃 상태 정리 | **수용** | Broadcast(`visibility_revoked`) + `SUBSCRIBED`/포커스 복귀 재조회 + `setAuth` + `ai_recommendations`/`trip_members` `REPLICA IDENTITY DEFAULT` |
| `voting → proposed` 복원 시 이미 투표된 장소 작성자 삭제 가능 | **수용** | `places_delete_policy`에 `NOT EXISTS (SELECT 1 FROM votes ...)` 조건 추가 |
| 닉네임 `btrim` 우회 대용량 공백, 제어문자/제로폭 공백, `profiles` 비정규화 불일치 | **수용** | 저장 시 제어문자 제거 + `btrim` 적용, `profiles` `UPDATE` RLS 제거, 입력 길이 초과 시 절단 대신 명시적 거부 |
| `votes` 익명성용 별도 집계 테이블 분리 및 초대코드 브루트포스 시도 테이블 | **보류** | 가짜 계정·닉네임 기반 운영과 UI 비노출로 요구 충족, 32진 6자리(10억 조합)+로그인 제한으로 과설계 방지(향후 고도화 과제) |
