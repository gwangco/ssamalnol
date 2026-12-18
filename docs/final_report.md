# 바이브 코딩 기말 과제 최종 보고서

- **과제명**: AI 에이전트 기반 웹 서비스 개발 (5공정 적용 및 AI 감독 보고서)
- **서비스명**: 싸우지말고놀러가자 (약칭: **싸말놀**)
- **한 줄 소개**: 친구·지인과의 여행 계획에서 메신저에 의견과 링크가 흩어져 갈등이 생기는 불편을, 역할 권한이 분리된 실시간 장소 제안·투표 보드와 날씨·AI 동선 추천으로 해결하는 협업 웹 서비스
- **제출자**: 학번 `2405028` · 이름 `김광재`
- **사용 도구 · 모델**: 안티그래비티 (`Gemini 4 Neon` 메인·리뷰어 에이전트 / `Gemini 4 Flash` 브라우저 검증 에이전트)
- **배포 URL**: **https://ssamalnol.vercel.app** *(성적 공개일까지 접속 유지)*
- **GitHub 저장소**: **https://github.com/gwangco/ssamalnol**
- **프로젝트 산출물 위치**:
  - 요구 분석: [`docs/01_requirements.md`](./01_requirements.md)
  - 시스템 설계 & DB 스키마: [`docs/02_design.md`](./02_design.md), [`supabase/schema.sql`](../supabase/schema.sql)
  - 테스트 계획 · 결과 · 결함 분석: [`docs/03_test_plan_and_results.md`](./03_test_plan_and_results.md)
  - 배포 · 회고: [`docs/04_deployment_and_retrospective.md`](./04_deployment_and_retrospective.md)
  - 프롬프트 원문 및 AI 감독 기록: [`prompts/prompt_log.md`](../prompts/prompt_log.md)

---

## 1. 주제 선정 및 과제 요건 충족 요약

- **주제 요건 충족 (과제 안내서 2장)**:
  1. **실제 동작**: `https://ssamalnol.vercel.app` 및 `README.md` 로컬 실행으로 즉시 검증 가능.
  2. **분명한 사용자·문제**: 방장(`host`), 일행(`member`), 열람자(`viewer`)의 역할과 메신저 여행 계획 갈등 문제를 한 문장으로 정의.
  3. **기능 요구 5개 이상**: 인증·방 생성/참여·장소 제안/삭제·투표/상태전이·실시간 동기화·날씨·AI 동선·읽기 전용 공유·일정 순서/텍스트 복사까지 **FR-01 ~ FR-10(10개)** 구현.
  4. **설계할 상태**: 방 잠금 상태(`planning ↔ locked`)와 장소 후보 4단계 상태 머신(`proposed → voting → confirmed / rejected`) 및 저장 데이터 보유.
- **제약 준수**: 실제 개인정보(학번·전화번호·실명 등)를 수집하지 않고 닉네임과 가짜 테스트 이메일(`@test.local`)만 사용하며, 무료 티어 API만 활용하고 모든 키를 저장소에서 분리했습니다.

---

## 2. 공정별 수행 내용 및 핵심 질문 답변 (과제 안내서 3.1 기준)

### 2.1 요구 분석 ([`docs/01_requirements.md`](./01_requirements.md))
- **누구의 어떤 문제를 푸는가?**
  - 여행을 함께 가는 친구·지인들이 단체 채팅방에 식당·관광지 링크를 올리다 의견이 묻히고 찬반 집계가 안 되어 싸우거나 방장 1명이 독박을 쓰는 문제를, **제안 → 중복 방지 투표 → 방장 확정·잠금** 구조로 해결합니다.
- **무엇을 하지 않기로 했고, 왜인가?**
  - `W-01` 실시간 자유 채팅(의견 매몰 방지), `W-02` 실제 결제·정산(유료 결제/개인정보 금지 제약), `W-03` 유료 지도 SDK/내비게이션(무료 범위 유지 및 핵심 투표 집중), `W-04` 소셜 OAuth(평가자 가짜 계정 테스트 재현성 확보)를 초기 제외했고, 분리 대화 리뷰 #1(`7705689f`)을 거쳐 `W-05` 장소 사후 인라인 편집(투표 왜곡 방지), `W-06` 동명이인 도시 선택 모달, `W-07` 방 제목/날짜 수정 및 강퇴를 추가 보류해 기말 마감 일정 내 핵심 협업 기능의 완성도를 지켰습니다.
- **요구가 충족되었는지 어떻게 확인할 수 있는가?**
  - 모든 FR마다 수치·조건 기반 수용 기준(AC)을 명시했고(`FR-02` 당일 포함 1~7일 공식 `(end-start)+1`, `FR-04` 멤버 수 `M` 기반 5종 합의도 배지 공식 등), 이를 `docs/03_test_plan_and_results.md`의 `TC-01`~`TC-15` 및 `E2E-01`~`E2E-07`과 1:1 추적했습니다.

### 2.2 설계 ([`docs/02_design.md`](./02_design.md), [`supabase/schema.sql`](../supabase/schema.sql))
- **동작과 데이터를 무엇으로 정의했고, 왜 그 방법을 골랐는가?**
  - **동작 정의**: 여행 방 상태 표(`planning ↔ locked`), 장소 상태 전이표(`proposed → voting → confirmed / rejected` 등 허용 7종 및 `proposed → confirmed` 직접 점프 금지), 6열 역할별 권한 매트릭스로 정의했습니다. UI 숨김만으로 권한이 뚫리지 않도록 TypeScript 도메인 함수(`stateMachine.ts`)와 DB RLS + Trigger(`enforce_*`) + `SECURITY DEFINER` RPC(`transition_place_status`, `move_confirmed_place`, `save_ai_recommendation`, `update_trip_settings`) + 최소 권한 `GRANT`로 다중 방어했습니다.
  - **데이터 정의**: ERD 7개 테이블(`profiles`, `trips`, `trip_invites`, `trip_members`, `places`, `votes`, `ai_recommendations`)을 설계했습니다. 특히 Supabase Realtime 단일 컬럼 필터 지원을 위해 `votes.trip_id`를 비정규화했고, `UNIQUE(place_id, user_id)`로 1인 1표를 강제했습니다.
- **구현 전에 무엇을 발견해 바꿨는가?**
  - 분리 대화 리뷰 #2(`19fc8cde`)에서 **열람자 조회 시 `trips.invite_code`가 노출되어 외부인이 초대 코드를 훔쳐 참여할 수 있는 치명적 구멍**, `public` 스키마 RLS 헬퍼 함수의 PostgREST RPC 노출 위험, `votes` UPDATE 시 `place_id` 변조 가능성, `is_public_shared=false` 전환 시 열람자 Realtime 미차단 문제를 구현 전에 발견했습니다.
  - 이에 `trip_invites` 테이블을 분리해 비멤버/비로그인 접근을 완전 차단하고, 헬퍼 함수를 `private` 스키마로 격리했으며, `enforce_vote_write_rules` 불변 트리거, 원자적 확정/정렬 RPC, Broadcast(`visibility_revoked`) 즉시 차단 설계를 반영(`050a1c9`)해 구현으로 넘겼습니다.

### 2.3 구현 ([`src/`](../src/), [`prompts/prompt_log.md`](../prompts/prompt_log.md))
- **어떤 단위로 나눠 만들었는가?**
  - ① 기반·도메인 규칙(`af723bd`) → ② Supabase 인증·대시보드(`e01434e`) → ③ 외부 API(`9736d00`) → ④ 보안 패치·실시간 보드 UI(`58a6b81`, `6483a4b`) → ⑤ 코드·보안 리뷰 반영 및 빌드 수정(`4780e27`, `64b7c6b`) → ⑥ 실환경 DB 권한·RPC 및 감사 리뷰 보완(`36f3e46`, `e2faa4e`, `b47c0b3`) 순으로 기능 단위 커밋을 쌓았습니다.
- **AI의 제안 중 무엇을 받아들이지 않았고, 왜인가?**
  - ① **요구분석 리뷰어**의 동명이인 도시 선택 모달 및 방 정보 수정/강퇴 제안은 핵심 협업 흐름에 비해 상태 복잡도를 과도하게 키워 `W-06`/`W-07`로 거절·보류했습니다.
  - ② **설계 리뷰어**의 별도 투표 집계 테이블(`place_vote_stats`) 분리 및 초대코드 시도 횟수 로그 테이블 신설 제안은 가짜 계정 운영·10억 조합(32진 6자리) 조건상 과설계로 판단해 보류했습니다.
  - ③ **코드 리뷰어**의 `save_ai_recommendation`을 `service_role` 키 전용으로 옮기자는 제안은 평가자/로컬 실행자가 비밀키를 하나 더 발급·설정해야 해 재현성이 떨어지므로 보류하고, 대신 SQL 단 JSONB 구조·크기 검증 및 advisory lock 쿨다운으로 방어했습니다.
  - 반대로 리뷰어가 지적한 **표가 있는 장소 삭제 시 `ON DELETE CASCADE` × `enforce_vote_write_rules` 충돌 롤백 결함(`DEF-03`)**, 제어문자 Open Redirect 우회(`DEF-04`), Next.js 15 세션 갱신 `middleware.ts` 누락, 날씨 장애 문구 및 일시 오류 분기(`DEF-10`) 등은 즉시 수용해 수정했습니다.

### 2.4 테스트 ([`docs/03_test_plan_and_results.md`](./03_test_plan_and_results.md), [`tests/`](../tests/))
- **무엇을 기준으로 테스트를 설계했는가?**
  - 요구사항(`FR-01`~`FR-10`, `NFR-01`~`NFR-05`)과 설계서의 상태 전이·권한 경계·외부 API 실패 경로(타임아웃 5초/12초, HTTP 429/5xx, 404 모델 폴백, Hallucination, 예보 범위 16일 초과, 비권한/잠금 상태 쓰기)를 기준으로 7개 파일 34개 자동화 테스트(`tests/*.test.ts`), 재현 가능한 다중 세션 검증 스크립트(`scripts/e2e-verify.mjs`), 배포 URL 브라우저 E2E 7개 시나리오(`E2E-01`~`E2E-07`)를 설계했습니다.
- **어떤 결함을 찾았고, 어떻게 재발을 막았는가?**
  - 단위·빌드·실 스모크·배포 E2E·감사 리뷰를 거치며 총 10건의 실제 결함(`DEF-01`~`DEF-10`)을 찾아 원인 공정별로 분석했습니다.
  - 특히 배포 URL 실환경 E2E 중 **최신 Supabase 프로젝트의 테이블 `GRANT` 미부여로 인한 `42501 permission denied`(`DEF-07`)**, **`join_trip_by_code` OUT 파라미터 변수명 충돌(`DEF-08`)**, **Gemini 구 모델 `404` 종료 및 Thinking 모드 지연(`DEF-06`)**, **UTC/KST Hydration 경고(`DEF-09`)**를 실측으로 잡아내어 모두 코드/SQL에 반영하고 재배포(`b47c0b3`) 후 콘솔 오류 0건까지 재검증했습니다.

### 2.5 배포 · 회고 ([`docs/04_deployment_and_retrospective.md`](./04_deployment_and_retrospective.md))
- **실제 환경에서 무엇이 달랐는가?**
  - 로컬에서 문제없던 Google Font 빌드(`next/font/google`), Gemini 구 모델(`2.5-flash`/`2.0-flash`), Supabase RLS(테이블 `GRANT` 별도 필요), Vercel UTC 서버 타임존이 실제 환경에서 다르게 동작했습니다. 각각의 대응 과정과 `b47c0b3` 재배포 검증 결과를 `04_deployment_and_retrospective.md`에 정리했습니다.
- **다시 한다면 어느 공정을 바꾸겠는가?**
  - 2공정 설계에 테이블 `GRANT`와 PL/pgSQL 변수 충돌 체크리스트를 포함하고, 3공정 초기에 외부 AI 모델 실 호출 스모크를 선행하며, 4공정 초기부터 UTC/KST 타임존 고정 규칙을 검증하겠습니다.

---

## 3. 가산점 기능 5종 충족 및 증적 요약 (과제 안내서 6.2 기준)

| 가산점 항목 (+5점씩) | 본 서비스에서의 필요성 | 실제 동작 및 검증 증적 | 근거 문서 · 파일 |
| :--- | :--- | :--- | :--- |
| **외부 API 연동** (Open-Meteo + Gemini) | 여행일 날씨를 보고 실내/실외 후보를 고르며, 찬반 대립 시 AI가 동선과 갈등 팁을 중재 | Open-Meteo(`제주시, 대한민국` 3일 예보) 실수신, Gemini는 로컬 스모크에서 `gemini-3.5-flash-lite` 실 응답(`source: "gemini"`) 확인 및 배포 E2E에서 상위 `HTTP 503` 일시 오류 시 규칙 폴백(`HTTP 200`) 정상 동작 확인, 키 미노출 | `02_design.md` §5, `03_test_plan_and_results.md` §3, `tests/weather.test.ts`, `tests/aiPlanner.test.ts` |
| **데이터 저장 (DB)** (Supabase PostgreSQL) | 일행이 시간차로 접속해도 제안·투표·확정 일정·AI 이력이 유지되어야 함 | 7개 테이블 구조 근거 및 제약 설계, 배포 URL `page.reload()` 후 방·멤버·확정 일정·AI 이력 100% 유지 확인 | `02_design.md` §2, `supabase/schema.sql`, `03_test_plan_and_results.md` E2E-05 |
| **로그인과 권한** (Supabase Auth + RLS/RPC) | 방장만 확정/잠금하고 멤버는 제안/투표하며 열람자는 읽기만 해야 분쟁을 막을 수 있음 | `host`/`member`/`viewer` 권한 매트릭스, 비로그인 `/api/ai-itinerary` `401`, 비멤버/anon `trip_invites` `42501`/`0행`, 잠금 방 쓰기 차단, 이메일 미노출(`0건`) 확인 | `02_design.md` §4, `tests/stateMachine.test.ts`, `scripts/e2e-verify.mjs`, `03_test_plan_and_results.md` E2E-03/04/07 |
| **실시간 동기화·다중 사용자** (Supabase Realtime) | 친구들이 동시에 후보를 올리고 투표·확정 결과를 즉시 확인해야 합의가 빠름 | 방장·일행 독립 2세션 Realtime WebSocket 동시 접속 중 장소·투표·확정·잠금·삭제 각 **12건** 이벤트 실시간 수신 확인 | `02_design.md` §2.5, `scripts/e2e-verify.mjs`, `03_test_plan_and_results.md` E2E-02 |
| **웹 배포** (Vercel) | 모바일·PC에서 공유 링크와 초대 코드를 바로 열어 다중 사용자 테스트 가능 | `https://ssamalnol.vercel.app` (`b47c0b3` Ready) 배포 후 홈·방 생성·초대참여·날씨·AI폴백·새로고침(콘솔 0오류)·로그아웃 열람자·모바일 `375×812`·404 전 시나리오 실환경 재확인 | `04_deployment_and_retrospective.md` §3, `03_test_plan_and_results.md` §5 |

---

## 4. AI 감독 전략 (대화 분리 및 프롬프트 추적)

단일 대화창에서 AI 답변을 무비판적으로 수용하지 않기 위해, **구현/작성용 메인 대화창**과 **5개 역할의 독립 서브에이전트 리뷰어(분리 대화창)**를 의도적으로 분리해 교차 검증했습니다. 모든 프롬프트 원문, 사용 모델, 서브에이전트 ID, 수용·보류 판단 근거, 관련 커밋 해시는 [`prompts/prompt_log.md`](../prompts/prompt_log.md) (`P01`~`P07`)에 시간 순서대로 기록되어 있습니다.
