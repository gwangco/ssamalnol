# 5공정: 배포 및 회고 (`docs/04_deployment_and_retrospective.md`)

- **서비스명**: 싸우지말고놀러가자 (약칭: **싸말놀**)
- **작성일**: 2026-12-19
- **배포 URL**: https://ssamalnol.vercel.app
- **GitHub 저장소**: https://github.com/gwangco/ssamalnol

---

## 1. 배포 구성 요약

| 계층 | 플랫폼 / 리전 | 구성 내용 | 보안·격리 확인 |
| :--- | :--- | :--- | :--- |
| **소스 관리** | GitHub (`gwangco/ssamalnol`, Public) | 공정별 한국어 커밋 이력 관리 및 Vercel 자동 배포 연동 | `.gitignore`로 `.env*`, `node_modules`, `.next` 추적 차단 |
| **DB · 인증 · 실시간** | Supabase (`ap-northeast-1`, Free) | `supabase/schema.sql` 적용 (7개 테이블, `private` 스키마 RLS 헬퍼, 무결성 트리거, 원자적 RPC, 최소 권한 `GRANT`, Realtime 5개 테이블, `Confirm email` OFF) | `trip_invites` 및 `profiles`는 비로그인 `anon` 테이블 SELECT 차단, `GEMINI_API_KEY` 미저장 |
| **웹 호스팅 · API** | Vercel (Hobby, Next.js 15.5.31) | 환경변수 3종(`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `GEMINI_API_KEY`) 분리 등록 및 커밋 `b47c0b3` 프로덕션 재배포(`Ready`) 완료 | `GEMINI_API_KEY`는 서버 Route Handler(`/api/ai-itinerary`)에만 존재, 클라이언트 번들 미노출 |

---

## 2. 실제 환경에서 무엇이 달랐는가? (로컬/이론 vs 실환경 차이점)

로컬 코드 작성과 단위 테스트(`34/34 PASS`)를 통과한 뒤에도, 실제 빌드·외부 API·클라우드 배포 환경에서는 예상과 다른 5가지 차이가 발생했습니다.

1. **최신 Supabase PostgreSQL의 테이블 `GRANT` 기본값 차이 (`DEF-07`)**
   - *예상*: RLS 정책(`CREATE POLICY`)만 정의하면 `anon`/`authenticated` 역할이 정책 범위 내에서 SELECT/INSERT를 수행할 수 있을 것이라 가정했습니다.
   - *실환경 차이*: 실제 Supabase 프로젝트에서는 SQL Editor로 만든 `public` 테이블에 `anon`/`authenticated`의 테이블 수준 `GRANT`가 자동 부여되지 않아, 방 생성 RPC(`SECURITY DEFINER`)는 성공하는데 정작 방 조회가 **`42501 permission denied for table trips`**로 실패했습니다.
   - *해결*: `supabase/schema.sql` 5.1절에 최소 권한 `GRANT`를 명시적으로 추가해(비로그인 `anon`에는 `trip_invites`·`profiles` 권한 자체를 주지 않고, `trips`/`places` 수정과 `ai_recommendations` 쓰기는 RPC 전용으로 제한) 실 DB에 반영하고 해결했습니다(`36f3e46`).
2. **PL/pgSQL `RETURNS TABLE`과 `ON CONFLICT` 컬럼명 충돌 (`DEF-08`)**
   - *예상*: `join_trip_by_code`의 `on conflict (trip_id, user_id)`가 당연히 `trip_members.trip_id` 컬럼을 가리킬 것이라 보았습니다.
   - *실환경 차이*: 실 DB 호출 시 `RETURNS TABLE (trip_id uuid, ...)`의 OUT 파라미터와 충돌해 `column reference "trip_id" is ambiguous` 런타임 오류가 발생했습니다.
   - *해결*: `#variable_conflict use_column`을 추가해 해결하고 다중 계정 코드 참여를 실검증했습니다(`e2faa4e`).
3. **Gemini API 상용 모델 변경 및 Thinking 모드 응답 지연 (`DEF-06`)**
   - *예상*: `gemini-2.5-flash`와 `gemini-2.0-flash`를 순차 호출하면 안정적으로 응답할 것이라 설계했습니다.
   - *실환경 차이*: 신규 API 키 대상 실 스모크 검증에서 `2.5-flash`/`2.0-flash`는 `404` 종료되었고, `gemini-flash-latest`는 기본 Thinking 모드로 인해 12초 타임아웃을 초과했습니다. 또한 실 브라우저 E2E 시점에는 Gemini 서버가 일시 `HTTP 503`을 반환했습니다.
   - *해결*: 저지연 모델 `gemini-3.5-flash-lite`를 1순위로 올려 로컬 스모크에서 실 `source: "gemini"` 응답을 확인했고, 배포 환경의 일시 `503` 상황에서도 서버 내 규칙 기반 폴백이 즉시 작동해 서비스가 중단되지 않음을 검증했습니다.
4. **오프라인 빌드 환경의 Google Font 의존성 & Vercel UTC 타임존 차이 (`DEF-05`, `DEF-09`)**
   - *실환경 차이*: `next/font/google`은 빌드 시 `fonts.googleapis.com` 네트워크를 요구해 오프라인/샌드박스 빌드가 실패했고, Vercel 서버(UTC)와 한국 브라우저(KST) 간 `toLocaleString("ko-KR")` 렌더링 차이로 새로고침 시 React Hydration 경고(`#418`)가 1건 발생했습니다.
   - *해결*: 시스템 한글 폰트 스택(`64b7c6b`)과 `timeZone: "Asia/Seoul"` 명시(`b47c0b3`)로 각각 해결하고 재배포 후 콘솔 오류 0건을 확인했습니다.
5. **Vercel 배포 시 `Next.js` 취약 버전 경고 및 2단계 본인 인증**
   - *실환경 차이*: 초기 `next@15.5.7`에 보안 권고가 확인되어 배포 전 `15.5.31` 패치 버전으로 선제 업데이트했고(`58a6b81`), Vercel 배포 단계에서는 GitHub OAuth 범위 재인증 및 이메일 6자리 본인 확인 절차를 거쳐야 했습니다.

---

## 3. 배포 주소 핵심 시나리오 재확인 결과

최신 커밋 `b47c0b3`이 프로덕션 반영된 `https://ssamalnol.vercel.app`에서 실환경 다중 세션 WebSocket(`scripts/e2e-verify.mjs`) + 브라우저 UI 검증(`E2E-01`~`E2E-07`)을 재실행해 다음을 모두 확인했습니다. (상세 수치: [`docs/03_test_plan_and_results.md`](./03_test_plan_and_results.md) 5장 참조)
- **다중 계정 가입·초대 코드 참여**: 방장(`방장광재`) 방 생성 → 일행(`일행민수`) 6자리 코드 참여 → 멤버 2명 표시 확인.
- **2화면 실시간 동기화**: 방장·일행 독립 채널 간 장소 추가·투표·확정·잠금/해제·삭제 이벤트 **각 12건** 실시간 수신 및 `locked` 시 일행 쓰기 차단 확인.
- **권한·보안 격리**: 비로그인(`/api/ai-itinerary` `401`) 및 타 계정(`trip_invites` `42501`/`0행`), 로그아웃 후 열람자 화면 내 초대 코드 `0건`·이메일 `0건` 노출 확인.
- **외부 API·영속성·모바일 반응형**: Open-Meteo(`제주시, 대한민국`) 3일 예보 정상 출력, Gemini `503` 일시 오류 시 규칙 기반 폴백 추천 HTTP 200 정상 저장, 새로고침 후 전체 상태 유지 및 React `#418` **0건**, 모바일 `375×812` 뷰포트 넘침 **0건**, 비정상 UUID `404` 확인.

---

## 4. 다시 한다면 어느 공정을 바꾸겠는가?

1. **2공정(설계)에 "Supabase 최소 권한 `GRANT` & PL/pgSQL 변수 충돌 체크리스트"를 추가하겠습니다.**
   - 이번에 발견된 가장 큰 배포 장애(`DEF-07`, `DEF-08`)는 모두 SQL 문법 오류는 아니지만 Supabase PostgREST/PL/pgSQL 실행 환경에서 드러나는 문제였습니다. 설계 산출물에 RLS 정책 표뿐만 아니라 역할별 테이블 `GRANT` 매트릭스까지 함께 설계했다면 배포 직후 장애를 예방할 수 있었습니다.
2. **3공정(구현) 착수 직전에 "외부 API 스모크 프로토타입"을 먼저 돌리겠습니다.**
   - AI 모델명(`gemini-3.5-flash-lite`)이나 타임아웃 특성(`Thinking` 모드 지연)을 구현 끝난 뒤 4공정에서 확인하지 않고, 2~3공정 경계에서 짧은 실 호출로 먼저 검증하면 설계서와 코드 간 모델명 수정 왕복을 줄일 수 있습니다.
3. **4공정(테스트)에서 React Hydration 테스트(UTC 서버 vs KST 클라이언트)를 포함하겠습니다.**
   - 단위 테스트만으로는 `toLocaleString()`의 서버-클라이언트 타임존 불일치(`#418`)를 잡을 수 없었습니다. 다음 프로젝트에서는 날짜·시간 포맷 유틸리티에 고정 `timeZone`을 처음부터 강제하겠습니다.
