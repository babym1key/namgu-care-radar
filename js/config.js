// =====================================================================
// 사이트 설정
// ---------------------------------------------------------------------
// Supabase 프로젝트를 만든 뒤 아래 두 값을 채우면 "실서비스 모드"가 됩니다.
//   Supabase 대시보드 > Project Settings > API 에서 복사
//   - SUPABASE_URL      : Project URL (https://xxxx.supabase.co)
//   - SUPABASE_ANON_KEY : anon public 키 (공개되어도 되는 키, RLS 가 권한을 지킴)
// ※ service_role 키는 절대 여기에 넣지 마세요! (모든 권한을 가진 비밀 키)
//
// 두 값이 비어 있으면 "데모 모드": 가상 데이터를 이 브라우저에만 저장해서
// 로그인 없이 화면을 둘러볼 수 있습니다.
// =====================================================================
export const SUPABASE_URL = "https://bjprvthaidniwsoqoolk.supabase.co";
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJqcHJ2dGhhaWRuaXdzb3Fvb2xrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxMTgxMzcsImV4cCI6MjExMTY5NDEzN30.oJqQKaIIK_7TbD08gtbhUKDux5kx-cBO2GEfPN8Uh9g";

// 위 값이 있어도 주소 끝에 ?demo=1 을 붙이면 데모 모드로 볼 수 있습니다 (?demo=0 으로 해제).
const qs = new URLSearchParams(location.search);
if (qs.get("demo") === "0") sessionStorage.removeItem("forceDemo");
else if (qs.has("demo")) sessionStorage.setItem("forceDemo", "1");
export const FORCE_DEMO = sessionStorage.getItem("forceDemo") === "1";

export const IS_DEMO = FORCE_DEMO || !SUPABASE_URL || !SUPABASE_ANON_KEY;
