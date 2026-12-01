// 예시 데이터를 supabase/seed.sql 로 만드는 스크립트
// 사용법:  node scripts/build-seed-sql.mjs
// (만들어진 seed.sql 은 저장소에 포함되어 있으므로 보통은 다시 실행할 필요 없습니다)
// 날짜는 now() 기준 상대값으로 들어가서, 언제 실행해도 최근 데이터처럼 보입니다.
import { writeFileSync } from "node:fs";
import { generateSeed, materialize } from "../js/seed.js";
import { computeRisk } from "../supabase/functions/_shared/risk.js";

const seed = generateSeed();
const now = new Date();
const mat = materialize(seed, now);

const q = (v) => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (Array.isArray(v) && v.every((x) => typeof x === "string"))
    return v.length ? "array[" + v.map(q).join(",") + "]::text[]" : "'{}'::text[]";
  if (typeof v === "object") return q(JSON.stringify(v)) + "::jsonb";
  return "'" + String(v).replace(/'/g, "''") + "'";
};
// jsonb 값은 항상 jb() 로 (빈 배열이 text[] 로 오해되지 않도록)
const jb = (v) => "'" + JSON.stringify(v).replace(/'/g, "''") + "'::jsonb";
const ago = (d) => `now() - interval '${(d * 24 * 60).toFixed(0)} minutes'`;
const monthAgo = (m) => `(date_trunc('month', now()) - interval '${m} month')::date`;

const out = [];
out.push("-- 자동 생성 파일: node scripts/build-seed-sql.mjs");
out.push("-- 모든 사람·주소·전화번호는 가상입니다. (이름 뒤 '(가상)', 전화 010-0000-xxxx)");
out.push("-- 다시 넣고 싶으면 아래 delete 문이 기존 예시 데이터를 지웁니다.");
out.push("begin;");
out.push("delete from public.households where name like '%(가상)';");
out.push("delete from public.welfare_services;");

for (const s of seed.services) {
  out.push(
    `insert into public.welfare_services (id,name,provider,category,target,eligibility,support,contact,tags,min_age) values (` +
      [s.id, s.name, s.provider, s.category, s.target, s.eligibility, s.support, s.contact, s.tags, s.min_age].map(q).join(",") +
      `);`
  );
}

for (const h of seed.households) {
  const m = mat.households.find((x) => x.id === h.id);
  const r = computeRisk(
    {
      household: m,
      readings: mat.readings.filter((x) => x.household_id === h.id),
      arrears: mat.arrears.filter((x) => x.household_id === h.id),
      observations: mat.observations.filter((x) => x.household_id === h.id),
    },
    now
  );
  out.push(
    `insert into public.households (id,code,name,birth_year,gender,dong,address,phone,notes,status,risk_score,risk_level,risk_breakdown,risk_updated_at,needs_rescore,created_at) values (` +
      [h.id, h.code, h.name, h.birth_year, h.gender, h.dong, h.address, h.phone, h.notes, h.status, r.score, r.level].map(q).join(",") + "," + jb(r.breakdown) +
      `,now(),false,${ago(h.created_days_ago)});`
  );
}
for (const r of seed.readings) {
  out.push(`insert into public.usage_readings values (${q(r.household_id)},${monthAgo(r.months_ago)},${r.electricity_kwh},${r.water_m3});`);
}
for (const a of seed.arrears) {
  out.push(`insert into public.arrears values (${q(a.household_id)},${q(a.item)},${a.months},${a.amount},(${ago(a.days_ago)})::date);`);
}
for (const o of seed.observations) {
  out.push(
    `insert into public.observations (id,household_id,observer_id,observer_label,checks,memo,signals,severity,summary,ai_source,created_at) values (` +
      [o.id, o.household_id, null, o.observer_label, o.checks, o.memo, jb(o.signals), o.severity, o.summary, o.ai_source].map((v, i) => (i === 6 ? v : q(v))).join(",") +
      `,${ago(o.days_ago)});`
  );
}
for (const e of seed.events) {
  out.push(
    `insert into public.household_events (id,household_id,type,note,payload,actor_id,actor_name,created_at) values (` +
      [e.id, e.household_id, e.type, e.note, jb(e.payload), null, e.actor_name].map((v, i) => (i === 4 ? v : q(v))).join(",") +
      `,${ago(e.days_ago)});`
  );
}
out.push("commit;");

writeFileSync(new URL("../supabase/seed.sql", import.meta.url), out.join("\n") + "\n");
console.log("supabase/seed.sql 생성 완료:", seed.households.length, "가구");
