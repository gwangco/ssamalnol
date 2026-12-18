# 프롬프트 및 AI 감독 기록 (`prompts/prompt_log.md`)

과제 안내서 4장 및 부록 A 양식에 따라 각 공정에서 사용한 프롬프트 원문, 결과 요약, 나의 판단(승인/수정 요청/거절 및 근거), 관련 산출물을 시간 순서대로 기록합니다.

---

## P01 · 2026-12-18 · 요구 분석 (주제·스택·협업 전략 확정)
- 도구 · 모델 · 대화 창: 안티그래비티 · 메인 대화창 (사용자 ↔ 코딩 에이전트)
- 프롬프트 원문:
  ```text
  [1차] @[바이브코딩_기말과제.docx] 내용을 잘 읽고 적당한 아이디어를 먼저 추천해 주세요.
  [2차] 실시간 여행 일정·투표 보드로 진행해 주세요 그리고 제가 준비해야 할 것을 일단 먼저 설명해 주세요
  [3차] 깃허브 : https://github.com/gwangco (공개 레포지토리를 생성해서 적절한 한국어 커밋 메시지와 푸시까지 진행)
  Supabase, Vercel은 깃허브와 이미 연동해서 로그인하면 됩니다.
  제가 직접 .env 파일을 만들어서 Gemini API를 넣었습니다.
  서비스 이름 : 싸우지말고놀러가자(싸말놀)
  직접 검토의 경우는 저를 대신하는 검토 AI과 협업해서 진행해 주시고, 대화 창 분리 전략 또 한 동일하게 진행해 주세요
  ```
- 결과 요약: 과제 안내서(5공정, 가산점 5종, 개인정보·유료API 금지, 대화 분리 전략)를 분석한 뒤 실시간 여행 일정·투표 보드("싸우지말고놀러가자 / 싸말놀")를 선정하고, Next.js + Supabase + Open-Meteo + Gemini + Vercel 구조 및 검토 AI 분리 대화 전략을 확정함.
- 나의 판단: 승인. 단, 실제 개인정보 수집 금지 및 무료 티어 범위 준수를 최우선 제약으로 두고, 매 공정 산출물 작성 후 별도 역할의 리뷰어 서브에이전트(분리 대화창)로 교차 검증한 뒤 수용/보류를 판단하기로 결정함.
- 관련 산출물: `docs/01_requirements.md`, `.gitignore`, `.env.example`, 커밋 `650d472`

---

## P02 · 2026-12-18 · 요구 분석 (분리 대화 리뷰 #1)
- 도구 · 모델 · 대화 창: 안티그래비티 · 서브에이전트 분리 대화 (`요구분석 리뷰어`, conversationId: `7705689f-1fc1-428d-ae28-5a894ff081cb`)
- 프롬프트 원문:
  ```text
  [역할] 너는 이 요구사항 문서를 처음 보는 프로덕트 매니저 겸 QA 리뷰어야.
  [입력] c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\docs\01_requirements.md
  [작업] 모호한 수용 기준, 빠진 경계 조건, FR과 Won't 간 충돌, 권한 구멍을 표로 지적해 줘. 특히 비로그인 열람자(FR-09)와 방 초대 코드 참여(FR-02), 장소 상태 전이(FR-05), 투표/AI 추천 경계 조건에서 놓친 부분이 없는지 꼼꼼히 점검해 줘.
  [제약] 파일을 수정하지 말고 검토 목록만 작성해. 한국어로 간결하고 명확하게 답변해.
  ```
- 결과 요약: 모호한 AC 7건(합의도 배지 공식 부재, 일수 계산식, `proposed` vs `voting` 역할 모호성 등), 누락 경계 조건 12건(잠금 방 초대, 기존 참여자 코드 재입력, 상태 역전이 시 데이터 초기화 등), 문서 충돌 7건(방장 삭제 vs 잠금 차단, 유령 기능 "수정", FR-10 시간 필드 불일치 등), 권한·보안 구멍 6건(열람자 응답을 통한 `invite_code` 유출, 공유 철회 불가, AI API 잠금 검사 누락, Open Redirect 등)을 지적함.
- 나의 판단: 수정 요청(부분 수용 + 일부 보류). 보안·권한 구멍(`invite_code` 분리, `is_public_shared` 토글, DB Trigger/RLS 강제, Open Redirect 차단), 합의도 배지 공식, `locked` 상태 전이 통일, `FR-10` 포맷 일치, 멤버 목록 UI 등 핵심 지적은 전부 수용해 `docs/01_requirements.md` v1.1에 반영함. 반면 동명이인 도시 선택 모달(`W-06`), 방 수정/멤버 강퇴(`W-07`), 장소 인라인 수정(`W-05`)은 2일 스코프 집중과 투표 무결성 유지를 위해 의도적으로 `Won't`로 보류함.
- 관련 산출물: `docs/01_requirements.md` (v1.1), `FR-01`~`FR-10`, `W-05`~`W-07`

---

## P03 · 2026-12-18 · 설계 (분리 대화 리뷰 #2)
- 도구 · 모델 · 대화 창: 안티그래비티 · 서브에이전트 분리 대화 (`UX·보안 설계 리뷰어`, conversationId: `19fc8cde-bd2a-466c-91b8-e89179a5d314`)
- 프롬프트 원문:
  ```text
  [역할] 너는 Supabase PostgreSQL RLS·보안 및 UX 설계 리뷰어야.
  [입력]
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\docs\01_requirements.md
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\docs\02_design.md
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\supabase\schema.sql
  [작업]
  1) 상태 전이 누락(새로고침, 잠금 중 동시 투표/삭제, 확정 순서 충돌, 빈 후보 AI 추천, 닉네임 특수문자/길이 초과 등)
  2) SQL 스키마·Trigger·RPC·RLS의 보안 우회, 무한 재귀, 권한 상승, RPC `GRANT`/컬럼 변조 가능성(`votes` UPDATE 시 `place_id`/`trip_id`/`user_id` 변조, `is_public_shared=false`로 바꿀 때 기존 비로그인 Realtime 구독 처리 등)
  3) Realtime 누락 이벤트나 `REPLICA IDENTITY FULL`/필터 이슈
  를 표로 지적해 줘.
  [제약] 파일을 수정하지 말고 검토 목록만 작성해. 한국어로 간결하고 정확하게 답변해.
  ```
- 결과 요약: `votes` UPDATE 시 `place_id/trip_id` 변조, `places` UPDATE 시 `W-05` 우회·`creator_nickname` 사칭, `ai_recommendations` 직접 REST 삽입 쿨다운 우회, `public` 헬퍼 RPC 노출 및 `GRANT` 누락, `confirmed_order` 0번 충돌 및 무음 0행 실패, `is_public_shared=false` 전환 시 열람자 Realtime 미차단, 재연결 갭 및 `trips` 필터 컬럼명(`id` vs `trip_id`) 함정을 지적함.
- 나의 판단: 수정 요청(핵심 보안·동시성·Realtime 이슈 전면 수용, 일부 과설계 항목 보류). `private` 스키마 격리, `votes`/`places` 불변·`FOR SHARE` 트리거, `transition_place_status`·`move_confirmed_place`·`update_trip_settings`·`save_ai_recommendation` 원자적 RPC 도입, Broadcast 비공개 전환·재연결 스냅샷 재조회 설계를 `docs/02_design.md` v1.1과 `supabase/schema.sql` v1.1에 반영함. 반면 별도 투표 집계 테이블 분리 및 초대코드 시도 테이블은 가짜 계정 운영·32진 6자리(10억 조합) 조건상 과설계로 보류함.
- 관련 산출물: `docs/02_design.md` (v1.1), `supabase/schema.sql` (v1.1), 리뷰 대상 커밋 `9acc91a`

---

## P04 · 2026-12-18 · 구현 (분리 대화 코드·보안 리뷰 #3)
- 도구 · 모델 · 대화 창: 안티그래비티 · 서브에이전트 분리 대화 (`구현 코드·보안 리뷰어`, conversationId: `65665711-26a4-4a33-9d2e-c6f90afa3626`)
- 프롬프트 원문:
  ```text
  [역할] 너는 TypeScript/Next.js 15/Supabase 보안 및 코드 품질 리뷰어야.
  [입력]
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\docs\01_requirements.md
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\docs\02_design.md
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\supabase\schema.sql
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\src\lib\domain\{stateMachine,validation,votes,itineraryExport}.ts
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\src\lib\services\{weather,aiPlanner}.ts
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\src\app\api\{weather,ai-itinerary}\route.ts
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\src\app\trips\[id]\page.tsx
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\src\components\trip\*.tsx
  [작업]
  1) FR/설계 대비 누락된 동작이나 도메인-DB-UI 불일치
  2) 시크릿 노출 위험, 인증·권한 우회, Open Redirect, XSS/프롬프트 인젝션 등 보안 허점
  3) Realtime 구독 누수/중복 이벤트/상태 동기화 버그, TypeScript/React 19 버그, 에러 처리 누락
  을 심각도와 파일·라인과 함께 표로 지적해 줘.
  [제약] 파일을 수정하지 말고 검토 목록만 작성해. 한국어로 간결하고 정확하게 답변해.
  ```
- 결과 요약: ① `places` 삭제(`ON DELETE CASCADE`) 시 `trg_enforce_vote_write`가 부모 부재로 예외를 일으켜 방장 삭제까지 롤백되는 치명적 버그, ② `save_ai_recommendation` JSONB 배열 `[null]` 삽입에 따른 `AiPlannerPanel` UI 크래시, ③ 제어문자(`\t`/`\n`) 기반 Open Redirect 우회 및 `params.next` 배열 크래시, ④ `/api/ai-itinerary` DB 오류 무시·병렬 요청 쿨다운 경합·`maxDuration` 누락, ⑤ `TripBoardClient`의 `setAuth("")` 및 `INITIAL_SESSION`/`TOKEN_REFRESHED` 무한 재구독 루프, ⑥ Next.js 15 세션 갱신용 `middleware.ts` 누락, ⑦ DB 락 순서 역전(Deadlock 위험) 등 16건을 지적함.
- 나의 판단: 수정 요청(대부분 즉시 수용, 1건 트레이드오프 유지).
  - [수용·수정] `enforce_vote_write_rules` DELETE 분기에서 `ON DELETE CASCADE` 연쇄 삭제를 허용하도록 보완, `save_ai_recommendation`에 JSONB 배열/요소/크기 검증 추가 및 `AiPlannerPanel` 방어 파싱 적용, `sanitizeInternalNextPath` URL 파서 이중 검증, `src/middleware.ts` 신설, `/api/ai-itinerary` `inFlightTrips` 락·에러 핸들링·`maxDuration=25` 추가, `TripBoardClient` Realtime `INITIAL_SESSION`/`TOKEN_REFRESHED`/언마운트 정리, RPC 부모→자식 락 순서 통일, `handle_new_user` 절단 후 `btrim` 보완, `WeatherStrip` `AbortController`, `ConfirmedItinerary` `onUnconfirm` 잠금 등을 모두 반영함.
  - [보류(근거)] `save_ai_recommendation`을 `service_role` 키 전용으로 옮기는 제안은 평가자/사용자가 `.env.local`에 `service_role` 비밀키까지 추가 설정해야 해 재현 복잡도가 올라가므로 보류하고, 대신 SQL 단 JSONB 구조 검증·크기 제한·어드바이저리 락 쿨다운으로 데이터 무결성/DoS를 방어함.
- 관련 산출물: `supabase/schema.sql`, `src/middleware.ts`, `src/lib/domain/validation.ts`, `src/lib/services/{weather,aiPlanner}.ts`, `src/app/api/ai-itinerary/route.ts`, `src/app/auth/page.tsx`, `src/app/page.tsx`, `src/app/trips/[id]/page.tsx`, `src/components/trip/*.tsx`, 리뷰 대상 커밋 `6483a4b`

---

## P05 · 2026-12-18 · 테스트 (실 외부 API 스모크 · 분리 대화 QA 리뷰 #4 · 결과서 작성)
- 도구 · 모델 · 대화 창: 안티그래비티 · 서브에이전트 분리 대화 (`QA 테스트 리뷰어`, conversationId: `f62f7a49-9643-4a0e-9799-7445a066a995`)
- 프롬프트 원문:
  ```text
  [역할] 너는 엄격한 QA 테스트 엔지니어야.
  [입력]
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\docs\01_requirements.md
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\docs\02_design.md
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\src\lib\domain\{stateMachine,validation,votes,itineraryExport}.ts
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\src\lib\services\{weather,aiPlanner}.ts
  - c:\Users\HomePc\Desktop\바이브코딩기말\ssamalnol\tests\*.test.ts
  [작업]
  요구사항(FR-01~FR-10, NFR-01~NFR-05)과 설계 명세(`02_design.md`) 대비 `tests/`에 빠져 있는 핵심 경계 조건, 실패 경로, 상태 전이, Open-Meteo/Gemini 예외 처리 테스트 케이스와 요구→테스트 추적 누락을 표로 지적해 줘.
  [제약] 파일을 수정하지 말고 검토 목록만 작성해. 한국어로 간결하고 정확하게 답변해.
  ```
- 결과 요약: ① `02_design.md §5.2`의 구 모델명(`2.5-flash`/`2.0-flash`)과 실 스모크 후 갱신된 `aiPlanner.ts`(`3.5-flash-lite` 우선) 간 불일치 지적, ② 404 모델 순차 폴백·중복 `place_id`/중복 `day`·Forecast 503·WMO 코드 전체 분기·허용 7종 상태전이·확정 순서 정렬·Open Redirect 우회 등 경계 테스트 누락 지적, ③ API Route(`/api/weather`, `/api/ai-itinerary`) 및 DB/Realtime E2E 계층 테스트 부재 지적.
- 나의 판단: 수정 요청(단위·API Route 계약 테스트 전면 보강 + 문서 동기화, 실 DB/브라우저 E2E는 환경 분리 기록).
  - [수용·보강] `docs/02_design.md §5.2` 모델 목록을 현행 코드와 동기화하고, 기존 6개 테스트 파일을 경계·실패 경로까지 확장했으며 `tests/apiRoutes.test.ts`를 신설해 총 7개 파일 34개 테스트 전부 PASS 및 `next build` 재통과를 확인함.
  - [분리 기록] 실제 Supabase RLS/Realtime 2화면 동시 동기화 및 UI 반응형 E2E는 사용자 Supabase·Vercel 연결 후 즉시 수행할 `E2E-01`~`E2E-06` 실행 대기 체크리스트로 `docs/03_test_plan_and_results.md`에 분리 기록함.
- 관련 산출물: `docs/02_design.md`, `src/lib/services/aiPlanner.ts`, `tests/*.test.ts` (7개 파일 34건 PASS), `docs/03_test_plan_and_results.md`




