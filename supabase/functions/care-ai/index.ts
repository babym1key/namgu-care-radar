// =====================================================================
// Edge Function: care-ai  (Supabase 서버에서 실행, Deno)
// ---------------------------------------------------------------------
// 브라우저는 이 함수만 부르고, Gemini API 키(GEMINI_API_KEY)는 여기에만 있습니다.
// 하는 일 (body.job 값):
//   status               : AI 사용 가능 여부 확인
//   analyze-observation  : 관찰 메모 → 신호·심각도 구조화 → 위험 점수 재계산
//   recommend            : 가구 상황 + 서비스 목록 → 추천 + 이유  (공무원만)
//   summarize-visit      : 방문 메모 → 공식 상담기록 문체      (공무원만)
// AI 로 보내기 전 이름·주소·전화번호를 지웁니다(redact/buildFacts).
// 키가 없거나 AI 가 실패하면 규칙 기반 결과로 대신합니다.
//
// 비밀값 설정:  supabase secrets set GEMINI_API_KEY=...  (GEMINI_MODEL 은 선택)
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { computeRisk } from "../_shared/risk.js";
import {
  PROMPTS, callGemini, cleanSignals, buildFacts, redact,
  fallbackAnalyzeObservation, fallbackRecommend, fallbackSummarizeVisit,
} from "../_shared/ai-core.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const API_KEY = Deno.env.get("GEMINI_API_KEY") || "";
const MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";

// 서비스 역할 키(RLS 우회)는 서버 안에서만 씁니다. 권한 확인은 아래에서 직접 합니다.
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

// 가구 위험 점수 재계산 후 저장 (단계가 바뀌면 이력 남김)
async function rescore(hid: string) {
  const [{ data: h }, { data: readings }, { data: arrears }, { data: observations }] = await Promise.all([
    admin.from("households").select("*").eq("id", hid).single(),
    admin.from("usage_readings").select("*").eq("household_id", hid),
    admin.from("arrears").select("*").eq("household_id", hid),
    admin.from("observations").select("created_at,severity,signals").eq("household_id", hid)
      .gte("created_at", new Date(Date.now() - 31 * 864e5).toISOString()),
  ]);
  if (!h) return null;
  const r = computeRisk({ household: h, readings: readings || [], arrears: arrears || [], observations: observations || [] });
  await admin.from("households").update({
    risk_score: r.score, risk_level: r.level, risk_breakdown: r.breakdown,
    risk_updated_at: new Date().toISOString(), needs_rescore: false,
  }).eq("id", hid);
  if (r.level !== h.risk_level) {
    const order = ["stable", "watch", "caution", "high"];
    const up = order.indexOf(r.level) > order.indexOf(h.risk_level);
    await admin.from("household_events").insert({
      household_id: hid, type: up ? "risk_up" : "risk_down", actor_name: "자동 계산",
      payload: { from: h.risk_level, to: r.level, score: r.score },
    });
  }
  return r;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    // 1) 로그인 사용자 확인
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user) return json({ error: "로그인이 필요합니다." }, 401);
    const { data: me } = await admin.from("profiles").select("role,dongs").eq("id", user.id).single();
    const isOfficer = me?.role === "officer";

    const body = await req.json();
    const job = body.job;

    if (job === "status") return json({ ai_enabled: !!API_KEY, model: MODEL });

    // 2) 관찰 메모 분석 (관찰자 본인 또는 공무원)
    if (job === "analyze-observation") {
      const { data: obs } = await admin.from("observations").select("*").eq("id", body.observation_id).single();
      if (!obs) return json({ error: "관찰 기록이 없습니다." }, 404);
      if (!isOfficer && obs.observer_id !== user.id) return json({ error: "권한이 없습니다." }, 403);
      const { data: h } = await admin.from("households").select("name,address,phone").eq("id", obs.household_id).single();

      let result = fallbackAnalyzeObservation(obs.checks || [], obs.memo);
      let source = "rules";
      if (API_KEY && obs.memo?.trim()) {
        try {
          const p = PROMPTS.analyzeObservation(redact(obs.memo, h || {}), obs.checks || []);
          const out = cleanSignals(await callGemini({ apiKey: API_KEY, model: MODEL, ...p }));
          // 빠른 체크 항목은 AI 가 빠뜨려도 항상 포함
          for (const c of obs.checks || []) {
            const quick = result.signals.find((s) => s.type === c);
            if (quick && !out.signals.some((s: { type: string }) => s.type === c)) out.signals.push(quick);
          }
          out.severity = Math.max(out.severity, ...out.signals.map((s: { severity: number }) => s.severity));
          result = out;
          source = "gemini";
        } catch (e) {
          console.error("gemini analyze failed:", (e as Error).message);
        }
      }
      await admin.from("observations").update({
        signals: result.signals, severity: result.severity, summary: result.summary, ai_source: source,
      }).eq("id", obs.id);
      await rescore(obs.household_id);
      // 관찰자에게는 분석 요약만 돌려줌 (점수·개인정보는 주지 않음)
      return json({ signals: result.signals, severity: result.severity, summary: result.summary, ai_source: source });
    }

    // 이하 공무원 전용
    if (!isOfficer) return json({ error: "공무원 계정만 사용할 수 있습니다." }, 403);

    if (job === "recommend") {
      const hid = body.household_id;
      const [{ data: h }, { data: arrears }, { data: observations }, { data: links }, { data: catalog }] = await Promise.all([
        admin.from("households").select("*").eq("id", hid).single(),
        admin.from("arrears").select("item,months").eq("household_id", hid),
        admin.from("observations").select("memo,signals,created_at").eq("household_id", hid).order("created_at", { ascending: false }).limit(10),
        admin.from("household_events").select("payload").eq("household_id", hid).eq("type", "service_linked"),
        admin.from("welfare_services").select("id,name,target,eligibility,tags,min_age,active").eq("active", true),
      ]);
      if (!h) return json({ error: "가구가 없습니다." }, 404);
      const facts = buildFacts(h, {
        arrears: arrears || [], observations: observations || [],
        linkedServiceIds: (links || []).map((l) => l.payload?.service_id).filter(Boolean),
      });
      let result = fallbackRecommend(facts, catalog || []);
      let source = "rules";
      if (API_KEY) {
        try {
          const slim = (catalog || []).map(({ id, name, target, eligibility, min_age }) => ({ id, name, target, eligibility, min_age }));
          const out = await callGemini({ apiKey: API_KEY, model: MODEL, ...PROMPTS.recommend(facts, slim) });
          const ids = new Set((catalog || []).map((s) => s.id));
          const recs = (out.recommendations || []).filter((r: { service_id: string }) => ids.has(r.service_id)).slice(0, 4);
          if (recs.length) { result = { recommendations: recs }; source = "gemini"; }
        } catch (e) {
          console.error("gemini recommend failed:", (e as Error).message);
        }
      }
      const saved = { ...result, source, model: source === "gemini" ? MODEL : null, created_at: new Date().toISOString() };
      await admin.from("households").update({ ai_recommendation: saved }).eq("id", hid);
      return json(saved);
    }

    if (job === "summarize-visit") {
      const { data: h } = await admin.from("households").select("*").eq("id", body.household_id).single();
      if (!h) return json({ error: "가구가 없습니다." }, 404);
      const facts = { code: h.code, dong: h.dong, age: h.birth_year ? new Date().getFullYear() - h.birth_year : null };
      const note = redact(String(body.note || ""), h);
      let result = fallbackSummarizeVisit(note, facts);
      let source = "rules";
      if (API_KEY && note.trim()) {
        try {
          const out = await callGemini({ apiKey: API_KEY, model: MODEL, ...PROMPTS.summarizeVisit(note, facts) });
          if (out.summary) { result = { summary: String(out.summary) }; source = "gemini"; }
        } catch (e) {
          console.error("gemini summarize failed:", (e as Error).message);
        }
      }
      return json({ ...result, source });
    }

    return json({ error: "알 수 없는 작업입니다." }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "서버 오류: " + (e as Error).message }, 500);
  }
});
