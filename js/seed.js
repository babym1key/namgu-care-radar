// =====================================================================
// 예시(가상) 데이터 생성기
// ---------------------------------------------------------------------
// - 이름·주소·전화번호는 모두 가짜입니다. 이름 뒤에 "(가상)"을 붙였고,
//   전화번호는 010-0000-xxxx 형식이라 실제 번호가 아닙니다.
// - 날짜는 "며칠 전 / 몇 달 전" 상대값으로 만들고 materialize() 에서
//   실제 날짜로 바꿉니다. 그래서 언제 실행해도 '최근' 데이터처럼 보입니다.
// - 데모 모드(브라우저 저장)와 supabase/seed.sql 생성 스크립트가 함께 씁니다.
// =====================================================================
import { DONG_NAMES } from "./dongs.js";
import { SERVICES } from "./services-catalog.js";
import { fallbackAnalyzeObservation } from "../supabase/functions/_shared/ai-core.js";

// 항상 같은 결과를 내는 난수 (시드 고정)
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SURNAMES = ["김", "이", "박", "최", "정", "강", "조", "윤", "장", "임", "한", "오", "서", "신", "권", "황", "안", "송", "류", "홍"];
const GIVEN = ["가온", "다온", "나래", "한결", "별하", "하람", "새롬", "이든", "도담", "라온", "슬기", "보람", "누리", "아름", "해솔", "미르", "단비", "초롱", "여울", "가람", "시온", "온유", "은솔", "윤슬", "하늬", "다솜", "예솔", "소담", "늘봄", "바다"];
const ROADS = {
  이천동: ["이천로", "대봉로"],
  봉덕1동: ["봉덕로", "중앙대로"],
  봉덕2동: ["봉덕로", "효성로"],
  봉덕3동: ["효성로", "용두길"],
  대명1동: ["대명로", "명덕로"],
  대명2동: ["대명로", "성당로"],
  대명3동: ["현충로", "대명로"],
  대명4동: ["대명로", "명덕로"],
  대명5동: ["현충로", "대명로"],
  대명6동: ["앞산순환로", "현충로"],
  대명9동: ["대명남로", "앞산순환로"],
  대명10동: ["대명남로", "성당로"],
  대명11동: ["대명남로", "대명로"],
};
const OBSERVERS = ["통장", "우유 배달원", "택배 기사", "동네 슈퍼 사장님", "편의점 점주", "반찬가게 사장님"];

// 위험 유형별 관찰 메모 예시
const MEMOS = {
  high: [
    { checks: ["mail_piled", "not_seen"], memo: "현관 앞에 우유가 5개째 쌓여 있어요. 며칠째 인기척이 없습니다." },
    { checks: ["mail_piled", "no_contact"], memo: "택배 상자가 일주일 넘게 문 앞에 그대로 있음. 전화도 안 받으심." },
    { checks: ["no_contact"], memo: "어제 문 두드렸는데 대답이 없고 안에서 이상한 냄새가 남." },
    { checks: ["health"], memo: "요즘 다리를 절뚝거리며 다니시고 많이 야위셨어요. 끼니를 굶는다고 하심." },
    { checks: [], memo: "술 냄새가 나고 혼자 우시는 걸 봤어요. 살기 싫다고 하셨음." },
  ],
  caution: [
    { checks: ["not_seen"], memo: "최근 2주 동안 가게에 한 번도 안 오셨어요. 평소엔 매일 오시던 분." },
    { checks: ["health"], memo: "기침을 심하게 하시고 병원은 안 가셨다고 함." },
    { checks: ["mail_piled"], memo: "고지서가 우편함에 꽉 차 있어요." },
    { checks: ["no_contact"], memo: "전화를 두 번 했는데 안 받으셨어요." },
    { checks: [], memo: "집 앞에 쓰레기가 많이 쌓여 있고 겨울인데 난방을 안 하시는 것 같음." },
  ],
  watch: [
    { checks: [], memo: "오랜만에 뵈었는데 기운이 없어 보이셨어요. 의욕이 없다고 하심." },
    { checks: [], memo: "요즘 외롭다고 자주 말씀하심." },
    { checks: [], memo: "월세가 밀려서 걱정이라고 하셨어요." },
  ],
};

const VISIT_NOTES = [
  "방문하니 거실이 춥고 전기장판만 쓰고 계심. 무릎 통증으로 외출이 어렵다고 함. 기초연금 외 소득 없음. 노인맞춤돌봄 신청 안내했고 다음 주 재방문 예정.",
  "본인 면담. 3개월 전 일용직 일이 끊겨 공과금이 밀림. 식사는 하루 한 끼. 긴급복지 생계지원 신청서 작성 도움, 서류 보완 후 접수 예정.",
  "이웃 통장과 동행 방문. 음주 흔적 많고 우울감 호소. 정신건강복지센터 상담 연계 동의 받음.",
];

/** 상대 날짜로 된 예시 데이터 생성 */
export function generateSeed(seedNo = 20261209) {
  const rnd = mulberry32(seedNo);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const between = (a, b) => a + rnd() * (b - a);
  const int = (a, b) => Math.floor(between(a, b + 1));
  const uuid = () =>
    "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.floor(rnd() * 16);
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });

  // 유형 배분: 고위험 8, 주의 12, 관찰 15, 안정 15 = 50가구
  const kinds = [
    ...Array(8).fill("high"),
    ...Array(12).fill("caution"),
    ...Array(15).fill("watch"),
    ...Array(15).fill("stable"),
  ];
  const households = [];
  const readings = [];
  const arrears = [];
  const observations = [];
  const events = [];
  const usedNames = new Set();
  const thisYear = 2026;

  kinds.forEach((kind, i) => {
    const id = uuid();
    const dong = DONG_NAMES[i % DONG_NAMES.length];
    let name;
    do name = pick(SURNAMES) + pick(GIVEN); while (usedNames.has(name));
    usedNames.add(name);
    const age = kind === "high" ? int(70, 88) : kind === "caution" ? int(58, 85) : int(45, 84);
    const road = pick(ROADS[dong]);
    const h = {
      id,
      code: "NG-" + String(1001 + i),
      name: name + "(가상)",
      birth_year: thisYear - age,
      gender: rnd() < 0.55 ? "여" : "남",
      dong,
      address: `대구 남구 ${road}${int(1, 40)}길 ${int(2, 60)}${rnd() < 0.4 ? ", " + int(1, 3) + "층" : ""}`,
      phone: `010-0000-${String(int(0, 9999)).padStart(4, "0")}`,
      notes: kind === "high" ? "가족 연락 단절" : rnd() < 0.3 ? "자녀 타지 거주" : "",
      status: "none",
      created_days_ago: int(60, 400),
      kind, // 예시 데이터 설계용(화면에는 쓰지 않음)
    };
    households.push(h);

    // --- 6개월 사용량 (months_ago 1 = 지난달 = 최신) ---
    const baseE = between(130, 260);
    const baseW = between(5, 10);
    // 관찰 단계 가구는 신호 1~2개만 갖도록 (전기 급감 또는 체납+관찰)
    const watchUsage = kind === "watch" && i % 2 === 0;
    const dropE = kind === "high" ? between(0.5, 0.68) : kind === "caution" ? between(0.32, 0.48) : watchUsage ? between(0.31, 0.42) : between(-0.08, 0.08);
    const dropW = kind === "high" ? between(0.4, 0.62) : kind === "caution" ? between(0.3, 0.45) : between(-0.08, 0.1);
    for (let m = 6; m >= 1; m--) {
      const season = 1 + (m <= 2 ? 0.08 : 0); // 겨울 진입 소폭 증가
      const latest = m === 1;
      readings.push({
        household_id: id,
        months_ago: m,
        electricity_kwh: Math.round(baseE * season * (latest ? 1 - dropE : between(0.93, 1.07))),
        water_m3: Math.round(baseW * (latest ? 1 - dropW : between(0.9, 1.1)) * 10) / 10,
      });
    }

    // --- 체납 ---
    const addArrear = (item, months, unit) =>
      arrears.push({ household_id: id, item, months, amount: months * unit, days_ago: int(3, 20) });
    if (kind === "high") {
      addArrear("전기", int(2, 3), int(30, 60) * 1000);
      addArrear(pick(["수도", "가스", "건강보험"]), int(1, 3), int(20, 50) * 1000);
    } else if (kind === "caution") {
      addArrear(pick(["전기", "가스", "통신"]), int(1, 2), int(25, 55) * 1000);
    } else if (kind === "watch" && !watchUsage) {
      addArrear(pick(["건강보험", "통신", "수도"]), int(2, 3), int(15, 40) * 1000);
    }

    // --- 관찰 메모 ---
    const addObs = (tpl, daysAgo) => {
      const a = fallbackAnalyzeObservation(tpl.checks, tpl.memo);
      observations.push({
        id: uuid(),
        household_id: id,
        observer_label: `${pick(OBSERVERS)} (${dong})`,
        checks: tpl.checks,
        memo: tpl.memo,
        signals: a.signals,
        severity: a.severity,
        summary: a.summary,
        ai_source: "rules",
        days_ago: daysAgo,
      });
    };
    if (kind === "high") {
      addObs(MEMOS.high[i % MEMOS.high.length], between(0.2, 4));
      if (rnd() < 0.6) addObs(pick(MEMOS.caution), between(6, 13));
    } else if (kind === "caution") {
      addObs(MEMOS.caution[i % MEMOS.caution.length], between(2, 12));
    } else if (kind === "watch" && !watchUsage) {
      addObs(pick(MEMOS.watch), between(3, 12));
    }

    // --- 처리 이력 ---
    const ev = (type, daysAgo, note = "", payload = {}) =>
      events.push({ id: uuid(), household_id: id, type, note, payload, actor_name: "대명3동 맞춤형복지팀(예시)", days_ago: daysAgo });
    if (kind === "high") {
      if (i % 2 === 0) ev("risk_up", between(0.3, 5), "", { from: "caution", to: "high" });
      if (i % 3 === 0) { ev("visit_planned", between(0.1, 2), "이번 주 방문 예정"); h.status = "visit_planned"; }
    }
    if (kind === "caution") {
      if (i % 4 === 0) ev("risk_up", between(1, 6), "", { from: "watch", to: "caution" });
      if (i % 3 === 1) {
        const note = VISIT_NOTES[i % VISIT_NOTES.length];
        ev("visit_done", between(8, 30), note, { summary: null });
        h.status = "visited";
      }
    }
  });

  // 이번 달 서비스 연결 예시 (오늘 처리한 것으로)
  const svcPick = ["svc-senior-care", "svc-emergency-living", "svc-emergency-safety", "svc-mental-health"];
  households.filter((h) => h.kind === "caution").slice(0, 4).forEach((h, k) => {
    const svc = SERVICES.find((s) => s.id === svcPick[k]);
    events.push({ id: uuid(), household_id: h.id, type: "service_linked", note: `${svc.name} 연결`, payload: { service_id: svc.id, service_name: svc.name }, actor_name: "대명3동 맞춤형복지팀(예시)", days_ago: 0.05 + k * 0.02 });
    h.status = "linked";
  });

  return { households, readings, arrears, observations, events, services: SERVICES };
}

// 날짜 도우미
const DAY = 24 * 60 * 60 * 1000;
export function daysAgoISO(now, d) {
  return new Date(now.getTime() - d * DAY).toISOString();
}
export function monthsAgoDate(now, m) {
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - m, 1));
  return d.toISOString().slice(0, 10); // 'YYYY-MM-01'
}

/** 상대 날짜 → 실제 날짜로 변환 (데모 모드용) */
export function materialize(seed, now = new Date()) {
  return {
    households: seed.households.map(({ kind, created_days_ago, ...h }) => ({
      ...h,
      created_at: daysAgoISO(now, created_days_ago),
      risk_score: 0,
      risk_level: "stable",
      risk_breakdown: [],
      risk_updated_at: null,
      needs_rescore: true,
      ai_recommendation: null,
    })),
    readings: seed.readings.map(({ months_ago, ...r }) => ({ ...r, month: monthsAgoDate(now, months_ago) })),
    arrears: seed.arrears.map(({ days_ago, ...a }) => ({ ...a, as_of: daysAgoISO(now, days_ago).slice(0, 10) })),
    observations: seed.observations.map(({ days_ago, ...o }) => ({ ...o, observer_id: null, created_at: daysAgoISO(now, days_ago) })),
    events: seed.events.map(({ days_ago, ...e }) => ({ ...e, actor_id: null, created_at: daysAgoISO(now, days_ago) })),
    services: seed.services.map((s) => ({ ...s, active: true })),
  };
}
