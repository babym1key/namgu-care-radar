// =====================================================================
// AI 공통 모듈 (브라우저 + Edge Function 공용)
// ---------------------------------------------------------------------
// 1) redact()            : 이름·주소·전화번호를 지우고 AI 에 보낼 글을 만듦
// 2) 규칙 기반 대체(fallback): API 키가 없거나 AI 호출이 실패해도 동작
// 3) Gemini 프롬프트/응답 형식(JSON 스키마)과 호출 함수
// 실제 Gemini 호출은 Edge Function(서버)에서만 합니다. 키는 브라우저에 없습니다.
// =====================================================================
import { SIGNAL_TYPES } from "./risk-config.js";

// ---------------------------------------------------------------------
// 1. 개인정보 제거
// ---------------------------------------------------------------------
/**
 * 글에서 이름·주소·전화번호·주민번호를 [이름] [주소] [전화] 등으로 바꿉니다.
 * @param {string} text
 * @param {{name?:string,address?:string,phone?:string}} known 알고 있는 개인정보
 */
export function redact(text, known = {}) {
  if (!text) return "";
  let t = String(text);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (known.address) t = t.replace(new RegExp(esc(known.address), "g"), "[주소]");
  if (known.phone) t = t.replace(new RegExp(esc(known.phone), "g"), "[전화]");
  if (known.name) {
    const n = known.name.replace(/\(.*?\)/g, "").trim(); // "김가온(가상)" → "김가온"
    if (n.length >= 2) {
      t = t.replace(new RegExp(esc(n), "g"), "[이름]");
      const given = n.slice(1); // 성 뺀 이름 ("가온 할머니" 같은 표현)
      if (given.length >= 2) t = t.replace(new RegExp(esc(given), "g"), "[이름]");
    }
  }
  t = t
    .replace(/\d{6}\s?-\s?[1-4]\d{6}/g, "[주민번호]")
    .replace(/01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/g, "[전화]")
    .replace(/0\d{1,2}[-.\s]\d{3,4}[-.\s]\d{4}/g, "[전화]")
    .replace(/[가-힣0-9]+(?:로|길)\s?\d+(?:-\d+)?(?:번길\s?\d+(?:-\d+)?)?/g, "[주소]")
    .replace(/\d+\s?동\s?\d+\s?호/g, "[호수]")
    .replace(/\d{2,4}\s?호/g, "[호수]");
  return t;
}

/**
 * AI 에 보낼 "가명 사실"을 만듭니다. 이름·주소·전화번호는 넣지 않고,
 * 메모 같은 자유 글은 redact() 로 한 번 더 지웁니다.
 * @param {object} h  가구 행 (name/address/phone 은 지우는 데만 사용)
 * @param {object} ctx { arrears, observations, linkedServiceIds, now }
 */
export function buildFacts(h, ctx = {}) {
  const now = ctx.now || new Date();
  const known = { name: h.name, address: h.address, phone: h.phone };
  const recent = (ctx.observations || [])
    .filter((o) => now - new Date(o.created_at) <= 30 * 24 * 60 * 60 * 1000)
    .slice(0, 5);
  const signalTypes = new Set();
  recent.forEach((o) => (o.signals || []).forEach((s) => signalTypes.add(s.type)));
  return {
    code: h.code,
    dong: h.dong,
    age: h.birth_year ? now.getFullYear() - Number(h.birth_year) : null,
    gender: h.gender || null,
    household_type: "1인 가구",
    level: h.risk_level,
    score: h.risk_score,
    breakdown: (h.risk_breakdown || []).map((b) => ({ key: b.key, label: b.label, detail: b.detail })),
    arrears: (ctx.arrears || []).filter((a) => a.months > 0).map((a) => ({ item: a.item, months: a.months })),
    signal_types: [...signalTypes],
    recent_observations: recent.map((o) => redact(o.memo, known)).filter(Boolean),
    notes_text: redact(h.notes || "", known),
    linked_service_ids: ctx.linkedServiceIds || [],
  };
}

// ---------------------------------------------------------------------
// 2-1. 관찰 메모 → 신호 (규칙 기반)
// ---------------------------------------------------------------------
const KEYWORDS = [
  { type: "mail_piled", re: /우유|택배|신문|우편|고지서|전단|쌓여|쌓임|쌓였/ },
  { type: "not_seen", re: /안\s?보|못\s?봤|못\s?뵀|안\s?나오|인기척|불이\s?꺼|불\s?꺼진|기척/ },
  { type: "health", re: /아프|아파|기침|절뚝|절며|쓰러|병원|어지|넘어|다리|숨이|숨을|휠체어|거동|몸이\s?안\s?좋|야위|말랐/ },
  { type: "no_contact", re: /연락\s?(이\s?)?(안|않|두절)|전화.{0,8}(안|않)\s?받|응답\s?(이\s?)?(없|안)|대답\s?(이\s?)?(없|안)|문을?\s?안\s?열/ },
  { type: "odor", re: /냄새|악취/ },
  { type: "hygiene", re: /쓰레기|위생|지저분|청소|곰팡이|난방.{0,4}(안|않)|추운\s?방/ },
  { type: "mental", re: /우울|무기력|죽고\s?싶|살기\s?싫|외롭|외로|눈물|힘들다고|의욕/ },
  { type: "financial", re: /돈이\s?없|생활비|굶|끼니|월세|공과금|빚|일자리|실직/ },
  { type: "alcohol", re: /술|음주|취해|소주/ },
];
// 이런 표현이 있으면 심각도를 '높음(3)'으로 올림
const URGENT = /쓰러|응급|죽고\s?싶|일주일|열흘|며칠째|악취|119|구급/;

/**
 * 빠른 체크 + 메모 → { signals:[{type,severity,evidence}], severity, summary }
 * @param {string[]} checks 빠른 체크 버튼 값 (예: ['mail_piled'])
 * @param {string} memo 자유 메모
 */
export function fallbackAnalyzeObservation(checks = [], memo = "") {
  const map = new Map();
  for (const c of checks) {
    if (SIGNAL_TYPES[c]) map.set(c, { type: c, severity: SIGNAL_TYPES[c].defaultSeverity, evidence: "빠른 체크" });
  }
  const text = memo || "";
  for (const k of KEYWORDS) {
    const m = text.match(k.re);
    if (m && !map.has(k.type)) {
      map.set(k.type, { type: k.type, severity: SIGNAL_TYPES[k.type].defaultSeverity, evidence: `"${m[0]}"` });
    }
  }
  if (URGENT.test(text)) for (const s of map.values()) s.severity = Math.max(s.severity, 3);
  if (text.trim() && map.size === 0) map.set("other", { type: "other", severity: 1, evidence: "메모" });

  const signals = [...map.values()];
  let severity = signals.reduce((m, s) => Math.max(m, s.severity), 0);
  if (signals.length >= 3 && severity < 3) severity++; // 신호가 여러 개 겹치면 한 단계 위
  const summary = signals.length
    ? signals.map((s) => SIGNAL_TYPES[s.type].label).join(", ")
    : "특이사항 없음";
  return { signals, severity, summary };
}

// ---------------------------------------------------------------------
// 2-2. 복지 서비스 추천 (규칙 기반)
// ---------------------------------------------------------------------
// 가구 상황에서 "필요(needs)" 태그를 뽑고, 서비스의 tags 와 겹치는 정도로 추천
const NEED_REASON = {
  elderly: "65세 이상 1인 가구",
  income: "체납·경제적 어려움 신호",
  arrears: "공과금 체납 발생",
  health: "건강 이상 관찰",
  isolation: "사회적 고립(장기간 안 보임·연락 두절) 신호",
  emergency: "고위험 단계로 긴급 개입 필요",
  mental: "우울·무기력 등 정신건강 신호",
  energy: "에너지(전기·가스) 사용 급감 또는 체납",
  housing: "주거·위생 환경 악화",
  meal: "끼니 해결 어려움 신호",
};

/** 가구 사실(facts) → 필요 태그 목록 */
export function needsFromFacts(f) {
  const needs = new Set();
  const sig = new Set(f.signal_types || []);
  const keys = new Set((f.breakdown || []).map((b) => b.key));
  if (f.age >= 65) needs.add("elderly");
  if (keys.has("arrears")) { needs.add("arrears"); needs.add("income"); }
  if (sig.has("financial")) needs.add("income");
  if (sig.has("health")) needs.add("health");
  if (sig.has("not_seen") || sig.has("no_contact") || sig.has("mail_piled") || keys.has("no_contact")) needs.add("isolation");
  if (f.level === "high") needs.add("emergency");
  if (sig.has("mental") || sig.has("alcohol")) needs.add("mental");
  if (keys.has("electricity") || (f.arrears || []).some((a) => /전기|가스/.test(a.item))) needs.add("energy");
  if (sig.has("hygiene") || sig.has("odor")) needs.add("housing");
  if (sig.has("financial") && /굶|끼니|밥/.test(f.notes_text || "")) needs.add("meal");
  return [...needs];
}

/**
 * @param {object} facts  가구 사실(가명)
 * @param {Array} catalog [{id,name,tags,min_age,active}]
 * @returns {{recommendations:[{service_id,reason,priority}]}}
 */
export function fallbackRecommend(facts, catalog) {
  const needs = new Set(needsFromFacts(facts));
  const linked = new Set(facts.linked_service_ids || []);
  const scored = [];
  for (const s of catalog) {
    if (s.active === false || linked.has(s.id)) continue;
    if (s.min_age && facts.age && facts.age < s.min_age) continue;
    const hit = (s.tags || []).filter((t) => needs.has(t));
    if (!hit.length) continue;
    scored.push({ s, hit, score: hit.length + (hit.includes("emergency") ? 1 : 0) });
  }
  scored.sort((a, b) => b.score - a.score);
  return {
    recommendations: scored.slice(0, 4).map(({ s, hit }, i) => ({
      service_id: s.id,
      priority: i === 0 ? 1 : i < 3 ? 2 : 3,
      reason: `${hit.map((t) => NEED_REASON[t]).join(", ")} → ${s.name} 대상 여부 확인 권장`,
    })),
  };
}

// ---------------------------------------------------------------------
// 2-3. 방문 메모 → 상담기록 (규칙 기반 서식)
// ---------------------------------------------------------------------
export function fallbackSummarizeVisit(note, facts = {}) {
  const sentences = String(note || "")
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const plan = sentences.filter((s) => /예정|계획|신청|연계|다시|재방문|안내/.test(s));
  const body = sentences.filter((s) => !plan.includes(s));
  return {
    summary: [
      `■ 대상: ${facts.code || "-"} (${facts.dong || "-"}, ${facts.age ? "만 " + facts.age + "세" : "연령 미상"} 1인 가구)`,
      `■ 상담 방법: 가정 방문`,
      `■ 상담 내용`,
      ...(body.length ? body.map((s) => `  - ${s}`) : ["  - (기록 없음)"]),
      `■ 조치 및 향후 계획`,
      ...(plan.length ? plan.map((s) => `  - ${s}`) : ["  - 추후 모니터링 지속"]),
      `※ 규칙 기반 자동 정리본입니다. 내용을 확인 후 저장하세요.`,
    ].join("\n"),
  };
}

// ---------------------------------------------------------------------
// 3. Gemini 프롬프트 + 응답 스키마
// ---------------------------------------------------------------------
const SYSTEM =
  "당신은 대구광역시 남구 행정복지센터의 복지 담당 공무원을 돕는 보조 도구입니다. " +
  "입력은 가명 처리된 사실만 담고 있습니다. 추측으로 개인을 특정하지 말고, " +
  "근거가 없는 내용은 만들지 마세요. 모든 출력은 한국어로 작성합니다.";

export const PROMPTS = {
  analyzeObservation(memo, checks) {
    const types = Object.entries(SIGNAL_TYPES).map(([k, v]) => `${k}(${v.label})`).join(", ");
    return {
      system: SYSTEM,
      user:
        `이웃 관찰자(통장·상인·배달원)가 남긴 1인 가구 관찰 메모입니다.\n` +
        `빠른 체크: ${checks.length ? checks.map((c) => SIGNAL_TYPES[c]?.label || c).join(", ") : "없음"}\n` +
        `메모: """${memo || "(없음)"}"""\n\n` +
        `메모에서 고립·위기 신호를 찾아 구조화하세요. 신호 종류: ${types}.\n` +
        `severity 는 1(낮음)~3(높음). 생명·안전이 걱정되면 3. 빠른 체크 항목도 신호에 포함하세요. ` +
        `evidence 에는 메모의 근거 표현을 짧게, summary 는 한 문장.`,
      schema: {
        type: "OBJECT",
        properties: {
          signals: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                type: { type: "STRING", enum: Object.keys(SIGNAL_TYPES) },
                severity: { type: "INTEGER" },
                evidence: { type: "STRING" },
              },
              required: ["type", "severity"],
            },
          },
          severity: { type: "INTEGER" },
          summary: { type: "STRING" },
        },
        required: ["signals", "severity", "summary"],
      },
    };
  },

  recommend(facts, catalog) {
    return {
      system: SYSTEM,
      user:
        `다음 1인 가구(가명)에 연결할 복지 서비스를 서비스 목록 안에서만 최대 4개 추천하세요.\n` +
        `가구 사실: ${JSON.stringify(facts)}\n` +
        `서비스 목록: ${JSON.stringify(catalog)}\n\n` +
        `각 추천에 service_id(목록의 id 그대로), priority(1=가장 시급~3), ` +
        `reason(이 가구의 어떤 사실 때문에 왜 필요한지, 확인할 자격 요건 포함, 2문장 이내)을 주세요. ` +
        `이미 연결된 서비스(linked_service_ids)는 제외하세요.`,
      schema: {
        type: "OBJECT",
        properties: {
          recommendations: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                service_id: { type: "STRING" },
                priority: { type: "INTEGER" },
                reason: { type: "STRING" },
              },
              required: ["service_id", "priority", "reason"],
            },
          },
        },
        required: ["recommendations"],
      },
    };
  },

  summarizeVisit(note, facts) {
    return {
      system: SYSTEM,
      user:
        `방문 담당자가 현장에서 급히 적은 메모를 공식 상담기록 문체로 정리하세요.\n` +
        `대상(가명): ${JSON.stringify(facts)}\n메모: """${note}"""\n\n` +
        `형식: "■ 대상", "■ 상담 방법", "■ 상담 내용", "■ 대상자 욕구", "■ 조치 및 향후 계획" 제목 아래 ` +
        `'  - ' 로 시작하는 개조식 문장. 메모에 없는 사실은 쓰지 말고, 없으면 "확인 필요"라고 쓰세요.`,
      schema: {
        type: "OBJECT",
        properties: { summary: { type: "STRING" } },
        required: ["summary"],
      },
    };
  },
};

/**
 * Gemini 호출 (서버 전용: Edge Function 에서만 사용)
 * @returns {Promise<any>} 스키마에 맞는 JSON
 */
export async function callGemini({ apiKey, model, system, user, schema }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
        responseSchema: schema,
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  return JSON.parse(text);
}

/** AI 가 준 신호 결과를 안전한 값으로 정리 */
export function cleanSignals(out) {
  const signals = (out.signals || [])
    .filter((s) => SIGNAL_TYPES[s.type])
    .map((s) => ({
      type: s.type,
      severity: Math.min(3, Math.max(1, Number(s.severity) || 1)),
      evidence: String(s.evidence || "").slice(0, 80),
    }));
  const severity = Math.min(3, Math.max(signals.length ? 1 : 0, Number(out.severity) || 0));
  return { signals, severity, summary: String(out.summary || "").slice(0, 200) };
}
