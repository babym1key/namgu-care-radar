// 관찰 메모 입력 (관찰자용, 휴대폰 우선)
//  - 관찰자는 담당 동 가구만, 이름 일부만 보입니다 (DB 함수 area_households 가 가려서 줌)
//  - 빠른 체크 4개 + 자유 메모 → 저장 → 서버에서 AI 분석·위험 점수 재계산
import { api } from "../api.js";
import { initPage } from "../layout.js";
import { $, esc, qsParam, timeAgo, toast, withBusy, signalLabel, SEVERITY_LABEL } from "../util.js";
import { QUICK_CHECKS, SIGNAL_TYPES } from "../../supabase/functions/_shared/risk-config.js";

const user = await initPage({ need: "observer", active: "observe" });
const app = $("#app");

const ICONS = { mail_piled: "📦", not_seen: "👀", health: "🩺", no_contact: "📵" };
let list = await api.listAreaHouseholds();

function rowsHtml(filter) {
  const q = filter.trim();
  return list
    .filter((h) => !q || h.code.includes(q) || h.masked_name.includes(q) || h.area_hint.includes(q) || h.dong.includes(q))
    .map((h) => `
        <li><button class="house-btn" data-id="${h.id}">
          <span><span class="nm">${esc(h.masked_name)}</span> <small>${esc(h.code)}</small><br><small>${esc(h.dong)} · ${esc(h.area_hint)}</small></span>
          <small>${h.last_observed_at ? "최근 메모 " + timeAgo(h.last_observed_at) : "메모 없음"}</small>
        </button></li>`).join("");
}

function showList(filter = "") {
  app.innerHTML = `
    <h1>관찰 메모 남기기</h1>
    <p class="muted" style="margin-top:0">${user.role === "officer" ? "공무원 계정: 전체 가구" : `담당 지역: ${esc((user.dongs || []).join(", ") || "미지정")}`}</p>
    <div class="warn-box" style="margin-bottom:14px">🚨 쓰러져 있거나 위급해 보이면 <b>먼저 119</b>에 신고하세요.</div>
    <input type="search" id="q" placeholder="코드·동·길 이름으로 찾기" value="${esc(filter)}" aria-label="가구 찾기" style="margin-bottom:12px" />
    ${list.length === 0 ? `<p class="empty">담당 지역에 등록된 가구가 없습니다.<br>동 행정복지센터에 담당 동 지정을 요청하세요.</p>` : ""}
    <ul class="house-list" id="houses">${rowsHtml(filter)}</ul>
    <h2 style="margin-top:28px">내가 남긴 메모</h2>
    <div id="mine"><p class="muted">불러오는 중…</p></div>`;
  $("#q").addEventListener("input", (e) => ($("#houses").innerHTML = rowsHtml(e.target.value)));
  $("#houses").addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]");
    if (b) showForm(b.dataset.id);
  });
  api.listMyObservations().then((mine) => {
    const name = Object.fromEntries(list.map((h) => [h.id, `${h.masked_name} (${h.code})`]));
    $("#mine").innerHTML = mine.length
      ? `<ul class="feed">${mine.slice(0, 10).map((o) => `<li><div><b>${esc(name[o.household_id] || "가구")}</b> <small>${timeAgo(o.created_at)}</small>
          <div>${(o.checks || []).map((c) => `<span class="chip">${esc(signalLabel(c))}</span>`).join("")} ${esc(o.memo)}</div></div></li>`).join("")}</ul>`
      : `<p class="muted">아직 남긴 메모가 없습니다.</p>`;
  });
}

function showForm(hid) {
  const h = list.find((x) => x.id === hid);
  if (!h) return showList();
  history.replaceState(null, "", "?hid=" + hid);
  app.innerHTML = `
    <button class="btn btn-ghost btn-sm" id="back">← 가구 목록</button>
    <div class="card" style="margin-top:12px">
      <div class="nm" style="font-size:20px;font-weight:800">${esc(h.masked_name)} <small class="muted">${esc(h.code)}</small></div>
      <div class="muted">${esc(h.dong)} · ${esc(h.area_hint)}</div>
    </div>
    <form id="f" class="stack" style="margin-top:16px">
      <div>
        <h2>무엇을 보셨나요? <small class="muted">(여러 개 선택 가능)</small></h2>
        <div class="checks">
          ${QUICK_CHECKS.map((c) => `<button type="button" class="check-btn" aria-pressed="false" data-c="${c}"><span class="ico" aria-hidden="true">${ICONS[c]}</span>${esc(SIGNAL_TYPES[c].label)}</button>`).join("")}
        </div>
      </div>
      <div>
        <label for="memo">자세한 내용 (선택)</label>
        <textarea id="memo" rows="4" placeholder="예: 현관 앞에 우유가 3개째 그대로 있어요. 어제 저녁에도 불이 꺼져 있었어요."></textarea>
        <div class="hint">이름·전화번호는 적지 않아도 됩니다. 내용은 담당 공무원만 봅니다.</div>
      </div>
      <button class="btn btn-block submit-big">전달하기</button>
    </form>`;
  $("#back").addEventListener("click", () => { history.replaceState(null, "", "observe.html"); showList(); });
  app.querySelectorAll(".check-btn").forEach((b) =>
    b.addEventListener("click", () => b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true")))
  );
  $("#f").addEventListener("submit", (e) => {
    e.preventDefault();
    const checks = [...app.querySelectorAll('.check-btn[aria-pressed="true"]')].map((b) => b.dataset.c);
    const memo = $("#memo").value.trim();
    if (!checks.length && !memo) return toast("체크하거나 내용을 적어 주세요.", "err");
    withBusy(e.submitter, async () => {
      const r = await api.submitObservation({ household_id: hid, checks, memo });
      list = await api.listAreaHouseholds();
      showDone(h, r);
    });
  });
}

function showDone(h, r) {
  app.innerHTML = `
    <div class="card" style="text-align:center;margin-top:12px">
      <div style="font-size:44px" aria-hidden="true">✅</div>
      <h1>전달되었습니다</h1>
      <p>${esc(h.masked_name)} (${esc(h.code)}) 님에 대한 메모가 담당 공무원에게 전달되었습니다. 감사합니다.</p>
      <div class="note-box" style="text-align:left">
        <b>정리된 신호</b> ${r.ai_source === "gemini" ? '<span class="tag-ai">AI 분석</span>' : '<span class="tag-rule">규칙 분석</span>'}<br>
        ${(r.signals || []).map((s) => `<span class="chip">${esc(signalLabel(s.type))}</span>`).join("") || "특이 신호 없음"}
        <div class="hint">심각도: ${SEVERITY_LABEL[r.severity] || "-"}</div>
      </div>
      <button class="btn btn-block" id="again" style="margin-top:16px">다른 가구 메모 남기기</button>
    </div>`;
  $("#again").addEventListener("click", () => { history.replaceState(null, "", "observe.html"); showList(); });
}

const pre = qsParam("hid");
if (pre && list.some((h) => h.id === pre)) showForm(pre);
else showList();
