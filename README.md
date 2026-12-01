# 남구 돌봄 레이더

대구광역시 남구 **고립 1인 가구 조기발견 시스템** — 2026 대구 남구 AI 행정혁신 경진대회 출품작

전기·수도 사용량 급감, 공과금 체납, 이웃(통장·상인·배달원)의 관찰 메모를 모아
**설명 가능한 규칙 점수**로 위험 가구를 찾고, 동 행정복지센터 담당자가 방문·상담·복지 서비스 연결까지
한 화면에서 처리하도록 돕습니다. AI(Google Gemini)는 관찰 메모 정리, 복지 서비스 추천, 상담기록 작성을 보조합니다.

> 화면의 모든 이름·주소·전화번호는 **가상 데이터**입니다. (이름 뒤 `(가상)`, 전화 `010-0000-xxxx`)

| 대시보드 | 가구 상세 | 관찰자(휴대폰) |
|---|---|---|
| ![대시보드](docs/screenshots/1-dashboard.png) | ![가구 상세](docs/screenshots/3-household.png) | ![관찰 입력](docs/screenshots/6-observe-form.png) |

더 많은 화면: [`docs/screenshots/`](docs/screenshots/) (`live-*` 는 실제 Supabase 연결 상태의 공개 사이트 화면)

---

## 1. 바로 체험하기 (설치 없이, 데모 모드)

`js/config.js` 의 Supabase 값이 비어 있으면 **데모 모드**로 동작합니다.
가상 50가구 데이터가 브라우저(localStorage)에만 저장되고, 체험 계정 버튼으로 로그인합니다.

```bash
# Node.js 가 있다면 (설치할 패키지 없음)
node scripts/serve.mjs
# → 브라우저에서 http://localhost:5173 열기
```

Node.js 가 없다면 VS Code 의 **Live Server** 확장으로 `index.html` 을 열어도 됩니다.
(파일을 더블클릭해서 `file://` 로 열면 동작하지 않습니다. 반드시 웹 서버로 여세요.)

체험 계정
- **김담당(예시)** — 공무원: 모든 화면
- **박통장(예시)** — 관찰자: 대명3동·대명5동 가구에 관찰 메모만 입력
- **이배달(예시)** — 관찰자: 봉덕1·2동, 이천동

실서비스 모드로 설정한 뒤에도 주소 끝에 `?demo=1` 을 붙이면 데모 모드로 볼 수 있습니다(`?demo=0` 으로 해제).

## 2. 화면 구성

| 파일 | 화면 | 사용자 |
|---|---|---|
| `login.html` | 로그인 / 관찰자 가입 신청 | 모두 |
| `dashboard.html` | KPI(신규 위험·고위험/주의/관찰·이번 달 서비스 연결), 동별 위험 지도, 최근 알림, 우선 확인 가구 | 공무원 |
| `households.html` | 위험 가구 목록 (점수순, 동·단계·상태 필터, 주요 신호) + 가구 등록 | 공무원 |
| `household.html?id=` | 가구 상세: 점수와 근거 막대, 전기·수도 그래프, 체납, 관찰 메모, AI 추천, 조치(방문 예정 / 방문 완료+상담기록 / 서비스 연결), 처리 이력 | 공무원 |
| `observe.html` | 관찰 메모 입력 (빠른 체크 4개 + 메모), 휴대폰 우선 | 관찰자·공무원 |
| `upload.html` | CSV 올리기 (전기·수도 사용량, 체납, 가구 명부), 양식 내려받기, 행별 오류 표시 | 공무원 |
| `services.html` | 복지 서비스 목록 (실제 제도 14종 초기값), 수정·추가 | 공무원 |
| `settings.html` | AI 상태·개인정보 안내, 점수 기준표, 사용자(관찰자) 승인·담당 동 지정 | 공무원 |

## 3. 폴더 구조

```
*.html                       화면 (한 화면 = 한 파일)
css/style.css                공통 스타일
js/
  config.js                  ★ Supabase 주소·anon 키 (여기만 채우면 실서비스 모드)
  api.js                     데모/실서비스 백엔드 선택
  backend-demo.js            데모 모드 (브라우저 저장)
  backend-supabase.js        실서비스 모드 (Supabase)
  layout.js, util.js         공통 메뉴·도우미
  csv.js                     CSV 양식·검증
  dongs.js                   남구 행정동 + 지도 좌표(근사)
  services-catalog.js        복지 서비스 초기 목록
  seed.js                    가상 데이터 생성기
  pages/*.js                 화면별 코드
supabase/
  migrations/…_init.sql      DB 테이블 + RLS 권한 정책
  seed.sql                   가상 50가구 + 복지 서비스 (node scripts/build-seed-sql.mjs 로 생성)
  functions/_shared/
    risk-config.js           ★ 위험 점수 가중치 (한 곳에서 관리)
    risk.js                  점수 계산 (브라우저·서버 공용)
    ai-core.js               개인정보 제거, 규칙 기반 대체, Gemini 프롬프트
  functions/care-ai/index.ts Edge Function: Gemini 호출 (키는 서버에만)
scripts/serve.mjs            로컬 확인용 웹 서버
scripts/build-seed-sql.mjs   seed.sql 생성
```

외부 라이브러리는 CDN 으로만, 버전을 고정해서 불러옵니다:
`@supabase/supabase-js@2.49.4`, `leaflet@1.9.4`(지도, OpenStreetMap), `chart.js@4.4.7`(그래프), Pretendard 글꼴.
빌드 과정이 없으므로 파일을 고치고 새로고침하면 바로 반영됩니다.

## 4. 실서비스 모드 설정 (Supabase)

1. **Supabase 프로젝트 만들기** — https://supabase.com 에서 GitHub 로 가입 → New project
   (Region: Northeast Asia (Seoul) 권장, DB 비밀번호는 따로 안전하게 보관)
2. **DB 만들기** — 대시보드 → SQL Editor → New query
   - `supabase/migrations/20261201000000_init.sql` 내용 전체 붙여넣고 **Run**
   - 이어서 `supabase/seed.sql` 내용 붙여넣고 **Run** (가상 50가구 + 복지 서비스 14종)
3. **로그인 주소 설정** — Authentication → URL Configuration
   - Site URL: `https://babym1key.github.io/namgu-care-radar/`
   - Redirect URLs 에 `https://babym1key.github.io/namgu-care-radar/**` 와 `http://localhost:5173/**` 추가
4. **사이트에 연결** — Project Settings → API 에서 `Project URL`, `anon public` 키를 복사해 `js/config.js` 에 넣기
   (⚠️ `service_role` 키는 절대 넣지 마세요)
5. **첫 공무원 계정** — 사이트 로그인 화면의 '관찰자 가입 신청'으로 가입·이메일 인증 후, SQL Editor 에서:
   ```sql
   update public.profiles set role = 'officer' where email = '본인이메일@example.com';
   ```
   이후 다른 사람의 승인·담당 동 지정은 사이트의 **설정 → 사용자 관리**에서 합니다.
6. **AI(Gemini) 켜기 — 선택** (Windows PowerShell 에서는 `npx` 대신 `npx.cmd` 를 쓰세요)
   ```bash
   npx supabase login
   npx supabase link --project-ref <프로젝트ID>
   npx supabase functions deploy care-ai
   npx supabase secrets set GEMINI_API_KEY=<Google AI Studio 키>
   # 모델을 바꾸려면 (기본 gemini-2.5-flash)
   npx supabase secrets set GEMINI_MODEL=gemini-2.5-flash
   ```
   Edge Function 이 없거나 키가 없으면 키워드 규칙으로 자동 대체되므로 사이트는 그대로 동작합니다.
   `risk-config.js` 를 바꾸면 Edge Function 을 다시 배포하세요.

### 권한 구조 (RLS)
- **공무원(officer)**: 모든 표 읽기·쓰기
- **관찰자(observer)**: 가구 원본 표는 0행. `area_households()` 함수로 담당 동 가구의
  가린 이름(`김*온`)·코드·길 이름만 봄. 담당 동 가구에만 관찰 메모 입력, 본인 메모만 다시 볼 수 있음
- **승인 대기(pending)**: 아무 데이터도 못 봄
- 역할 변경은 공무원만 가능(관찰자가 스스로 권한을 올릴 수 없음)

## 5. GitHub Pages 배포

저장소 Settings → Pages → Source: `Deploy from a branch`, Branch: `main` / `(root)`.
`main` 에 올리면 `https://babym1key.github.io/namgu-care-radar/` 에 자동 반영됩니다.
(`.nojekyll` 파일은 `_shared` 폴더가 빠지지 않도록 꼭 필요합니다.)

## 6. 위험 점수 (AI 가 아닌 규칙)

| 신호 | 기준 | 점수 |
|---|---|---|
| 전기 사용량 급감 | 최신 달이 직전 3개월 평균 대비 15/30/50% 이상 감소 | +7 / +15 / +25 |
| 수도 사용량 급감 | 같은 방식 | +5 / +12 / +20 |
| 공과금 체납 | 체납 1개월당 +4, 2개 항목 이상 +4 | 최대 20 |
| 이웃 관찰 신호 | 최근 30일 메모 심각도(4/9/15점) × 시간 가중(7일 1.0, 14일 0.7, 30일 0.4) | 최대 30 |
| 연락 두절 | 최근 14일 '연락 안 됨' | +10 |
| 고령 1인 가구 | 만 75세 이상 | +5 |

단계: **고위험 60점↑ · 주의 35점↑ · 관찰 15점↑** (최대 100점). 상세 화면에서 항목별 기여도를 막대로 보여 줍니다.
가중치는 `supabase/functions/_shared/risk-config.js` 한 곳에서 바꿉니다.

## 7. AI 와 개인정보

- AI 작업 3가지: ① 관찰 메모 → 신호·심각도(JSON) ② 가구 상황 + 서비스 목록 → 추천과 이유 ③ 방문 메모 → 공식 상담기록
- AI 호출은 **Supabase Edge Function 에서만**. `GEMINI_API_KEY` 는 서버 비밀값이며 브라우저에 없습니다.
- 보내기 전 **이름·주소·전화번호·주민번호를 지우고**, 가명 코드(`NG-xxxx`)와 사실만 보냅니다.
- ⚠️ **무료(Free tier) Gemini API 는 입력 내용이 Google 의 서비스 개선(학습)에 쓰일 수 있습니다.**
  시연용으로만 쓰고, 실제 운영은 유료(Paid tier) 키와 기관 보안 검토를 거쳐야 합니다.
- 키가 없거나 실패하면 키워드 규칙으로 대체되고, 화면에 `규칙 기반` / `AI` 표시가 붙습니다.

## 8. 알려진 한계

- 동 위치는 동별 근사 좌표(원)이며 실제 행정동 경계가 아닙니다.
- 복지 서비스 선정 기준은 매년 고시로 바뀌므로 `복지 서비스` 화면에서 최신 기준으로 고쳐야 합니다.
- 관찰자가 메모를 남겼는데 Edge Function 이 배포되지 않은 경우, 위험 점수는 공무원이 대시보드를 열 때 다시 계산됩니다.
- 실제 기관 데이터(한전·수도·체납) 연계는 CSV 업로드 방식이며, 기관 간 정보 제공 협약이 필요합니다.
