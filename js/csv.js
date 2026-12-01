// CSV 읽기 + 양식 정의 + 검증
import { DONG_NAMES } from "./dongs.js";

// ---------------------------------------------------------------------
// 업로드 양식 정의 (열 이름은 한글, 엑셀에서 바로 작성 가능)
// ---------------------------------------------------------------------
export const ARREAR_ITEMS = ["전기", "수도", "가스", "건강보험", "통신"];

export const KINDS = {
  electricity: {
    label: "전기 사용량",
    desc: "한전 등에서 받은 월별 전기 사용량. 같은 가구·같은 달이 이미 있으면 새 값으로 바뀝니다.",
    columns: [
      { key: "code", header: "가구코드", required: true, type: "code" },
      { key: "month", header: "연월", required: true, type: "month", hint: "2026-11 형식" },
      { key: "electricity_kwh", header: "전기사용량_kWh", required: true, type: "number" },
    ],
    example: [["NG-1001", "2026-11", "182"], ["NG-1002", "2026-11", "95"]],
  },
  water: {
    label: "수도 사용량",
    desc: "상수도사업본부 등에서 받은 월별 수도 사용량(㎥).",
    columns: [
      { key: "code", header: "가구코드", required: true, type: "code" },
      { key: "month", header: "연월", required: true, type: "month", hint: "2026-11 형식" },
      { key: "water_m3", header: "수도사용량_m3", required: true, type: "number" },
    ],
    example: [["NG-1001", "2026-11", "7.5"], ["NG-1002", "2026-11", "3.1"]],
  },
  arrears: {
    label: "공과금 체납",
    desc: "항목별 현재 체납 상태. 체납이 해소되면 체납개월을 0으로 올리세요.",
    columns: [
      { key: "code", header: "가구코드", required: true, type: "code" },
      { key: "item", header: "항목", required: true, type: "enum", values: ARREAR_ITEMS },
      { key: "months", header: "체납개월", required: true, type: "int" },
      { key: "amount", header: "체납금액", required: false, type: "int", hint: "원 단위, 쉼표 없이" },
      { key: "as_of", header: "기준일", required: false, type: "date", hint: "2026-11-30 형식, 비우면 오늘" },
    ],
    example: [["NG-1001", "전기", "2", "84000", "2026-11-30"], ["NG-1001", "수도", "0", "0", "2026-11-30"]],
  },
  households: {
    label: "가구 명부",
    desc: "관리 대상 1인 가구 목록. 가구코드가 같으면 정보가 갱신됩니다.",
    columns: [
      { key: "code", header: "가구코드", required: true, type: "text" },
      { key: "name", header: "성명", required: true, type: "text" },
      { key: "birth_year", header: "출생연도", required: false, type: "int" },
      { key: "gender", header: "성별", required: false, type: "enum", values: ["여", "남"] },
      { key: "dong", header: "동", required: true, type: "enum", values: DONG_NAMES },
      { key: "address", header: "주소", required: false, type: "text" },
      { key: "phone", header: "연락처", required: false, type: "text" },
      { key: "notes", header: "비고", required: false, type: "text" },
    ],
    example: [["NG-2001", "홍길동(가상)", "1948", "남", "대명3동", "대구 남구 예시로1길 2", "010-0000-0000", ""]],
  },
};

/** 양식(헤더 + 예시) CSV 문자열 */
export function templateCsv(kind) {
  const k = KINDS[kind];
  return [k.columns.map((c) => c.header), ...k.example].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// ---------------------------------------------------------------------
// 파일 읽기: UTF-8 이 아니면 EUC-KR(엑셀 기본 저장 형식)로 다시 읽음
// ---------------------------------------------------------------------
export async function readFileText(file) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("euc-kr").decode(buf);
  }
}

/** CSV 문자열 → 2차원 배열 (따옴표·줄바꿈 처리) */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// ---------------------------------------------------------------------
// 검증
// ---------------------------------------------------------------------
function normMonth(v) {
  const m = String(v).trim().match(/^(\d{4})[-./년\s]*(\d{1,2})월?$/) || String(v).trim().match(/^(\d{4})(\d{2})$/);
  if (!m) return null;
  const mm = Number(m[2]);
  if (mm < 1 || mm > 12) return null;
  return `${m[1]}-${String(mm).padStart(2, "0")}-01`;
}
function normDate(v) {
  const m = String(v).trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getMonth() !== Number(m[2]) - 1) return null;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

/**
 * @param {string} kind KINDS 의 키
 * @param {string[][]} table parseCsv 결과
 * @param {Map<string,string>} codeToId 가구코드 → 가구 id
 * @returns {{rows:object[], errors:{line,column,value,message}[], total:number, headerError?:string}}
 */
export function validate(kind, table, codeToId) {
  const spec = KINDS[kind];
  if (!table.length) return { rows: [], errors: [], total: 0, headerError: "빈 파일입니다." };
  const header = table[0].map((h) => h.trim());
  const idx = {};
  const missing = [];
  for (const c of spec.columns) {
    const i = header.indexOf(c.header);
    if (i < 0 && c.required) missing.push(c.header);
    idx[c.key] = i;
  }
  if (missing.length)
    return { rows: [], errors: [], total: table.length - 1, headerError: `필수 열이 없습니다: ${missing.join(", ")} (첫 줄 제목이 양식과 같아야 합니다)` };

  const rows = [], errors = [], seen = new Set();
  table.slice(1).forEach((r, n) => {
    const line = n + 2; // 엑셀 행 번호 (제목이 1행)
    const out = {};
    let bad = false;
    for (const c of spec.columns) {
      const raw = idx[c.key] >= 0 ? (r[idx[c.key]] ?? "").trim() : "";
      const err = (message) => { errors.push({ line, column: c.header, value: raw, message }); bad = true; };
      if (raw === "") {
        if (c.required) err("값이 비어 있습니다");
        continue;
      }
      if (c.type === "code") {
        if (!codeToId.has(raw)) err("등록되지 않은 가구코드입니다 (가구 명부 먼저 등록)");
        else out.household_id = codeToId.get(raw);
      } else if (c.type === "month") {
        const m = normMonth(raw);
        m ? (out.month = m) : err("연월 형식이 아닙니다 (예: 2026-11)");
      } else if (c.type === "date") {
        const d = normDate(raw);
        d ? (out[c.key] = d) : err("날짜 형식이 아닙니다 (예: 2026-11-30)");
      } else if (c.type === "number" || c.type === "int") {
        const num = Number(raw.replace(/,/g, ""));
        if (!Number.isFinite(num) || num < 0) err("0 이상의 숫자여야 합니다");
        else if (c.type === "int" && !Number.isInteger(num)) err("정수여야 합니다");
        else if (c.key === "electricity_kwh" && num > 5000) err("1인 가구 월 사용량으로 너무 큽니다 (단위 확인)");
        else if (c.key === "water_m3" && num > 200) err("1인 가구 월 사용량으로 너무 큽니다 (단위 확인)");
        else if (c.key === "birth_year" && (num < 1900 || num > new Date().getFullYear())) err("출생연도가 올바르지 않습니다");
        else out[c.key] = num;
      } else if (c.type === "enum") {
        c.values.includes(raw) ? (out[c.key] = raw) : err(`다음 중 하나여야 합니다: ${c.values.join(", ")}`);
      } else {
        out[c.key] = raw;
      }
    }
    if (bad) return;
    // 같은 파일 안 중복 확인
    const dupKey = kind === "arrears" ? out.household_id + out.item : kind === "households" ? out.code : out.household_id + out.month;
    if (seen.has(dupKey)) { errors.push({ line, column: "-", value: "", message: "파일 안에 같은 가구·기간 행이 중복됩니다" }); return; }
    seen.add(dupKey);
    if (kind === "arrears") {
      out.amount ??= 0;
      out.as_of ??= new Date().toISOString().slice(0, 10);
    }
    rows.push(out);
  });
  return { rows, errors, total: table.length - 1 };
}
