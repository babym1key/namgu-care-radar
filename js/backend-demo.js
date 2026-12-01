// =====================================================================
// 데모 모드 백엔드 — 가상 데이터를 이 브라우저(localStorage)에만 저장
// ---------------------------------------------------------------------
// backend-supabase.js 와 똑같은 함수 이름을 제공합니다. 화면 코드는 어느
// 백엔드인지 몰라도 됩니다(js/api.js 가 골라 줌).
// ※ 데모 모드의 권한 확인은 화면 체험용입니다. 실제 보안은 Supabase RLS 가 담당합니다.
// =====================================================================
import { generateSeed, materialize } from "./seed.js";
import { computeRisk } from "../supabase/functions/_shared/risk.js";
import { fallbackAnalyzeObservation, fallbackRecommend, fallbackSummarizeVisit, buildFacts } from "../supabase/functions/_shared/ai-core.js";

const DB_KEY = "careRadarDemo.db.v1";
const SESSION_KEY = "careRadarDemo.session.v1";

export const MODE = "demo";

// 체험용 계정
export const DEMO_ACCOUNTS = [
  { id: "demo-officer", email: "officer@demo", display_name: "김담당(예시)", affiliation: "대명3동 행정복지센터 맞춤형복지팀", role: "officer", dongs: [] },
  { id: "demo-obs-1", email: "tongjang@demo", display_name: "박통장(예시)", affiliation: "대명3동 통장", role: "observer", dongs: ["대명3동", "대명5동"] },
  { id: "demo-obs-2", email: "milk@demo", display_name: "이배달(예시)", affiliation: "우유 배달원", role: "observer", dongs: ["봉덕1동", "봉덕2동", "이천동"] },
];

const uid = () => crypto.randomUUID();
const nowISO = () => new Date().toISOString();

// ---------------------------------------------------------------------
// 저장소
// ---------------------------------------------------------------------
let db = null;
function load() {
  if (db) return db;
  try {
    db = JSON.parse(localStorage.getItem(DB_KEY) || "null");
  } catch {
    db = null;
  }
  if (!db) {
    db = materialize(generateSeed(), new Date());
    db.profiles = DEMO_ACCOUNTS.map((a) => ({ ...a, created_at: nowISO() }));
    db.uploads = [];
    // 처음 한 번 전체 점수 계산 (예시 데이터용이라 이력은 남기지 않음)
    for (const h of db.households) applyRisk(h, false);
    save();
  }
  return db;
}
function save() {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}
export function resetDemo() {
  localStorage.removeItem(DB_KEY);
  db = null;
  load();
}

function me() {
  const id = localStorage.getItem(SESSION_KEY);
  return load().profiles.find((p) => p.id === id) || null;
}
function requireOfficer() {
  const u = me();
  if (!u || u.role !== "officer") throw new Error("공무원 계정만 할 수 있는 작업입니다.");
  return u;
}
const actorName = (u) => `${u.display_name} ${u.affiliation}`.trim();

// 점수 재계산 후 저장
function applyRisk(h, logEvent = true) {
  const id = h.id;
  const r = computeRisk({
    household: h,
    readings: db.readings.filter((x) => x.household_id === id),
    arrears: db.arrears.filter((x) => x.household_id === id),
    observations: db.observations.filter((x) => x.household_id === id),
  });
  const prev = h.risk_level;
  Object.assign(h, { risk_score: r.score, risk_level: r.level, risk_breakdown: r.breakdown, risk_updated_at: nowISO(), needs_rescore: false });
  if (logEvent && prev !== r.level) {
    const order = ["stable", "watch", "caution", "high"];
    db.events.push({
      id: uid(), household_id: id, type: order.indexOf(r.level) > order.indexOf(prev) ? "risk_up" : "risk_down",
      note: "", payload: { from: prev, to: r.level, score: r.score }, actor_id: null, actor_name: "자동 계산", created_at: nowISO(),
    });
  }
  return r;
}

// ---------------------------------------------------------------------
// 인증
// ---------------------------------------------------------------------
export async function getUser() {
  return me();
}
export async function demoSignIn(accountId) {
  load();
  localStorage.setItem(SESSION_KEY, accountId);
  return me();
}
export async function signIn() {
  throw new Error("데모 모드에서는 아래 체험 계정 버튼으로 로그인하세요.");
}
export async function signUp() {
  throw new Error("데모 모드에서는 가입할 수 없습니다.");
}
export async function signOut() {
  localStorage.removeItem(SESSION_KEY);
}

// ---------------------------------------------------------------------
// 가구
// ---------------------------------------------------------------------
export async function listHouseholds() {
  requireOfficer();
  return structuredClone(load().households);
}

export async function getHousehold(id) {
  requireOfficer();
  const d = load();
  const household = d.households.find((h) => h.id === id);
  if (!household) throw new Error("가구를 찾을 수 없습니다.");
  const by = (arr) => arr.filter((x) => x.household_id === id);
  return structuredClone({
    household,
    readings: by(d.readings).sort((a, b) => (a.month < b.month ? -1 : 1)),
    arrears: by(d.arrears),
    observations: by(d.observations).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    events: by(d.events).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
  });
}

export async function saveHousehold(data) {
  const u = requireOfficer();
  const d = load();
  if (d.households.some((h) => h.code === data.code && h.id !== data.id)) throw new Error("이미 있는 가구 코드입니다: " + data.code);
  let h = data.id && d.households.find((x) => x.id === data.id);
  if (h) {
    Object.assign(h, data);
    d.events.push({ id: uid(), household_id: h.id, type: "edit", note: "기본 정보 수정", payload: {}, actor_id: u.id, actor_name: actorName(u), created_at: nowISO() });
  } else {
    h = { status: "none", notes: "", risk_score: 0, risk_level: "stable", risk_breakdown: [], ai_recommendation: null, created_at: nowISO(), ...data, id: uid() };
    d.households.push(h);
  }
  applyRisk(h);
  save();
  return h.id;
}

export async function deleteHousehold(id) {
  requireOfficer();
  const d = load();
  d.households = d.households.filter((h) => h.id !== id);
  for (const k of ["readings", "arrears", "observations", "events"]) d[k] = d[k].filter((x) => x.household_id !== id);
  save();
}

// 처리 이력 추가 (+ 상태 변경)
export async function addEvent(householdId, type, note = "", payload = {}, newStatus = null) {
  const u = requireOfficer();
  const d = load();
  d.events.push({ id: uid(), household_id: householdId, type, note, payload, actor_id: u.id, actor_name: actorName(u), created_at: nowISO() });
  if (newStatus) d.households.find((h) => h.id === householdId).status = newStatus;
  save();
}

export async function listRecentEvents(sinceISO, limit = 50) {
  requireOfficer();
  return structuredClone(
    load().events.filter((e) => e.created_at >= sinceISO).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, limit)
  );
}
export async function listRecentObservations(sinceISO, limit = 50) {
  requireOfficer();
  return structuredClone(
    load().observations.filter((e) => e.created_at >= sinceISO).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, limit)
  );
}

// ---------------------------------------------------------------------
// 위험 점수
// ---------------------------------------------------------------------
/** 지정 가구(없으면 '재계산 필요' 가구 전체) 점수 재계산. 바뀐 가구 수 반환 */
export async function rescore(ids = null) {
  requireOfficer();
  const d = load();
  const targets = d.households.filter((h) => (ids ? ids.includes(h.id) : h.needs_rescore));
  targets.forEach((h) => applyRisk(h));
  save();
  return targets.length;
}

// ---------------------------------------------------------------------
// 데이터 올리기
// ---------------------------------------------------------------------
export async function upsertReadings(rows) {
  requireOfficer();
  const d = load();
  for (const r of rows) {
    let x = d.readings.find((y) => y.household_id === r.household_id && y.month === r.month);
    if (!x) d.readings.push((x = { household_id: r.household_id, month: r.month, electricity_kwh: null, water_m3: null }));
    if (r.electricity_kwh !== undefined) x.electricity_kwh = r.electricity_kwh;
    if (r.water_m3 !== undefined) x.water_m3 = r.water_m3;
  }
  markRescore(rows);
  save();
}
export async function upsertArrears(rows) {
  requireOfficer();
  const d = load();
  for (const r of rows) {
    const i = d.arrears.findIndex((y) => y.household_id === r.household_id && y.item === r.item);
    if (i >= 0) d.arrears[i] = { ...d.arrears[i], ...r };
    else d.arrears.push({ ...r });
  }
  markRescore(rows);
  save();
}
export async function upsertHouseholds(rows) {
  requireOfficer();
  const d = load();
  for (const r of rows) {
    const h = d.households.find((x) => x.code === r.code);
    if (h) Object.assign(h, r, { needs_rescore: true });
    else d.households.push({ id: uid(), status: "none", risk_score: 0, risk_level: "stable", risk_breakdown: [], ai_recommendation: null, created_at: nowISO(), needs_rescore: true, notes: "", ...r });
  }
  save();
}
function markRescore(rows) {
  const ids = new Set(rows.map((r) => r.household_id));
  db.households.forEach((h) => ids.has(h.id) && (h.needs_rescore = true));
}
export async function logUpload(meta) {
  const u = requireOfficer();
  load().uploads.unshift({ id: uid(), ...meta, uploader_name: actorName(u), created_at: nowISO() });
  save();
}
export async function listUploads() {
  requireOfficer();
  return structuredClone(load().uploads.slice(0, 20));
}

// ---------------------------------------------------------------------
// 복지 서비스
// ---------------------------------------------------------------------
export async function listServices() {
  requireOfficer();
  return structuredClone(load().services);
}
export async function saveService(s) {
  requireOfficer();
  const d = load();
  const i = d.services.findIndex((x) => x.id === s.id);
  if (i >= 0) d.services[i] = { ...d.services[i], ...s };
  else d.services.push({ active: true, ...s });
  save();
}
export async function deleteService(id) {
  requireOfficer();
  const d = load();
  d.services = d.services.filter((s) => s.id !== id);
  save();
}

// ---------------------------------------------------------------------
// 사용자(프로필)
// ---------------------------------------------------------------------
export async function listProfiles() {
  requireOfficer();
  return structuredClone(load().profiles);
}
export async function updateProfile(id, patch) {
  requireOfficer();
  const p = load().profiles.find((x) => x.id === id);
  Object.assign(p, patch);
  save();
}

// ---------------------------------------------------------------------
// 관찰자
// ---------------------------------------------------------------------
function maskName(name) {
  const n = name.replace(/\(.*\)/, "");
  return n[0] + "*" + (n[2] || "");
}
function areaHint(address, dong) {
  const m = (address || "").match(/[가-힣0-9]+(로|길)[0-9]*길?/);
  return (m ? m[0] : dong) + " 일대";
}
export async function listAreaHouseholds() {
  const u = me();
  if (!u || u.role === "pending") return [];
  const d = load();
  return d.households
    .filter((h) => u.role === "officer" || u.dongs.includes(h.dong))
    .map((h) => ({
      id: h.id, code: h.code, masked_name: maskName(h.name), dong: h.dong, area_hint: areaHint(h.address, h.dong),
      last_observed_at: d.observations.filter((o) => o.household_id === h.id).map((o) => o.created_at).sort().pop() || null,
    }))
    .sort((a, b) => (a.dong + a.code < b.dong + b.code ? -1 : 1));
}

export async function submitObservation({ household_id, checks, memo }) {
  const u = me();
  const d = load();
  const h = d.households.find((x) => x.id === household_id);
  if (!u || !h || !(u.role === "officer" || (u.role === "observer" && u.dongs.includes(h.dong))))
    throw new Error("이 가구에 관찰 메모를 남길 권한이 없습니다.");
  const a = fallbackAnalyzeObservation(checks, memo);
  d.observations.push({
    id: uid(), household_id, observer_id: u.id, observer_label: actorName(u), checks, memo,
    signals: a.signals, severity: a.severity, summary: a.summary, ai_source: "rules", created_at: nowISO(),
  });
  applyRisk(h);
  save();
  return { ...a, ai_source: "rules" };
}

export async function listMyObservations() {
  const u = me();
  if (!u) return [];
  return structuredClone(load().observations.filter((o) => o.observer_id === u.id).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)));
}

// ---------------------------------------------------------------------
// AI (데모 모드는 항상 규칙 기반)
// ---------------------------------------------------------------------
export async function aiStatus() {
  return { ai_enabled: false, model: null, note: "데모 모드에서는 AI 대신 규칙 기반으로 동작합니다." };
}
export async function aiRecommend(householdId) {
  requireOfficer();
  const d = load();
  const h = d.households.find((x) => x.id === householdId);
  const facts = buildFacts(h, {
    arrears: d.arrears.filter((a) => a.household_id === householdId),
    observations: d.observations.filter((o) => o.household_id === householdId),
    linkedServiceIds: d.events.filter((e) => e.household_id === householdId && e.type === "service_linked").map((e) => e.payload.service_id),
  });
  const out = { ...fallbackRecommend(facts, d.services), source: "rules", model: null, created_at: nowISO() };
  h.ai_recommendation = out;
  save();
  return out;
}
export async function aiSummarizeVisit(householdId, note) {
  requireOfficer();
  const h = load().households.find((x) => x.id === householdId);
  const facts = { code: h.code, dong: h.dong, age: h.birth_year ? new Date().getFullYear() - h.birth_year : null };
  const { redact } = await import("../supabase/functions/_shared/ai-core.js");
  return { ...fallbackSummarizeVisit(redact(note, h), facts), source: "rules" };
}
