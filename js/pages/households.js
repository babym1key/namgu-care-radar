// 위험 가구 목록: 점수순 정렬, 동·단계·상태 필터, 주요 신호 표시
import { api } from "../api.js";
import { initPage } from "../layout.js";
import { $, $$, esc, levelBadge, statusBadge, timeAgo, ageOf, qsParam, STATUS_LABEL } from "../util.js";
import { DONG_NAMES } from "../dongs.js";
import { openHouseholdForm } from "../household-form.js";

await initPage({ need: "officer", active: "households" });
await api.rescore().catch(() => {});
const app = $("#app");

const DAY = 864e5;
let households = await api.listHouseholds();
const recentUp = new Set(
  (await api.listRecentEvents(new Date(Date.now() - 7 * DAY).toISOString(), 500))
    .filter((e) => e.type === "risk_up")
    .map((e) => e.household_id)
);

// 필터 상태 (주소창 값으로 시작)
const state = {
  level: qsParam("level") || "risky", // risky = 관찰 이상
  dong: qsParam("dong") || "",
  status: "",
  q: "",
  onlyNew: qsParam("new") === "1",
  sort: "score",
  dir: -1,
};

const LEVEL_TABS = [
  ["risky", "관찰 이상"],
  ["high", "고위험"],
  ["caution", "주의"],
  ["watch", "관찰"],
  ["stable", "안정"],
  ["all", "전체"],
];

app.innerHTML = `
  <div class="page-head">
    <div><h1>위험 가구 목록</h1><p>위험 점수가 높은 순서입니다. 가구를 누르면 상세 화면으로 이동합니다.</p></div>
    <button class="btn" id="add">+ 가구 등록</button>
  </div>
  <div class="card">
    <div class="filters">
      <div class="seg" id="level-seg">${LEVEL_TABS.map(([k, l]) => `<button data-k="${k}">${l}</button>`).join("")}</div>
      <select id="dong" aria-label="동 선택"><option value="">모든 동</option>${DONG_NAMES.map((d) => `<option>${d}</option>`).join("")}</select>
      <select id="status" aria-label="조치 상태"><option value="">모든 상태</option>${Object.entries(STATUS_LABEL).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
      <input id="q" type="search" placeholder="이름·코드 검색" aria-label="검색" />
      <label class="row" style="font-weight:600;margin:0"><input type="checkbox" id="only-new" /> 신규 위험(7일)만</label>
    </div>
    <p class="muted" id="count" style="margin:4px 0 8px"></p>
    <div class="table-wrap">
      <table class="responsive">
        <thead><tr>
          <th class="sortable" data-sort="score">위험 점수 ▾</th>
          <th class="sortable" data-sort="code">가구</th>
          <th class="sortable" data-sort="dong">동</th>
          <th>주요 신호</th>
          <th>상태</th>
          <th class="sortable" data-sort="updated">점수 갱신</th>
        </tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
  </div>`;

$("#dong").value = state.dong;
$("#only-new").checked = state.onlyNew;

const COLORS = { high: "var(--high)", caution: "var(--caution)", watch: "#c9a400", stable: "var(--stable)" };

function render() {
  $$("#level-seg button").forEach((b) => b.classList.toggle("on", b.dataset.k === state.level));
  const q = state.q.trim();
  let rows = households.filter((h) => {
    if (state.level === "risky" && h.risk_level === "stable") return false;
    if (!["risky", "all"].includes(state.level) && h.risk_level !== state.level) return false;
    if (state.dong && h.dong !== state.dong) return false;
    if (state.status && h.status !== state.status) return false;
    if (state.onlyNew && !recentUp.has(h.id)) return false;
    if (q && !(h.name.includes(q) || h.code.toLowerCase().includes(q.toLowerCase()))) return false;
    return true;
  });
  const key = {
    score: (h) => h.risk_score,
    code: (h) => h.code,
    dong: (h) => h.dong,
    updated: (h) => h.risk_updated_at || "",
  }[state.sort];
  rows.sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * state.dir);

  $("#count").textContent = `${rows.length}가구`;
  $("#rows").innerHTML = rows.length
    ? rows.map((h) => `
      <tr class="clickable" data-id="${h.id}">
        <td data-label="위험">${levelBadge(h.risk_level, h.risk_score)}
          <div class="mini-bar"><span style="width:${h.risk_score}%;background:${COLORS[h.risk_level]}"></span></div></td>
        <td data-label="가구"><a href="household.html?id=${h.id}"><b>${esc(h.code)}</b> ${esc(h.name)}</a>
          <div class="muted" style="font-size:12px">${h.gender || ""} ${ageOf(h.birth_year) ? "만 " + ageOf(h.birth_year) + "세" : ""}${recentUp.has(h.id) ? ' · <b style="color:var(--high)">신규 위험</b>' : ""}</div></td>
        <td data-label="동">${esc(h.dong)}</td>
        <td data-label="주요 신호">${(h.risk_breakdown || []).slice(0, 3).map((b) => `<span class="chip" title="${esc(b.detail)}">${esc(b.label)} <b>+${b.points}</b></span>`).join("") || '<span class="muted">-</span>'}</td>
        <td data-label="상태">${statusBadge(h.status)}</td>
        <td data-label="갱신" class="muted">${timeAgo(h.risk_updated_at)}</td>
      </tr>`).join("")
    : `<tr><td colspan="6" class="empty">조건에 맞는 가구가 없습니다.</td></tr>`;

  $$("th.sortable").forEach((th) => {
    const base = th.textContent.replace(/ [▾▴]$/, "");
    th.textContent = base + (th.dataset.sort === state.sort ? (state.dir < 0 ? " ▾" : " ▴") : "");
  });
}

$("#level-seg").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b) { state.level = b.dataset.k; render(); }
});
$("#dong").addEventListener("change", (e) => { state.dong = e.target.value; render(); });
$("#status").addEventListener("change", (e) => { state.status = e.target.value; render(); });
$("#q").addEventListener("input", (e) => { state.q = e.target.value; render(); });
$("#only-new").addEventListener("change", (e) => { state.onlyNew = e.target.checked; render(); });
$$("th.sortable").forEach((th) =>
  th.addEventListener("click", () => {
    if (state.sort === th.dataset.sort) state.dir *= -1;
    else { state.sort = th.dataset.sort; state.dir = th.dataset.sort === "score" || th.dataset.sort === "updated" ? -1 : 1; }
    render();
  })
);
$("#rows").addEventListener("click", (e) => {
  const tr = e.target.closest("tr[data-id]");
  if (tr && !e.target.closest("a")) location.href = "household.html?id=" + tr.dataset.id;
});
$("#add").addEventListener("click", async () => {
  const id = await openHouseholdForm();
  if (id) location.href = "household.html?id=" + id;
});

render();
