# 4공정: 테스트 계획 및 결과서 (`docs/03_test_plan_and_results.md`)

- **서비스명**: 싸우지말고놀러가자 (약칭: **싸말놀**)
- **작성·최종 갱신일**: 2026-12-19
- **버전**: v1.2 (감사 리뷰 #5 보완 코드 `b47c0b3` 반영 및 재배포 실환경 검증 완료)
- **기반 문서**: `docs/01_requirements.md` (v1.2), `docs/02_design.md` (v1.2)
- **검증 배포 URL**: https://ssamalnol.vercel.app

---

## 1. 테스트 설계 기준 및 요구사항 추적 매트릭스

| 테스트 ID | 관련 요구/설계 | 검증 범위 및 경계·실패 조건 | 검증 수단 / 파일 | 최종 상태 |
| :--- | :--- | :--- | :--- | :---: |
| **TC-01** | FR-01, NFR-05 | 닉네임 1~20자·선택 미입력·제어/제로폭 문자 정제, 이메일 비노출 | `tests/validation.test.ts` + E2E-01/05 | **PASS** |
| **TC-02** | FR-01 AC4 | Open Redirect 차단(외부 URL, `//`, `/\`, `\t`, `\n`, 선행 ZWSP) | `tests/validation.test.ts` | **PASS** |
| **TC-03** | FR-02 AC1 | 여행 기간 당일(1일)~7일·윤년·연경계 허용, 8일·역전·비ISO·롤오버(`02-30`) 차단, 제목 40자·목적지 30자 상한 | `tests/validation.test.ts` | **PASS** |
| **TC-04** | FR-02 AC2~3 | 초대 코드 생성/대문자 정규화/혼동 문자(`O,0,I,1`) 거부, 멱등 재입장, 잠금 방 참여 차단 | `tests/validation.test.ts` + E2E-01/02 | **PASS** |
| **TC-05** | FR-03 AC1~4 | 장소 입력(이름 50자, 카테고리 5종, 메모 200자, 비용 0~1억, 일차 1~N), 작성자 무투표 `proposed` 삭제 허용 vs 투표 후/타인/`voting` 삭제 차단 | `tests/validation.test.ts`, `tests/stateMachine.test.ts`, E2E-04 | **PASS** |
| **TC-06** | FR-04 AC1~4 | 합의도 배지 5종 경계(`0명`, `1인방`, `반대 존재 시 만장일치 불가`, `동점`, `보류 권고`), 본인 투표 집계, 중복 방지 | `tests/votes.test.ts` + E2E-02 | **PASS** |
| **TC-07** | FR-05 AC1~4 | 허용 상태 전이 7종 전체, 금지 직접 전이(`proposed→confirmed` 등) 차단, 확정 일차 범위(`1..dayCount`), `locked` 시 방장 포함 쓰기 차단 | `tests/stateMachine.test.ts` + E2E-02 | **PASS** |
| **TC-08** | FR-06 AC1~3 | Realtime 2세션 동시 WebSocket 이벤트 수신(`places`/`votes`/`trips`), 연결 상태 배지, 삭제 이벤트 동기화 | `scripts/e2e-verify.mjs`, E2E-02/04 | **PASS** |
| **TC-09** | FR-07 AC1~3 | WMO 코드 11종 라벨, 별칭 실패 후 원본 도시 재시도, Forecast 500/타임아웃 폴백, 16일 초과 `out_of_range`, `GET /api/weather` 400/200 | `tests/weather.test.ts`, `tests/apiRoutes.test.ts`, 실 스모크 & E2E-05 | **PASS** |
| **TC-10** | FR-08 AC1~4 | `x-goog-api-key` 헤더 전송, 404 모델 순차 폴백, 429/500/12초 타임아웃 즉시 중단 폴백, Hallucination/중복 ID/중복 일차 차단, 날씨 장애 문구 분기, `POST /api/ai-itinerary` 계약 | `tests/aiPlanner.test.ts`, `tests/apiRoutes.test.ts`, 실 스모크 & E2E-05 | **PASS** |
| **TC-11** | FR-09 AC1~3 | 비정상 UUID 404, `trip_invites` 열람자 `invite_code` 미노출(42501/0행), 타인/비로그인 쓰기 차단 | `tests/validation.test.ts`, `scripts/e2e-verify.mjs`, E2E-03/06 | **PASS** |
| **TC-12** | FR-10 AC1~2 | `canReorderConfirmedPlace` 권한, 확정 0건/0원/빈 메모/역순 정렬 텍스트 포맷, 클립보드 복사 | `tests/stateMachine.test.ts`, `tests/itineraryExport.test.ts`, E2E-06 | **PASS** |
| **TC-13** | NFR-01~03 | `.env.local` Git 추적 차단, 클라이언트 키 미노출, 프로덕션 `next build` 타입·번들 검증 | `git check-ignore`, `npm run build` | **PASS** |
| **TC-14** | NFR-04 | 데스크톱 및 모바일 뷰포트(`375×812`) 반응형 레이아웃·버튼 넘침 없음·확정 일정 가시성 | 배포 URL 브라우저 E2E-07 | **PASS** |
| **TC-15** | NFR-05 | 로그인·비로그인 보드 화면 DOM 및 HTML 내 타인/테스트 이메일 주소 비노출(0건) | 배포 URL 브라우저 E2E-07 | **PASS** |

---

## 2. 자동화 테스트 및 빌드 실행 결과

### 2.1 Vitest 단위 · API Route 계약 테스트 (`npm test`)
- **최종 실행 일시**: 2026-12-19 (최종 코드 커밋 `b47c0b3` 시점 실행)
- **결과**: **7개 파일, 34개 테스트 전부 통과 (34/34 PASS, 1.29s)**

| 테스트 파일 | 통과 수 | 핵심 검증 내용 |
| :--- | :---: | :--- |
| `tests/stateMachine.test.ts` | 7 / 7 | 허용 7종 전이, 금지 전이 전수, 확정 일차 경계, 방장/멤버/열람자/`locked` 권한 매트릭스 |
| `tests/validation.test.ts` | 6 / 6 | 여행 기간(1~7일/윤년/롤오버), 장소 입력 5종 카테고리/비용/메모, 초대코드 정규화, Open Redirect 우회 차단, UUID |
| `tests/votes.test.ts` | 3 / 3 | 합의도 배지 5종 경계(`totalMembers=0/1`, 반대 포함), 열람자/본인 표 집계, 확정/후보 동점 타이브레이커 정렬 |
| `tests/weather.test.ts` | 5 / 5 | WMO 코드 매핑, 별칭→원본 2차 검색, Forecast 503/타임아웃, 16일 초과, `daily` 결손 방어 |
| `tests/aiPlanner.test.ts` | 6 / 6 | 키 헤더 격리, 모델 404 순차 재시도, 429/500/타임아웃 즉시 중단, Hallucination/중복 ID/중복 일차 차단, 날씨 장애/범위 외 폴백 팁 분기 |
| `tests/itineraryExport.test.ts` | 3 / 3 | 확정 0건·`confirmed_day=null` 제외, `confirmed_order` 역순 정렬, 0원/빈 메모 포맷 |
| `tests/apiRoutes.test.ts` | 4 / 4 | `GET /api/weather`(400/200), `POST /api/ai-itinerary`(503/400/401/403/429/200, RPC 호출) |

### 2.2 프로덕션 빌드 검증 (`npm run build`)
- **결과**: **Next.js 15.5.31 빌드 0 에러 PASS** (앱 페이지·API 라우트 및 `/_not-found` 포함 6개 라우트 + `Middleware` 96 kB 정상 컴파일)

---

## 3. 실 외부 API 스모크 검증 결과 (키 비노출 준수)

| 대상 API | 실행 환경 | 관측 결과 | 판정 |
| :--- | :--- | :--- | :---: |
| **Open-Meteo** (`제주`, 2일) | 샌드박스(오프라인) | `ok: false`, `reason: "upstream_error"`, `conditionLabel: "조회 실패"`로 크래시 없이 폴백 | **PASS** |
| **Open-Meteo** (`제주`, 2~3일) | 실 네트워크 / 배포 URL | `ok: true`, `resolvedLocation: "제주시, 대한민국"`, 일차별 예보 정상 수신 | **PASS** |
| **Gemini API** (`제주` 2일 코스) | 샌드박스(오프라인) | `source: "fallback"`, `itineraryDays: 2`, 갈등·날씨 팁 정상 생성 | **PASS** |
| **Gemini API** (`제주` 2일 코스) | 실 네트워크 (로컬 스모크) | `gemini-3.5-flash-lite` 호출로 **`source: "gemini"`, `itineraryDays: 2`, `stopCount: 2`, `fallback_reason: null`** 정상 응답 | **PASS** |
| **Gemini API** (`제주` 3일 코스) | 배포 URL 실 E2E (2026-12-19) | 테스트 시점에 상위 Gemini 서버가 일시 `HTTP 503`을 반환하자 서버 내 폴백이 즉시 작동해 HTTP 200과 `규칙 기반 폴백 추천` + 사유 배너를 정상 반환 | **PASS** |

---

## 4. 결함 발견 및 원인 공정 분석표 (재발 방지 대책 포함)

| 결함 ID | 발견 시점 | 결함 요약 | 원인 공정 | 조치 내용 및 관련 커밋 | 재발 방지책 |
| :--- | :---: | :--- | :---: | :--- | :--- |
| **DEF-01** | 1공정 리뷰 #1 | 열람자 조회 시 `trips.invite_code` 노출로 비멤버 무단 참여 가능성 | **요구 분석** | `trip_invites` 테이블 분리 설계 확정 (`docs/01_requirements.md` v1.1, 커밋 `a61d6de`) | 역할별 민감 필드 노출 범위 테이블을 요구 분석 체크리스트에 필수 포함 |
| **DEF-02** | 2공정 리뷰 #2 | `votes` UPDATE 시 `place_id`/`trip_id` 변조 가능 및 `ai_recommendations` 직접 `INSERT` 우회 | **설계** | `enforce_vote_write_rules` 트리거 및 `save_ai_recommendation` RPC 전환 (`supabase/schema.sql`, 커밋 `050a1c9`) | UPDATE RLS 작성 시 불변 컬럼을 `BEFORE UPDATE` 트리거로 강제하는 설계 규칙 적용 |
| **DEF-03** | 3공정 리뷰 #3 | **표가 있는 장소 삭제 시 `ON DELETE CASCADE` × `trg_enforce_vote_write` 충돌로 방장 삭제 롤백** | **구현/설계** | `enforce_vote_write_rules`의 `DELETE` 분기에서 부모 `places` 부재(`NULL`)를 연쇄 삭제로 허용하도록 보완 (커밋 `4780e27`) | FK `ON DELETE CASCADE`가 있는 자식 테이블 트리거 작성 시 부모 미존재 케이스 필수 검토 |
| **DEF-04** | 3공정 리뷰 #3 | `sanitizeInternalNextPath`의 `\t`/`\n` 우회 및 `AiPlannerPanel`의 비정상 JSONB 크래시 | **구현** | URL 파서 이중 검증 + `save_ai_recommendation` SQL JSONB 구조 검증 + UI 방어 필터 적용 (커밋 `4780e27`) | 외부/사용자 입력 파싱 시 제어문자 제거 후 표준 파서 검증 및 테스트 케이스 추가 |
| **DEF-05** | 4공정 빌드 | `next/font/google` 오프라인 빌드 실패 및 `@supabase/ssr` `cookiesToSet` 암시적 `any` 타입 오류 | **구현** | 시스템 폰트 스택 전환 및 `CookieOptions` 타입 명시 (커밋 `64b7c6b`) | 빌드 전 오프라인/샌드박스 컴파일 검증 및 외부 폰트 네트워크 의존성 배제 |
| **DEF-06** | 4공정 실 스모크 | Gemini 기존 `2.5-flash`/`2.0-flash` 신규 키 대상 `404` 종료 및 `gemini-flash-latest` 12초 초과 | **구현/설계** | 저지연 모델(`gemini-3.5-flash-lite` 우선 → `gemini-flash-latest` → `gemini-3-flash-preview`)로 갱신 (커밋 `a84a243`) | 외부 AI 모델명은 배포 전 실 API 스모크 테스트로 가용성·지연 시간 실측 필수 |
| **DEF-07** | 5공정 배포 E2E | **최신 Supabase 프로젝트에서 SQL 생성 테이블에 `anon`/`authenticated` `GRANT`가 자동 부여되지 않아 방 조회 시 `42501 permission denied for table trips` 발생** | **설계/구현** | `schema.sql` 5.1절 최소 권한 `GRANT` 추가 및 실 DB 적용, `anon`은 `trip_invites`/`profiles` SELECT 자체 차단 유지 (커밋 `36f3e46`) | DB 스키마 작성 시 RLS 정책뿐 아니라 역할별 테이블 `GRANT`까지 명시적으로 선언하고 실 Supabase REST 검증 수행 |
| **DEF-08** | 5공정 배포 E2E | `join_trip_by_code`의 `returns table(trip_id ...)` OUT 파라미터와 `on conflict (trip_id, user_id)` 간 이름 충돌(`ambiguous`) | **구현** | `#variable_conflict use_column` 추가 및 실 DB 재배포 (커밋 `e2faa4e`) | `RETURNS TABLE`을 쓰는 PL/pgSQL 함수에 `#variable_conflict use_column` 또는 제약조건명 명시 규칙 적용 |
| **DEF-09** | 5공정 배포 UI E2E | 새로고침 시 Vercel SSR(UTC)과 브라우저(KST) 타임존 차이로 `AiPlannerPanel` 생성 시각에 React Hydration 경고(`#418`) 1건 발생 | **구현** | `formatKstTimestamp`에 `timeZone: "Asia/Seoul"` 및 `suppressHydrationWarning` 적용, 재배포 후 `#418` 0건 검증 (커밋 `b47c0b3`) | 날짜·시각 렌더링 시 서버/클라이언트 공통 타임존 명시 원칙 적용 |
| **DEF-10** | 5공정 감사 리뷰 #5 | 날씨 API 장애(`조회 실패`) 시 `"예보 범위 외"` 안내 오표시 및 `refreshBoardSnapshot` 일시 네트워크 오류를 비공개 전환으로 오인 | **구현** | `buildWeatherAdvice` 장애 분기 추가 및 `TripBoardClient` 네트워크 오류/비공개 분기 분리 (커밋 `b47c0b3`) | 외부 상태·에러 분기 시 실패 사유와 도메인 상태를 명확히 분리 |

---

## 5. 실환경 E2E 검증 결과 (`https://ssamalnol.vercel.app`, 최종 커밋 `b47c0b3` 반영 후 재검증 완료)

배포 완료된 프로덕션 URL(`https://ssamalnol.vercel.app`)과 실 Supabase 인스턴스(`euufyhinlbwwhfugjxsz`)를 대상으로 저장소에 포함된 재현 스크립트 [`scripts/e2e-verify.mjs`](../scripts/e2e-verify.mjs) 및 실제 브라우저 UI 검증(`tripId: e44507b0-f227-4d9d-a7cc-fcfc220e5b72` / `6051df8a-b90d-4554-918b-b019c614375d`)을 실행한 결과입니다.

| E2E ID | 검증 항목 | 실행 환경 및 절차 | 실제 관측 결과 | 상태 |
| :--- | :--- | :--- | :--- | :---: |
| **E2E-01** | 다중 계정 회원가입·방 생성·초대 코드 참여 | `node scripts/e2e-verify.mjs` (`e2e_host_2405028@test.local` 생성 → `e2e_member_2405028@test.local` 6자리 코드 참여) + 배포 홈 확인 | 2명 멤버(`방장광재` host / `일행민수` member) 정상 등록, 배포 홈 `내가 참여한 여행 방`에 표시 | **PASS** |
| **E2E-02** | 2세션 실시간 WebSocket 동기화 (가산점) | `scripts/e2e-verify.mjs` 내 방장·일행 독립 Realtime 채널 동시 구독 후 장소 제안·투표·확정·잠금/해제 수행 | 양쪽 세션이 각 **12건의 Realtime 이벤트** 수신 확인, `locked` 중 일행 장소 추가 시도 DB 차단 확인 | **PASS** |
| **E2E-03** | 비로그인·타계정 권한 차단 & `invite_code` 미노출 | `anon` 및 비멤버 계정(`e2e_stranger_2405028@test.local`) 조회, 배포 `/api/ai-itinerary` 비인증 POST, 배포 UI 로그아웃 후 열람 화면 점검 | `anon` `trip_invites` `42501` 차단, 비멤버 `0행`, `/api/ai-itinerary` **HTTP 401**, 로그아웃 후 DOM/HTML 내 `초대코드`·실제 코드(`5WNLT3` 등) **0건**, 투표/추가/방장 UI 비활성·미노출 | **PASS** |
| **E2E-04** | 삭제 권한 경계 & `ON DELETE CASCADE` | 일행 본인 무투표 `"임시카페"` 삭제 vs 타인 장소 삭제 시도 vs 방장의 표(`-1`) 달린 `"성산일출봉"` 삭제 | 본인 무투표 삭제(`1행`), 타인 삭제(`0행`), **방장의 표 달린 장소 삭제 성공(`1행`, 오류 없음) 및 일행 Realtime `DELETE` 이벤트 수신** | **PASS** |
| **E2E-05** | 외부 API 실동작 & 새로고침 영속성 (가산점) | 배포 URL(`b47c0b3`)에서 날씨 카드 확인, `AI 동선 추천 받기` 실행 후 `page.reload()` 수행 | 날씨 `제주시, 대한민국` 3일 예보 정상 출력, Gemini 503 일시 오류 시 `규칙 기반 폴백 추천` HTTP 200 정상 저장, 새로고침 후 방·멤버 2명·확정 일정·AI 이력 유지 및 **React `#418` 콘솔 경고 0건** | **PASS** |
| **E2E-06** | 확정 일정 복사 & 잘못된 UUID 404 | `일정 텍스트 복사` 클릭 및 `/trips/not-a-uuid` 접근 | 버튼 `"일정 복사됨!"` 전환 확인, 비정상 UUID 접근 시 **HTTP 404** 정상 처리 | **PASS** |
| **E2E-07** | 모바일 반응형(`NFR-04`) & 이메일 비노출(`NFR-05`) | 뷰포트 `375×812` 전환 검사 및 로그인·비로그인 보드 전체 HTML/DOM 텍스트 검색 | 가로 넘침 버튼 **0개**(`overflowingButtons: []`), 보드 전체 DOM·HTML 내 `@test.local` 이메일 문자열 **0건** (닉네임만 노출) | **PASS** |
