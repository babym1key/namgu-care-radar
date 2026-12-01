// =====================================================================
// 위험 점수 계산 (규칙 기반, 설명 가능)
// ---------------------------------------------------------------------
// computeRisk() 는 "순수 함수"입니다. 같은 입력이면 항상 같은 결과가 나오고,
// 결과에 어떤 신호가 몇 점을 냈는지(breakdown)가 함께 들어 있습니다.
// 브라우저와 Edge Function 이 같은 파일을 import 합니다.
// =====================================================================
import { RISK_CONFIG as C, SIGNAL_TYPES } from "./risk-config.js";

const DAY = 24 * 60 * 60 * 1000;

/** 점수 → 단계 객체 {key,label,min} */
export function levelFor(score) {
  return C.levels.find((l) => score >= l.min) || C.levels[C.levels.length - 1];
}

/** 단계 key → 한글 이름 */
export function levelLabel(key) {
  const l = C.levels.find((x) => x.key === key);
  return l ? l.label : key;
}

/** 단계 순서 비교용 숫자 (높을수록 위험) */
export function levelRank(key) {
  const i = C.levels.findIndex((l) => l.key === key);
  return i < 0 ? 0 : C.levels.length - i;
}

function stepPoints(steps, drop) {
  for (const s of steps) if (drop >= s.minDrop) return s.points;
  return 0;
}

// 사용량 급감 계산: 최신 달 vs 직전 N개월 평균
function usageDrop(readings, field) {
  const rows = readings
    .filter((r) => r[field] !== null && r[field] !== undefined && r[field] !== "")
    .sort((a, b) => (a.month < b.month ? -1 : 1));
  if (rows.length < 3) return null; // 기준을 잡기에 데이터가 부족
  const latest = rows[rows.length - 1];
  const base = rows.slice(-1 - C.baselineMonths, -1);
  const baseline = base.reduce((s, r) => s + Number(r[field]), 0) / base.length;
  if (!(baseline > 0)) return null;
  const current = Number(latest[field]);
  return { baseline, current, drop: (baseline - current) / baseline, month: latest.month };
}

function fmtPct(x) {
  return Math.round(x * 100) + "%";
}

/**
 * 위험 점수 계산
 * @param {object} input
 *   household:    { birth_year }
 *   readings:     [{ month:'2026-11-01', electricity_kwh, water_m3 }]
 *   arrears:      [{ item:'전기', months:2, amount:54000 }]
 *   observations: [{ created_at, severity, signals:[{type,severity}] }]
 * @param {Date} now 기준 시각
 * @returns {{score:number, level:string, breakdown:Array<{key,label,points,detail}>}}
 */
export function computeRisk(input, now = new Date()) {
  const { household = {}, readings = [], arrears = [], observations = [] } = input;
  const items = [];

  // 1) 전기
  const el = usageDrop(readings, "electricity_kwh");
  if (el) {
    const p = stepPoints(C.electricity.steps, el.drop);
    if (p > 0)
      items.push({
        key: "electricity",
        label: C.electricity.label,
        points: p,
        detail: `기준 ${Math.round(el.baseline)}kWh → ${Math.round(el.current)}kWh (−${fmtPct(el.drop)})`,
      });
  }

  // 2) 수도
  const wa = usageDrop(readings, "water_m3");
  if (wa) {
    const p = stepPoints(C.water.steps, wa.drop);
    if (p > 0)
      items.push({
        key: "water",
        label: C.water.label,
        points: p,
        detail: `기준 ${wa.baseline.toFixed(1)}㎥ → ${wa.current.toFixed(1)}㎥ (−${fmtPct(wa.drop)})`,
      });
  }

  // 3) 체납
  const due = arrears.filter((a) => Number(a.months) > 0);
  if (due.length) {
    const totalMonths = due.reduce((s, a) => s + Number(a.months), 0);
    let p = totalMonths * C.arrears.perMonth + (due.length >= 2 ? C.arrears.multiItemBonus : 0);
    p = Math.min(p, C.arrears.max);
    items.push({
      key: "arrears",
      label: C.arrears.label,
      points: p,
      detail: due.map((a) => `${a.item} ${a.months}개월`).join(", "),
    });
  }

  // 4) 관찰 신호 (최근일수록 큰 비중)
  let obsPoints = 0;
  let obsCount = 0;
  let lastNoContact = null;
  for (const o of observations) {
    const days = (now - new Date(o.created_at)) / DAY;
    if (days < 0 || days > C.observation.windowDays) continue;
    const sev = Number(o.severity) || 0;
    const d = C.observation.decay.find((x) => days <= x.maxDays);
    if (sev > 0 && d) {
      obsPoints += (C.observation.severityPoints[sev] || 0) * d.factor;
      obsCount++;
    }
    const hasNoContact = (o.signals || []).some((s) => s.type === "no_contact");
    if (hasNoContact && days <= C.noContact.windowDays) {
      if (lastNoContact === null || days < lastNoContact) lastNoContact = days;
    }
  }
  if (obsPoints > 0) {
    items.push({
      key: "observation",
      label: C.observation.label,
      points: Math.min(Math.round(obsPoints), C.observation.max),
      detail: `최근 ${C.observation.windowDays}일 관찰 ${obsCount}건`,
    });
  }

  // 5) 연락 두절
  if (lastNoContact !== null) {
    items.push({
      key: "no_contact",
      label: C.noContact.label,
      points: C.noContact.points,
      detail: `${Math.max(0, Math.floor(lastNoContact))}일 전 '${SIGNAL_TYPES.no_contact.label}' 보고`,
    });
  }

  // 6) 고령
  if (household.birth_year) {
    const age = now.getFullYear() - Number(household.birth_year);
    if (age >= C.age.minAge)
      items.push({ key: "age", label: C.age.label, points: C.age.points, detail: `만 ${age}세 내외` });
  }

  items.sort((a, b) => b.points - a.points);
  const score = Math.min(100, items.reduce((s, i) => s + i.points, 0));
  return { score, level: levelFor(score).key, breakdown: items };
}
