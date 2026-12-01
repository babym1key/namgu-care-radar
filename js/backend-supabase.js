// =====================================================================
// 실서비스 백엔드 — Supabase (Postgres + Auth + RLS + Edge Function)
// ---------------------------------------------------------------------
// 브라우저에는 anon 키만 있고, 누가 무엇을 볼 수 있는지는 DB 의 RLS 정책이
// 결정합니다. 관찰자가 이 파일의 listHouseholds() 를 불러도 0행이 옵니다.
// AI(Gemini) 는 Edge Function 'care-ai' 를 통해서만 부릅니다.
// =====================================================================
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { computeRisk } from "../supabase/functions/_shared/risk.js";
import { fallbackAnalyzeObservation, fallbackRecommend, fallbackSummarizeVisit, buildFacts, redact } from "../supabase/functions/_shared/ai-core.js";

export const MODE = "supabase";
export const DEMO_ACCOUNTS = [];
export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// 오류를 한국어 메시지로
function check({ data, error }) {
  if (error) throw new Error(error.message || "요청 실패");
  return data;
}
const nowISO = () => new Date().toISOString();

// ---------------------------------------------------------------------
// 인증
// ---------------------------------------------------------------------
let cachedUser;
export async function getUser() {
  if (cachedUser !== undefined) return cachedUser;
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return (cachedUser = null);
  const { data: p } = await sb.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
  cachedUser = p || { id: session.user.id, email: session.user.email, display_name: "", affiliation: "", role: "pending", dongs: [] };
  return cachedUser;
}
export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === "Invalid login credentials" ? "이메일 또는 비밀번호가 맞지 않습니다." : error.message);
  cachedUser = undefined;
  return getUser();
}
export async function signUp(email, password, display_name, affiliation) {
  const redirect = location.href.replace(/[^/]*$/, "login.html");
  const { error } = await sb.auth.signUp({
    email, password, options: { data: { display_name, affiliation }, emailRedirectTo: redirect },
  });
  if (error) throw new Error(error.message);
}
export async function signOut() {
  await sb.auth.signOut();
  cachedUser = undefined;
}
export async function demoSignIn() {
  throw new Error("실서비스 모드입니다.");
}
export function resetDemo() {}

// ---------------------------------------------------------------------
// 가구
// ---------------------------------------------------------------------
export async function listHouseholds() {
  return check(await sb.from("households").select("*").order("risk_score", { ascending: false }));
}

export async function getHousehold(id) {
  const [h, r, a, o, e] = await Promise.all([
    sb.from("households").select("*").eq("id", id).single(),
    sb.from("usage_readings").select("*").eq("household_id", id).order("month"),
    sb.from("arrears").select("*").eq("household_id", id),
    sb.from("observations").select("*").eq("household_id", id).order("created_at", { ascending: false }),
    sb.from("household_events").select("*").eq("household_id", id).order("created_at", { ascending: false }),
  ]);
  return { household: check(h), readings: check(r), arrears: check(a), observations: check(o), events: check(e) };
}

export async function saveHousehold(data) {
  let id = data.id;
  if (id) {
    const { id: _, ...patch } = data;
    check(await sb.from("households").update(patch).eq("id", id));
    check(await sb.from("household_events").insert({ household_id: id, type: "edit", note: "기본 정보 수정" }));
  } else {
    const row = check(await sb.from("households").insert(data).select("id").single());
    id = row.id;
  }
  await rescore([id]);
  return id;
}

export async function deleteHousehold(id) {
  check(await sb.from("households").delete().eq("id", id));
}

export async function addEvent(householdId, type, note = "", payload = {}, newStatus = null) {
  check(await sb.from("household_events").insert({ household_id: householdId, type, note, payload }));
  if (newStatus) check(await sb.from("households").update({ status: newStatus }).eq("id", householdId));
}

export async function listRecentEvents(sinceISO, limit = 50) {
  return check(await sb.from("household_events").select("*").gte("created_at", sinceISO).order("created_at", { ascending: false }).limit(limit));
}
export async function listRecentObservations(sinceISO, limit = 50) {
  return check(await sb.from("observations").select("*").gte("created_at", sinceISO).order("created_at", { ascending: false }).limit(limit));
}

// ---------------------------------------------------------------------
// 위험 점수 (공무원 브라우저에서 계산 → 저장)
// ---------------------------------------------------------------------
export async function rescore(ids = null) {
  let q = sb.from("households").select("*");
  q = ids ? q.in("id", ids) : q.eq("needs_rescore", true);
  const targets = check(await q);
  if (!targets.length) return 0;
  const since = new Date(Date.now() - 31 * 864e5).toISOString();
  let changed = 0;
  // 한 번에 너무 많은 id 를 보내지 않도록 100개씩 나눔
  for (let i = 0; i < targets.length; i += 100) {
    const chunk = targets.slice(i, i + 100);
    const cids = chunk.map((h) => h.id);
    const [r, a, o] = await Promise.all([
      sb.from("usage_readings").select("*").in("household_id", cids),
      sb.from("arrears").select("*").in("household_id", cids),
      sb.from("observations").select("household_id,created_at,severity,signals").in("household_id", cids).gte("created_at", since),
    ]);
    const R = check(r), A = check(a), O = check(o);
    const order = ["stable", "watch", "caution", "high"];
    await Promise.all(
      chunk.map(async (h) => {
        const res = computeRisk({
          household: h,
          readings: R.filter((x) => x.household_id === h.id),
          arrears: A.filter((x) => x.household_id === h.id),
          observations: O.filter((x) => x.household_id === h.id),
        });
        check(await sb.from("households").update({
          risk_score: res.score, risk_level: res.level, risk_breakdown: res.breakdown, risk_updated_at: nowISO(), needs_rescore: false,
        }).eq("id", h.id));
        if (res.level !== h.risk_level) {
          changed++;
          const up = order.indexOf(res.level) > order.indexOf(h.risk_level);
          check(await sb.from("household_events").insert({
            household_id: h.id, type: up ? "risk_up" : "risk_down", actor_name: "자동 계산",
            payload: { from: h.risk_level, to: res.level, score: res.score },
          }));
        }
      })
    );
  }
  return targets.length;
}

// ---------------------------------------------------------------------
// 데이터 올리기
// ---------------------------------------------------------------------
export async function upsertReadings(rows) {
  // 전기만 / 수도만 있는 행을 나눠서 올려야 다른 쪽 값이 지워지지 않음
  const groups = {};
  for (const r of rows) {
    const key = Object.keys(r).sort().join(",");
    (groups[key] ||= []).push(r);
  }
  for (const g of Object.values(groups)) {
    for (let i = 0; i < g.length; i += 500)
      check(await sb.from("usage_readings").upsert(g.slice(i, i + 500), { onConflict: "household_id,month" }));
  }
}
export async function upsertArrears(rows) {
  for (let i = 0; i < rows.length; i += 500)
    check(await sb.from("arrears").upsert(rows.slice(i, i + 500), { onConflict: "household_id,item" }));
}
export async function upsertHouseholds(rows) {
  for (let i = 0; i < rows.length; i += 500)
    check(await sb.from("households").upsert(rows.slice(i, i + 500).map((r) => ({ ...r, needs_rescore: true })), { onConflict: "code" }));
}
export async function logUpload(meta) {
  const u = await getUser();
  check(await sb.from("uploads").insert({ ...meta, uploader_name: `${u.display_name} ${u.affiliation}`.trim() }));
}
export async function listUploads() {
  return check(await sb.from("uploads").select("*").order("created_at", { ascending: false }).limit(20));
}

// ---------------------------------------------------------------------
// 복지 서비스
// ---------------------------------------------------------------------
export async function listServices() {
  return check(await sb.from("welfare_services").select("*").order("category").order("name"));
}
export async function saveService(s) {
  check(await sb.from("welfare_services").upsert({ ...s, updated_at: nowISO() }));
}
export async function deleteService(id) {
  check(await sb.from("welfare_services").delete().eq("id", id));
}

// ---------------------------------------------------------------------
// 사용자(프로필)
// ---------------------------------------------------------------------
export async function listProfiles() {
  return check(await sb.from("profiles").select("*").order("created_at", { ascending: false }));
}
export async function updateProfile(id, patch) {
  check(await sb.from("profiles").update(patch).eq("id", id));
}

// ---------------------------------------------------------------------
// 관찰자
// ---------------------------------------------------------------------
export async function listAreaHouseholds() {
  return check(await sb.rpc("area_households"));
}

export async function submitObservation({ household_id, checks, memo }) {
  // 1) 규칙 기반 1차 분석과 함께 저장 (RLS 가 담당 동인지 확인)
  const local = fallbackAnalyzeObservation(checks, memo);
  const row = check(
    await sb.from("observations")
      .insert({ household_id, checks, memo, signals: local.signals, severity: local.severity, summary: local.summary, ai_source: "rules" })
      .select("id").single()
  );
  // 2) 서버(Edge Function)에서 AI 분석 + 위험 점수 재계산
  const { data, error } = await sb.functions.invoke("care-ai", { body: { job: "analyze-observation", observation_id: row.id } });
  if (error || !data || data.error) {
    console.warn("AI 분석 실패 — 규칙 기반 결과 사용", error || data?.error);
    return { ...local, ai_source: "rules", pending: true };
  }
  return data;
}

export async function listMyObservations() {
  const u = await getUser();
  return check(await sb.from("observations").select("*").eq("observer_id", u.id).order("created_at", { ascending: false }).limit(50));
}

// ---------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------
async function invoke(body) {
  const { data, error } = await sb.functions.invoke("care-ai", { body });
  if (error || !data || data.error) throw new Error(data?.error || error?.message || "AI 서버 응답 없음");
  return data;
}

export async function aiStatus() {
  try {
    return await invoke({ job: "status" });
  } catch (e) {
    return { ai_enabled: false, model: null, note: "AI 서버(Edge Function) 연결 실패: " + e.message };
  }
}

export async function aiRecommend(householdId) {
  try {
    return await invoke({ job: "recommend", household_id: householdId });
  } catch (e) {
    // 서버가 안 되면 브라우저에서 규칙 기반으로 대신 계산
    console.warn(e);
    const { household, arrears, observations, events } = await getHousehold(householdId);
    const services = await listServices();
    const facts = buildFacts(household, {
      arrears, observations,
      linkedServiceIds: events.filter((x) => x.type === "service_linked").map((x) => x.payload?.service_id),
    });
    const out = { ...fallbackRecommend(facts, services), source: "rules", model: null, created_at: nowISO(), note: "AI 서버 연결 실패로 규칙 기반 결과" };
    await sb.from("households").update({ ai_recommendation: out }).eq("id", householdId);
    return out;
  }
}

export async function aiSummarizeVisit(householdId, note) {
  try {
    return await invoke({ job: "summarize-visit", household_id: householdId, note });
  } catch (e) {
    console.warn(e);
    const { household: h } = await getHousehold(householdId);
    const facts = { code: h.code, dong: h.dong, age: h.birth_year ? new Date().getFullYear() - h.birth_year : null };
    return { ...fallbackSummarizeVisit(redact(note, h), facts), source: "rules" };
  }
}
