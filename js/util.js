// 화면 공통 도우미 함수
import { levelLabel } from "../supabase/functions/_shared/risk.js";
import { SIGNAL_TYPES } from "../supabase/functions/_shared/risk-config.js";

/** querySelector 줄임말 */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** HTML 특수문자 이스케이프 (사용자 입력을 화면에 넣을 때 꼭 사용) */
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** 템플릿 문자열로 요소 만들기 */
export function html(str) {
  const t = document.createElement("template");
  t.innerHTML = str.trim();
  return t.content.firstElementChild;
}

export function qsParam(name) {
  return new URLSearchParams(location.search).get(name);
}

// --- 날짜 ---
export function fmtDate(iso, withTime = false) {
  if (!iso) return "-";
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  const s = `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
  return withTime ? `${s} ${p(d.getHours())}:${p(d.getMinutes())}` : s;
}
export function timeAgo(iso) {
  if (!iso) return "-";
  const diff = (Date.now() - new Date(iso)) / 1000;
  if (diff < 60) return "방금";
  if (diff < 3600) return Math.floor(diff / 60) + "분 전";
  if (diff < 86400) return Math.floor(diff / 3600) + "시간 전";
  if (diff < 86400 * 30) return Math.floor(diff / 86400) + "일 전";
  return fmtDate(iso);
}
export function monthLabel(month) {
  // '2026-11-01' → '11월'
  return Number(String(month).slice(5, 7)) + "월";
}
export function ageOf(birthYear) {
  return birthYear ? new Date().getFullYear() - Number(birthYear) : null;
}

// --- 위험 단계 / 상태 표시 ---
export function levelBadge(level, score) {
  const s = score !== undefined && score !== null ? ` ${score}` : "";
  return `<span class="badge lv-${esc(level)}">${esc(levelLabel(level))}${s}</span>`;
}
export const STATUS_LABEL = {
  none: "미조치",
  visit_planned: "방문 예정",
  visited: "방문 완료",
  linked: "서비스 연결",
};
export function statusBadge(status) {
  return `<span class="badge st-${esc(status)}">${esc(STATUS_LABEL[status] || status)}</span>`;
}
export const EVENT_LABEL = {
  visit_planned: "방문 예정 등록",
  visit_done: "방문 완료 · 상담기록",
  service_linked: "서비스 연결 완료",
  risk_up: "위험 단계 상승",
  risk_down: "위험 단계 하락",
  memo: "메모",
  edit: "정보 수정",
  observation: "관찰 메모",
};
export function signalLabel(type) {
  return SIGNAL_TYPES[type]?.label || type;
}
export const SEVERITY_LABEL = { 0: "없음", 1: "낮음", 2: "보통", 3: "높음" };

// --- 알림 토스트 ---
export function toast(msg, kind = "ok") {
  let box = $("#toast-box");
  if (!box) {
    box = html(`<div id="toast-box" aria-live="polite"></div>`);
    document.body.append(box);
  }
  const t = html(`<div class="toast toast-${kind}">${esc(msg)}</div>`);
  box.append(t);
  setTimeout(() => t.remove(), 3500);
}

/** 버튼을 눌렀을 때 처리 중 표시 + 오류 알림 */
export async function withBusy(btn, fn) {
  btn ||= { textContent: "" }; // 버튼 없이 호출돼도 동작
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = "처리 중…";
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    toast(e.message || "오류가 발생했습니다.", "err");
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

/** 파일 다운로드 (엑셀에서 한글이 깨지지 않도록 BOM 포함) */
export function downloadText(filename, text) {
  const blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
