// 가구 상세: 점수 설명, 사용량 그래프, 관찰 메모, AI 추천, 조치, 이력
import { api } from "../api.js";
import { initPage } from "../layout.js";
import {
  $, esc, html, qsParam, toast, withBusy, fmtDate, timeAgo, monthLabel, ageOf,
  levelBadge, statusBadge, signalLabel, SEVERITY_LABEL, EVENT_LABEL,
} from "../util.js";
import { levelLabel } from "../../supabase/functions/_shared/risk.js";
import { openHouseholdForm } from "../household-form.js";

await initPage({ need: "officer", active: "households" });
const app = $("#app");
const id = qsParam("id");
if (!id) location.replace("households.html");

// 점수 항목별 색
const XCOLOR = {
  electricity: "#e0812b", water: "#2b8fd6", arrears: "#8e44ad", observation: "#d84a3a",
  no_contact: "#a31515", age: "#7f8c8d",
};

let data, services;

async function load() {
  [data, services] = await Promise.all([api.getHousehold(id), api.listServices()]);
  render();
}

function render() {
  const { household: h, readings, arrears, observations, events } = data;
  document.title = `${h.code} · 가구 상세 · 남구 돌봄 레이더`;
  const age = ageOf(h.birth_year);
  const bd = h.risk_breakdown || [];
  const total = bd.reduce((s, b) => s + b.points, 0) || 1;
  const svcById = Object.fromEntries(services.map((s) => [s.id, s]));
  const rec = h.ai_recommendation;

  app.innerHTML = `
    <div class="page-head">
      <div>
        <a href="households.html" class="muted">← 위험 가구 목록</a>
        <h1>${esc(h.code)} ${esc(h.name)} ${levelBadge(h.risk_level)} ${statusBadge(h.status)}</h1>
        <p>${esc(h.dong)} · ${h.gender || ""} ${age ? "만 " + age + "세" : ""} · 1인 가구</p>
      </div>
      <div class="row">
        <button class="btn btn-ghost btn-sm" id="edit">정보 수정</button>
        <button class="btn btn-ghost btn-sm" id="del">삭제</button>
      </div>
    </div>

    <div class="grid grid-main">
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>위험 점수와 근거</h2><button class="btn btn-ghost btn-sm" id="rescore">다시 계산</button></div>
          <div class="row" style="align-items:flex-end;gap:14px">
            <div class="score-big">${h.risk_score}<small> / 100</small></div>
            <div>${levelBadge(h.risk_level)}<div class="muted" style="font-size:12px;margin-top:4px">갱신 ${timeAgo(h.risk_updated_at)} · 규칙 기반 계산(AI 아님)</div></div>
          </div>
          <div class="xbar" role="img" aria-label="점수 구성 막대">
            ${bd.map((b) => `<span style="width:${(b.points / Math.max(100, total)) * 100}%;background:${XCOLOR[b.key] || "#999"}" title="${esc(b.label)} +${b.points}"></span>`).join("")}
          </div>
          ${bd.length ? `<ul class="xlist">${bd.map((b) => `
            <li><i class="sw" style="background:${XCOLOR[b.key] || "#999"}"></i><span>${esc(b.label)}</span><span class="pts">+${b.points}</span>
            <span class="detail">${esc(b.detail)}</span></li>`).join("")}</ul>`
          : `<p class="muted">현재 감지된 위험 신호가 없습니다.</p>`}
          <p class="hint">가중치 기준은 <a href="settings.html#weights">설정 &gt; 점수 기준</a>에서 볼 수 있습니다.</p>
        </section>

        <section class="card">
          <div class="card-head"><h2>전기·수도 사용량</h2><small>최근 ${readings.length}개월</small></div>
          ${readings.length ? `<div class="chart-box"><canvas id="usage-chart" aria-label="월별 전기·수도 사용량 그래프"></canvas></div>` : `<p class="empty">사용량 데이터가 없습니다. <a href="upload.html">데이터 올리기</a></p>`}
          <h3 style="margin-top:16px">공과금 체납</h3>
          ${arrears.filter((a) => a.months > 0).length ? `
            <div class="table-wrap"><table><thead><tr><th>항목</th><th class="num">체납 개월</th><th class="num">금액</th><th>기준일</th></tr></thead><tbody>
            ${arrears.filter((a) => a.months > 0).map((a) => `<tr><td>${esc(a.item)}</td><td class="num">${a.months}</td><td class="num">${Number(a.amount).toLocaleString()}원</td><td>${fmtDate(a.as_of)}</td></tr>`).join("")}
            </tbody></table></div>` : `<p class="muted">체납 없음</p>`}
        </section>

        <section class="card">
          <div class="card-head"><h2>관찰 메모</h2><a class="btn btn-ghost btn-sm" href="observe.html?hid=${h.id}">+ 메모 추가</a></div>
          ${observations.length ? observations.map((o) => `
            <div class="rec">
              <div class="row"><b>${esc(o.observer_label || "관찰자")}</b><small>${fmtDate(o.created_at, true)} (${timeAgo(o.created_at)})</small><span class="spacer"></span>
                ${o.ai_source === "gemini" ? '<span class="tag-ai">AI 분석</span>' : '<span class="tag-rule">규칙 분석</span>'}
                <span class="badge ${o.severity >= 3 ? "lv-high" : o.severity === 2 ? "lv-caution" : "lv-watch"}">심각도 ${SEVERITY_LABEL[o.severity]}</span></div>
              ${o.memo ? `<p style="margin:6px 0">${esc(o.memo)}</p>` : ""}
              <div>${(o.signals || []).map((s) => `<span class="chip" title="${esc(s.evidence || "")}">${esc(signalLabel(s.type))}</span>`).join("")}</div>
            </div>`).join("") : `<p class="muted">아직 관찰 메모가 없습니다.</p>`}
        </section>
      </div>

      <div class="stack">
        <section class="card">
          <h2>기본 정보</h2>
          <dl class="info">
            <dt>주소</dt><dd>${esc(h.address || "-")}</dd>
            <dt>연락처</dt><dd>${esc(h.phone || "-")}</dd>
            <dt>출생연도</dt><dd>${h.birth_year || "-"}</dd>
            <dt>비고</dt><dd>${esc(h.notes || "-")}</dd>
            <dt>등록일</dt><dd>${fmtDate(h.created_at)}</dd>
          </dl>
        </section>

        <section class="card">
          <h2>조치</h2>
          <div class="stack">
            <button class="btn btn-block btn-ghost" id="act-plan">방문 예정 등록</button>
            <button class="btn btn-block" id="act-visit">방문 완료 + 상담기록</button>
            <button class="btn btn-block btn-ghost" id="act-link">서비스 연결 완료</button>
          </div>
        </section>

        <section class="card">
          <div class="card-head"><h2>추천 복지 서비스</h2><button class="btn btn-sm" id="ai-rec">${rec ? "다시 추천" : "AI 추천 받기"}</button></div>
          ${rec ? `
            <p class="hint" style="margin-top:-6px">${rec.source === "gemini" ? `<span class="tag-ai">AI(${esc(rec.model || "Gemini")})</span>` : '<span class="tag-rule">규칙 기반</span>'} ${fmtDate(rec.created_at, true)} · 최종 판단은 담당자가 합니다.${rec.note ? " · " + esc(rec.note) : ""}</p>
            ${(rec.recommendations || []).map((r) => {
              const s = svcById[r.service_id];
              if (!s) return "";
              return `<div class="rec">
                <div class="pri">우선순위 ${r.priority}</div>
                <b>${esc(s.name)}</b> <small>${esc(s.provider)}</small>
                <p style="margin:6px 0">${esc(r.reason)}</p>
                <details><summary class="muted" style="cursor:pointer;font-size:13px">자격 요건·문의</summary>
                  <p style="font-size:13px;margin:6px 0">${esc(s.eligibility)}<br><b>문의</b> ${esc(s.contact)}</p></details>
                <button class="btn btn-ghost btn-sm" data-link="${esc(s.id)}" style="margin-top:6px">이 서비스로 연결 완료</button>
              </div>`;
            }).join("") || '<p class="muted">추천할 서비스가 없습니다.</p>'}`
          : `<p class="muted">가구 상황(가명 처리)을 바탕으로 연결할 서비스를 추천합니다. 이름·주소·연락처는 AI 에 보내지 않습니다.</p>`}
        </section>

        <section class="card">
          <h2>처리 이력</h2>
          <ul class="timeline">${historyHtml(events, observations)}</ul>
        </section>
      </div>
    </div>`;

  drawChart(readings);
  bind(h);
}

function historyHtml(events, observations) {
  const items = [
    ...events.map((e) => ({ at: e.created_at, type: e.type, e })),
    ...observations.map((o) => ({ at: o.created_at, type: "observation", o })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));
  if (!items.length) return `<li>이력이 없습니다.</li>`;
  return items.map(({ at, type, e, o }) => {
    let body = "";
    if (o) body = `${esc(o.observer_label || "관찰자")}: ${(o.signals || []).map((s) => signalLabel(s.type)).join(", ") || "메모"}`;
    else if (type === "risk_up" || type === "risk_down") body = `${levelLabel(e.payload?.from)} → ${levelLabel(e.payload?.to)} ${e.payload?.score != null ? ` (${e.payload.score}점)` : ""}`;
    else if (type === "service_linked") body = `${esc(e.payload?.service_name || "")}${e.note && e.note !== `${e.payload?.service_name} 연결` ? " — " + esc(e.note) : ""}`;
    else if (type === "visit_done") body = e.payload?.summary ? `<pre>${esc(e.payload.summary)}</pre>` : `<pre>${esc(e.note)}</pre>`;
    else body = esc(e.note);
    return `<li class="t-${type}">
      <div><b>${EVENT_LABEL[type] || type}</b> <span class="when">${fmtDate(at, true)}${e?.actor_name ? " · " + esc(e.actor_name) : ""}</span></div>
      <div>${body}</div></li>`;
  }).join("");
}

let chart;
function drawChart(readings) {
  const canvas = $("#usage-chart");
  if (!canvas || !window.Chart) return;
  chart?.destroy();
  chart = new Chart(canvas, {
    type: "line",
    data: {
      labels: readings.map((r) => monthLabel(r.month)),
      datasets: [
        { label: "전기 (kWh)", data: readings.map((r) => r.electricity_kwh), borderColor: "#e0812b", backgroundColor: "#e0812b", yAxisID: "y", tension: 0.25, pointRadius: 4 },
        { label: "수도 (㎥)", data: readings.map((r) => r.water_m3), borderColor: "#2b8fd6", backgroundColor: "#2b8fd6", yAxisID: "y1", tension: 0.25, pointRadius: 4, borderDash: [5, 4] },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom" } },
      scales: {
        y: { beginAtZero: true, title: { display: true, text: "kWh" }, grid: { color: "#eef1f4" } },
        y1: { beginAtZero: true, position: "right", title: { display: true, text: "㎥" }, grid: { display: false } },
        x: { grid: { display: false } },
      },
    },
  });
}

// ---------------------------------------------------------------------
// 버튼 동작
// ---------------------------------------------------------------------
function dialog(inner) {
  const dlg = html(`<dialog><form method="dialog">${inner}</form></dialog>`);
  document.body.append(dlg);
  dlg.showModal();
  dlg.addEventListener("close", () => dlg.remove());
  dlg.querySelector('[value="cancel"]')?.addEventListener("click", () => dlg.close());
  return dlg;
}

function bind(h) {
  $("#edit").addEventListener("click", async () => (await openHouseholdForm(h)) && load());
  $("#del").addEventListener("click", async () => {
    if (!confirm(`${h.code} ${h.name} 가구와 관련 기록을 모두 삭제할까요? 되돌릴 수 없습니다.`)) return;
    await api.deleteHousehold(h.id);
    location.href = "households.html";
  });
  $("#rescore").addEventListener("click", (e) => withBusy(e.target, async () => { await api.rescore([h.id]); await load(); toast("다시 계산했습니다."); }));

  // 방문 예정
  $("#act-plan").addEventListener("click", () => {
    const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
    const dlg = dialog(`
      <h2>방문 예정 등록</h2>
      <div class="field"><label>방문 예정일</label><input type="date" name="date" value="${tomorrow}" required /></div>
      <div class="field"><label>메모</label><input type="text" name="note" placeholder="예: 통장님과 동행" /></div>
      <div class="actions"><button type="button" class="btn btn-ghost" value="cancel">취소</button><button class="btn">등록</button></div>`);
    $("form", dlg).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      withBusy(e.submitter, async () => {
        await api.addEvent(h.id, "visit_planned", `${f.get("date")} 방문 예정${f.get("note") ? " — " + f.get("note") : ""}`, { date: f.get("date") }, "visit_planned");
        dlg.close(); toast("방문 예정을 등록했습니다."); load();
      });
    });
  });

  // 방문 완료 + 상담기록 (AI 정리)
  $("#act-visit").addEventListener("click", () => {
    const dlg = dialog(`
      <h2>방문 완료 · 상담기록</h2>
      <div class="field"><label>현장 메모</label><textarea name="note" rows="4" placeholder="현장에서 본 것, 대상자 말, 조치한 것을 편하게 적으세요." required></textarea>
        <div class="hint">이름·주소·전화번호는 지운 뒤 AI 로 보냅니다.</div></div>
      <button type="button" class="btn btn-ghost btn-sm" id="ai-sum">AI 로 상담기록 정리</button>
      <div class="field"><label>상담기록 (저장될 내용) <span id="sum-src"></span></label><textarea name="summary" rows="9" placeholder="정리 버튼을 누르거나 직접 작성하세요."></textarea></div>
      <div class="actions"><button type="button" class="btn btn-ghost" value="cancel">취소</button><button class="btn">방문 완료 저장</button></div>`);
    $("#ai-sum", dlg).addEventListener("click", (e) => {
      const note = dlg.querySelector('[name="note"]').value.trim();
      if (!note) return toast("현장 메모를 먼저 적어 주세요.", "err");
      withBusy(e.target, async () => {
        const r = await api.aiSummarizeVisit(h.id, note);
        dlg.querySelector('[name="summary"]').value = r.summary;
        $("#sum-src", dlg).innerHTML = r.source === "gemini" ? '<span class="tag-ai">AI</span>' : '<span class="tag-rule">규칙 기반</span>';
      });
    });
    $("form", dlg).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      withBusy(e.submitter, async () => {
        await api.addEvent(h.id, "visit_done", String(f.get("note")), { summary: String(f.get("summary") || "") || null }, "visited");
        dlg.close(); toast("방문 기록을 저장했습니다."); load();
      });
    });
  });

  // 서비스 연결
  const openLink = (preId = "") => {
    const dlg = dialog(`
      <h2>서비스 연결 완료</h2>
      <div class="field"><label>연결한 서비스</label><select name="sid" required>
        ${services.filter((s) => s.active !== false).map((s) => `<option value="${esc(s.id)}" ${s.id === preId ? "selected" : ""}>${esc(s.name)} (${esc(s.provider)})</option>`).join("")}</select></div>
      <div class="field"><label>메모</label><input type="text" name="note" placeholder="예: 신청서 접수 완료, 12월 지급 예정" /></div>
      <div class="actions"><button type="button" class="btn btn-ghost" value="cancel">취소</button><button class="btn">연결 완료</button></div>`);
    $("form", dlg).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const s = services.find((x) => x.id === f.get("sid"));
      withBusy(e.submitter, async () => {
        await api.addEvent(h.id, "service_linked", String(f.get("note") || `${s.name} 연결`), { service_id: s.id, service_name: s.name }, "linked");
        dlg.close(); toast(`${s.name} 연결을 기록했습니다.`); load();
      });
    });
  };
  $("#act-link").addEventListener("click", () => openLink());
  app.querySelectorAll("[data-link]").forEach((b) => b.addEventListener("click", () => openLink(b.dataset.link)));

  // AI 추천
  $("#ai-rec").addEventListener("click", (e) =>
    withBusy(e.target, async () => {
      const r = await api.aiRecommend(h.id);
      data.household.ai_recommendation = r;
      render();
      toast(r.source === "gemini" ? "AI 추천을 받았습니다." : "규칙 기반 추천을 표시합니다.");
    })
  );
}

await load();
