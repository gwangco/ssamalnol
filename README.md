# 싸우지말고놀러가자 (싸말놀)

친구·지인과의 여행 계획에서 메신저에 장소 링크와 의견이 흩어져 싸움이 생기는 불편을, **역할 권한이 분리된 실시간 장소 제안·투표 보드와 날씨·AI 동선 추천**으로 해결하는 협업 웹 서비스입니다.

- **배포 URL**: https://ssamalnol.vercel.app
- **GitHub 저장소**: https://github.com/gwangco/ssamalnol
- **최종 보고서**: [`docs/final_report.md`](./docs/final_report.md)
- **산출물 문서**: [`docs/`](./docs/) (`01_requirements.md`, `02_design.md`, `03_test_plan_and_results.md`, `04_deployment_and_retrospective.md`)
- **프롬프트 감독 기록**: [`prompts/prompt_log.md`](./prompts/prompt_log.md)
- **DB 스키마 & RLS**: [`supabase/schema.sql`](./supabase/schema.sql)

---

## 주요 기능

- **FR-01 · FR-02 (인증 · 여행 방 생성 · 초대 코드 참여)**: 이메일·닉네임 기반 로그인(테스트 시 `host@test.local` 등 가짜 계정 사용, 타인에게 이메일 비공개)과 1~7일 여행 방 생성, 혼동 문자(`O,0,I,1`)를 제외한 6자리 초대 코드 참여, 실시간 멤버 목록 표시를 제공합니다.
- **FR-03 · FR-04 (장소 제안 · 중복 방지 투표 · 합의도 배지)**: 멤버 누구나 맛집·관광지·카페·숙소 후보를 제안하고 `+1(가고 싶어요)` / `-1(패스)` 1인 1표 중복 방지 투표를 진행하며, 멤버 수 대비 찬반 비율에 따라 합의도 배지(`만장일치 찬성`~`보류 권고`)를 실시간 계산합니다.
- **FR-05 · FR-06 (상태 전이 · 방 잠금 · 실시간 동기화)**: 방장만 장소를 `제안 대기 → 투표 중 → 일정 확정 / 보류`로 전이하고 방을 잠금(`planning ↔ locked`) 처리할 수 있으며, Supabase Realtime + DB Trigger/RPC를 통해 모든 접속자 화면에 즉시 동기화됩니다.
- **FR-07 · FR-08 (Open-Meteo 날씨 예보 · Gemini AI 동선 추천 & 폴백)**: 여행 날짜의 일차별 기상 예보(5초 타임아웃 및 예보 범위 외 안내)와 득표·날씨 기반 Gemini AI 동선·갈등 조정 팁(12초 타임아웃 및 장애·키 미설정 시 규칙 기반 폴백)을 제공합니다.
- **FR-09 · FR-10 (공유 링크 읽기 전용 · 확정 일정 텍스트 복사)**: 외부 공유 링크로 비로그인 열람을 지원하되 초대 코드(`trip_invites`)는 DB RLS·권한으로 완전 격리하며, 방장이 일차·순서를 조정한 확정 일정을 메신저 공유용 텍스트로 원클릭 복사할 수 있습니다.

---

## 실행 방법

> 바로 시연·검증하려면 배포 주소(**https://ssamalnol.vercel.app**)에서 가짜 계정(예: `demo_host@test.local`, `demo_member@test.local`, 비밀번호 6자 이상)으로 회원가입 후 즉시 테스트할 수 있습니다.

로컬에서 직접 실행하려면 아래 순서를 따르세요:

1. 압축을 풀고 프로젝트 폴더(`ssamalnol`)로 이동합니다.
   ```bash
   cd ssamalnol
   ```
2. 의존성 패키지를 설치합니다.
   ```bash
   npm install
   ```
3. Supabase 프로젝트 설정
   - [Supabase](https://supabase.com)에서 무료 프로젝트를 생성합니다.
   - `SQL Editor`에 [`supabase/schema.sql`](./supabase/schema.sql) 전체 내용을 붙여 넣고 실행합니다.
   - *(가짜 테스트 계정 즉시 가입용 필수)* `Authentication → Sign In / Providers → Email`에서 **Confirm email**을 끕니다.
4. `.env.example`을 `.env.local`로 복사하고 값을 입력합니다. *(실제 키 값은 저장소에 포함되지 않습니다.)*
   - macOS/Linux: `cp .env.example .env.local`
   - Windows PowerShell: `Copy-Item .env.example .env.local`
   - `NEXT_PUBLIC_SUPABASE_URL`: Supabase `Project Settings → Data API`의 Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Supabase `Project Settings → API Keys`의 `anon` public key
   - `GEMINI_API_KEY`: [Google AI Studio](https://aistudio.google.com/apikey) 무료 API 키 *(선택 사항 — 비워 두어도 AI 추천 기능이 자동으로 규칙 기반 폴백 모드로 동작합니다.)*
5. 개발 서버 실행 및 테스트
   ```bash
   npm run dev                 # http://localhost:3000 접속
   npm test                    # Vitest 단위 및 API 계약 테스트 실행 (7개 파일 34건)
   npm run build               # TypeScript 및 Next.js 프로덕션 빌드 검증
   node scripts/e2e-verify.mjs # (.env.local 설정 시) 다중 세션 Realtime·권한 실환경 검증
   ```

---

## 기술 스택

- **Frontend / Server**: Next.js 15.5.31 (App Router, TypeScript), React 19, Tailwind CSS v4, `lucide-react`
- **Backend / DB / Auth / Realtime**: Supabase (`@supabase/ssr`, `@supabase/supabase-js`, PostgreSQL RLS·Trigger·RPC·최소 권한 `GRANT`)
- **External APIs**: Open-Meteo Geocoding & Forecast API (무료·키 불필요), Google Gemini API (`gemini-3.5-flash-lite` 우선, 서버 Route Handler 격리)
- **Test / Deploy**: Vitest, Vercel

---

## 출처 · 라이선스 (외부 코드 · 이미지 · 글꼴)

- **외부 오픈소스 라이브러리**:
  - `next`, `react`, `react-dom`, `@supabase/supabase-js`, `@supabase/ssr`, `tailwindcss`, `vitest` (MIT License)
  - `lucide-react` (ISC License) — UI 아이콘 일체
- **외부 이미지**: 별도 외부 이미지 파일 없이 CSS 및 `lucide-react` SVG 아이콘만 사용했습니다.
- **글꼴**: 오프라인·샌드박스 빌드 안정성을 위해 외부 Google Font 네트워크 요청(`next/font/google`)을 제거하고, [`src/app/globals.css`](./src/app/globals.css)에 OS 내장 한글 시스템 글꼴 스택(`Pretendard Variable`, `Pretendard`, `Apple SD Gothic Neo`, `Malgun Gothic`, `Noto Sans KR`, `system-ui`)을 선언했습니다.
- **외부 데이터 · AI API**: [Open-Meteo](https://open-meteo.com/) 기상 API (CC BY 4.0), Google Gemini API (Google AI Studio 무료 티어)
- **프로젝트 코드**: 개인 기말 과제 프로젝트 (교육용)
