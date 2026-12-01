// 대시보드: KPI + 동별 위험 지도 + 최근 알림 + 우선 확인 가구
import { api } from "../api.js";
import { initPage } from "../layout.js";
import { $, esc, levelBadge, statusBadge, timeAgo, signalLabel, SEVERITY_LABEL } from "../util.js";
import { DONGS, NAMGU_CENTER } from "../dongs.js";
import { levelLabel } from "../../supabase/functions/_shared/risk.js";

await initPage({ need: "officer", active: "dashboard" });
const app = $("#app");

// 새 관찰·데이터로 '재계산 필요' 표시된 가구 점수부터 갱신
await api.rescore().catch((e) => console.warn("재계산 실패", e));

const DAY = 864e5;
const now = new Date();
const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
const since = new Date(Math.min(monthStart.getTime(), now.getTime() - 30 * DAY)).toISOString();

const [households, events, observations] = await Promise.all([
  api.listHouseholds(),
  api.listRecentEvents(since, 500),
  api.listRecentObservations(new Date(now - 14 * DAY).toISOString(), 100),
]);
const byId = Object.fromEntries(households.map((h) => [h.id, h]));

// ---------- KPI ----------
const count = (lv) => households.filter((h) => h.risk_level === lv).length;
const newRisk = new Set(
  events
    .filter((e) => e.type === "risk_up" && new Date(e.created_at) >= now - 7 * DAY && ["high", "caution"].includes(e.payload?.to))
    .map((e) => e.household_id)
    .filter((id) => byId[id] && ["high", "caution"].includes(byId[id].risk_level))
).size;
const linkedThisMonth = events.filter((e) => e.type === "service_linked" && new Date(e.created_at) >= monthStart).length;

app.innerHTML = `
  <div class="page-head">
    <div>
      <h1>대시보드</h1>
      <p>대구 남구 1인 가구 ${households.length}곳 · ${now.toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" })} 기준</p>
    </div>
    <a class="btn btn-ghost" href="households.html">위험 가구 전체 보기 →</a>
  </div>

  <section class="kpis" aria-label="주요 지표">
    <a class="kpi k-new" href="households.html?new=1" style="color:inherit;text-decoration:none">
      <div class="label">신규 위험 (7일)</div><div class="value">${newRisk}</div><div class="sub">주의 이상으로 새로 올라온 가구</div>
    </a>
    <a class="kpi k-high" href="households.html?level=high" style="color:inherit;text-decoration:none">
      <div class="label">고위험</div><div class="value">${count("high")}</div><div class="sub">60점 이상</div>
    </a>
    <a class="kpi k-caution" href="households.html?level=caution" style="color:inherit;text-decoration:none">
      <div class="label">주의</div><div class="value">${count("caution")}</div><div class="sub">35~59점</div>
    </a>
    <a class="kpi k-watch" href="households.html?level=watch" style="color:inherit;text-decoration:none">
      <div class="label">관찰</div><div class="value">${count("watch")}</div><div class="sub">15~34점</div>
    </a>
    <div class="kpi">
      <div class="label">이번 달 서비스 연결</div><div class="value">${linkedThisMonth}</div><div class="sub">${now.getMonth() + 1}월 누적 건수</div>
    </div>
  </section>

  <div class="grid grid-main">
    <section class="card">
      <div class="card-head"><h2>동별 위험 지도</h2><small>원 크기 = 관찰 이상 가구 수</small></div>
      <div id="map" role="img" aria-label="남구 동별 위험 가구 지도"></div>
      <div class="map-legend">
        <span><i class="dot" style="background:var(--high)"></i>고위험 가구 있음</span>
        <span><i class="dot" style="background:var(--caution)"></i>주의 가구 있음</span>
        <span><i class="dot" style="background:#c9a400"></i>관찰만 있음</span>
        <span>※ 동 위치는 근사값</span>
      </div>
      <div class="table-wrap" style="margin-top:12px">
        <table class="responsive" id="dong-table"><thead><tr><th>동</th><th class="num">고위험</th><th class="num">주의</th><th class="num">관찰</th><th class="num">전체</th></tr></thead><tbody></tbody></table>
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2>최근 알림</h2><small>최근 14일</small></div>
      <ul class="feed" id="feed"></ul>
    </section>
  </div>

  <section class="card" style="margin-top:16px">
    <div class="card-head"><h2>우선 확인 가구</h2><small>주의 이상 중 아직 방문하지 않은 가구</small></div>
    <div class="table-wrap"><table class="responsive" id="todo"><thead><tr><th>가구</th><th>동</th><th>위험</th><th>주요 신호</th><th>상태</th></tr></thead><tbody></tbody></table></div>
  </section>`;

// ---------- 동별 집계 + 지도 ----------
const stats = DONGS.map((d) => {
  const hs = households.filter((h) => h.dong === d.name);
  return {
    ...d,
    total: hs.length,
    high: hs.filter((h) => h.risk_level === "high").length,
    caution: hs.filter((h) => h.risk_level === "caution").length,
    watch: hs.filter((h) => h.risk_level === "watch").length,
  };
});

$("#dong-table tbody").innerHTML = stats
  .slice()
  .sort((a, b) => b.high * 100 + b.caution * 10 + b.watch - (a.high * 100 + a.caution * 10 + a.watch))
  .map((s) => `<tr class="clickable" data-href="households.html?dong=${encodeURIComponent(s.name)}">
      <td data-label="동"><a href="households.html?dong=${encodeURIComponent(s.name)}">${s.name}</a></td>
      <td data-label="고위험" class="num">${s.high || "-"}</td><td data-label="주의" class="num">${s.caution || "-"}</td>
      <td data-label="관찰" class="num">${s.watch || "-"}</td><td data-label="전체" class="num">${s.total}</td></tr>`)
  .join("");

if (window.L) {
  const map = L.map("map", { scrollWheelZoom: false }).setView(NAMGU_CENTER, 14);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  for (const s of stats) {
    const n = s.high + s.caution + s.watch;
    const color = s.high ? "#c62828" : s.caution ? "#d9730d" : n ? "#c9a400" : "#2e7d32";
    L.circleMarker([s.lat, s.lng], {
      radius: 10 + Math.sqrt(n) * 7, color, weight: 2, fillColor: color, fillOpacity: 0.35,
    })
      .addTo(map)
      .bindTooltip(`${s.name} ${n ? n + "가구" : ""}`, { permanent: true, direction: "center", className: "dong-label" })
      .bindPopup(`<b>${s.name}</b><br>고위험 ${s.high} · 주의 ${s.caution} · 관찰 ${s.watch}<br>
        <a href="households.html?dong=${encodeURIComponent(s.name)}">가구 목록 보기 →</a>`);
  }
} else {
  $("#map").innerHTML = `<p class="empty">지도를 불러오지 못했습니다 (인터넷 연결 확인).</p>`;
}

// ---------- 최근 알림 ----------
const feed = [
  ...events
    .filter((e) => e.type === "risk_up" && new Date(e.created_at) >= now - 14 * DAY && byId[e.household_id])
    .map((e) => ({
      at: e.created_at, kind: "up", h: byId[e.household_id],
      text: `위험 단계 상승: ${levelLabel(e.payload?.from)} → <b>${levelLabel(e.payload?.to)}</b>${e.payload?.score ? ` (${e.payload.score}점)` : ""}`,
    })),
  ...observations
    .filter((o) => o.severity >= 2 && byId[o.household_id])
    .map((o) => ({
      at: o.created_at, kind: "obs", h: byId[o.household_id],
      text: `관찰 메모 (심각도 ${SEVERITY_LABEL[o.severity]}): ${(o.signals || []).map((s) => signalLabel(s.type)).join(", ")}`,
      sub: o.observer_label,
    })),
  ...events
    .filter((e) => e.type === "service_linked" && byId[e.household_id])
    .map((e) => ({ at: e.created_at, kind: "ok", h: byId[e.household_id], text: `서비스 연결: ${esc(e.payload?.service_name || "")}` })),
]
  .sort((a, b) => (a.at < b.at ? 1 : -1))
  .slice(0, 12);

$("#feed").innerHTML = feed.length
  ? feed.map((f) => `
    <li>
      <span class="icon ${f.kind}" aria-hidden="true">${f.kind === "up" ? "▲" : f.kind === "obs" ? "!" : "✓"}</span>
      <div>
        <div><a href="household.html?id=${f.h.id}"><b>${esc(f.h.code)}</b> ${esc(f.h.name)}</a> <small>${esc(f.h.dong)}</small></div>
        <div>${f.text}</div>
        <div class="meta">${timeAgo(f.at)}${f.sub ? " · " + esc(f.sub) : ""}</div>
      </div>
    </li>`).join("")
  : `<li class="empty">최근 알림이 없습니다.</li>`;

// ---------- 우선 확인 가구 ----------
const todo = households
  .filter((h) => ["high", "caution"].includes(h.risk_level) && ["none", "visit_planned"].includes(h.status))
  .sort((a, b) => b.risk_score - a.risk_score)
  .slice(0, 8);
$("#todo tbody").innerHTML = todo.length
  ? todo.map((h) => `
    <tr class="clickable" data-href="household.html?id=${h.id}">
      <td data-label="가구"><a href="household.html?id=${h.id}"><b>${esc(h.code)}</b> ${esc(h.name)}</a></td>
      <td data-label="동">${esc(h.dong)}</td>
      <td data-label="위험">${levelBadge(h.risk_level, h.risk_score)}</td>
      <td data-label="주요 신호">${(h.risk_breakdown || []).slice(0, 3).map((b) => `<span class="chip">${esc(b.label)} <b>+${b.points}</b></span>`).join("")}</td>
      <td data-label="상태">${statusBadge(h.status)}</td>
    </tr>`).join("")
  : `<tr><td colspan="5" class="empty">우선 확인할 가구가 없습니다.</td></tr>`;

// 표의 행 아무 곳이나 누르면 이동
app.addEventListener("click", (e) => {
  const tr = e.target.closest("tr[data-href]");
  if (tr && !e.target.closest("a")) location.href = tr.dataset.href;
});
