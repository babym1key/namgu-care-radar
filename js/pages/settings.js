// 설정: AI 상태·개인정보 안내, 점수 기준, 사용자(관찰자) 관리, 데모 초기화
import { api, IS_DEMO_MODE } from "../api.js";
import { initPage } from "../layout.js";
import { $, esc, html, toast, withBusy, fmtDate } from "../util.js";
import { DONG_NAMES } from "../dongs.js";
import { RISK_CONFIG as C, SIGNAL_TYPES } from "../../supabase/functions/_shared/risk-config.js";

const me = await initPage({ need: "officer", active: "settings" });
const app = $("#app");

const ROLE = { officer: "공무원", observer: "관찰자", pending: "승인 대기" };
const pct = (x) => Math.round(x * 100) + "%";

app.innerHTML = `
  <div class="page-head"><div><h1>설정</h1><p>${esc(me.display_name)} · ${esc(me.affiliation || "")}</p></div></div>
  <div class="grid grid-2">
    <section class="card" id="ai">
      <h2>AI(Gemini) 사용 상태</h2>
      <p id="ai-status" class="muted">확인 중…</p>
      <div class="warn-box">
        <b>개인정보 안내</b>
        <ul style="margin:6px 0 0;padding-left:18px">
          <li>AI 호출은 서버(Supabase Edge Function)에서만 하며, API 키는 브라우저에 없습니다.</li>
          <li>AI 에는 <b>가명 코드(NG-xxxx)와 사실(연령대·동·신호·체납 항목)</b>만 보냅니다. 이름·주소·전화번호는 보내기 전에 지웁니다.</li>
          <li><b>무료(Free tier) Gemini API 는 입력 내용을 Google 이 서비스 개선(학습)에 사용할 수 있습니다.</b>
            시연·시험용으로만 쓰고, 실제 운영에서는 <b>유료(Paid tier) 키</b>와 기관 보안 검토를 거쳐 사용하세요.</li>
          <li>AI 키가 없거나 호출이 실패하면 규칙 기반(키워드) 분석으로 자동 대체됩니다.</li>
        </ul>
      </div>
    </section>

    <section class="card" id="weights">
      <h2>위험 점수 기준</h2>
      <p class="hint" style="margin-top:-6px">AI 가 아닌 아래 규칙으로만 계산합니다. 바꾸려면 <code>supabase/functions/_shared/risk-config.js</code> 를 고치세요.</p>
      <div class="table-wrap"><table><thead><tr><th>신호</th><th>기준</th><th class="num">점수</th></tr></thead><tbody>
        ${C.electricity.steps.map((s) => `<tr><td>${C.electricity.label}</td><td>직전 ${C.baselineMonths}개월 평균 대비 ${pct(s.minDrop)} 이상 감소</td><td class="num">+${s.points}</td></tr>`).join("")}
        ${C.water.steps.map((s) => `<tr><td>${C.water.label}</td><td>직전 ${C.baselineMonths}개월 평균 대비 ${pct(s.minDrop)} 이상 감소</td><td class="num">+${s.points}</td></tr>`).join("")}
        <tr><td>${C.arrears.label}</td><td>체납 1개월당 +${C.arrears.perMonth}, 2개 항목 이상 +${C.arrears.multiItemBonus}</td><td class="num">최대 ${C.arrears.max}</td></tr>
        <tr><td>${C.observation.label}</td><td>최근 ${C.observation.windowDays}일 메모, 심각도 낮음/보통/높음 = ${C.observation.severityPoints[1]}/${C.observation.severityPoints[2]}/${C.observation.severityPoints[3]}점 × 시간 가중(7일 ${C.observation.decay[0].factor}, 14일 ${C.observation.decay[1].factor}, 30일 ${C.observation.decay[2].factor})</td><td class="num">최대 ${C.observation.max}</td></tr>
        <tr><td>${C.noContact.label}</td><td>최근 ${C.noContact.windowDays}일 내 '연락 안 됨' 신호</td><td class="num">+${C.noContact.points}</td></tr>
        <tr><td>${C.age.label}</td><td>만 ${C.age.minAge}세 이상</td><td class="num">+${C.age.points}</td></tr>
      </tbody></table></div>
      <p style="margin-bottom:0">단계: ${C.levels.filter((l) => l.key !== "stable").map((l) => `<b>${l.label}</b> ${l.min}점 이상`).join(" · ")} · 그 아래는 안정 (최대 100점)</p>
      <p class="hint">관찰 신호 종류: ${Object.values(SIGNAL_TYPES).map((s) => s.label).join(", ")}</p>
    </section>
  </div>

  <section class="card" style="margin-top:16px" id="users">
    <div class="card-head"><h2>사용자 관리</h2><small>관찰자 가입 신청을 승인하고 담당 동을 지정합니다</small></div>
    <div class="table-wrap"><table class="responsive"><thead><tr><th>이름</th><th>소속</th><th>이메일</th><th>역할</th><th>담당 동</th><th></th></tr></thead><tbody id="user-rows"></tbody></table></div>
    ${IS_DEMO_MODE ? "" : `<p class="hint">관찰자는 로그인 화면의 '관찰자 가입 신청'으로 가입합니다. 공무원 계정 추가도 같은 방법으로 가입 후 여기서 역할을 '공무원'으로 바꾸세요.</p>`}
  </section>

  ${IS_DEMO_MODE ? `
  <section class="card" style="margin-top:16px">
    <h2>데모 데이터</h2>
    <p>이 브라우저에 저장된 데모 데이터를 처음 상태(가상 50가구)로 되돌립니다.</p>
    <button class="btn btn-danger" id="reset">데모 데이터 초기화</button>
  </section>` : ""}`;

api.aiStatus().then((s) => {
  $("#ai-status").innerHTML = s.ai_enabled
    ? `<span class="tag-ai">사용 중</span> 모델: <b>${esc(s.model)}</b>`
    : `<span class="tag-rule">AI 꺼짐</span> 규칙 기반으로 동작 중. ${esc(s.note || "Edge Function 에 GEMINI_API_KEY 비밀값을 설정하면 켜집니다.")}`;
});

async function renderUsers() {
  const list = await api.listProfiles();
  list.sort((a, b) => (a.role === "pending" ? -1 : 0) - (b.role === "pending" ? -1 : 0));
  $("#user-rows").innerHTML = list.map((p) => `
    <tr ${p.role === "pending" ? 'style="background:#fffbea"' : ""}>
      <td data-label="이름"><b>${esc(p.display_name)}</b></td>
      <td data-label="소속">${esc(p.affiliation || "-")}</td>
      <td data-label="이메일">${esc(p.email || "-")}</td>
      <td data-label="역할"><span class="badge ${p.role === "pending" ? "lv-watch" : p.role === "officer" ? "st-visited" : "st-none"}">${ROLE[p.role]}</span></td>
      <td data-label="담당 동">${esc((p.dongs || []).join(", ") || "-")}</td>
      <td>${p.id === me.id ? '<small class="muted">본인</small>' : `<button class="btn btn-ghost btn-sm" data-id="${p.id}">${p.role === "pending" ? "승인" : "변경"}</button>`}</td>
    </tr>`).join("");
  $("#user-rows").querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", () => editUser(list.find((p) => p.id === b.dataset.id))));
}

function editUser(p) {
  const dlg = html(`
    <dialog><form>
      <h2>${esc(p.display_name)} 권한 설정</h2>
      <div class="field"><label>역할</label>
        <select name="role">${Object.entries(ROLE).map(([k, l]) => `<option value="${k}" ${(p.role === "pending" ? "observer" : p.role) === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <div class="hint">관찰자: 담당 동 가구에 관찰 메모만 입력 · 공무원: 모든 정보 조회·관리</div></div>
      <div class="field"><label>담당 동 (관찰자)</label>
        <div class="row">${DONG_NAMES.map((d) => `<label class="chip" style="font-weight:500"><input type="checkbox" name="dongs" value="${d}" ${(p.dongs || []).includes(d) ? "checked" : ""}/> ${d}</label>`).join("")}</div></div>
      <div class="actions"><button type="button" class="btn btn-ghost" id="cancel">취소</button><button class="btn">저장</button></div>
    </form></dialog>`);
  document.body.append(dlg);
  dlg.showModal();
  dlg.addEventListener("close", () => dlg.remove());
  $("#cancel", dlg).addEventListener("click", () => dlg.close());
  $("form", dlg).addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    withBusy(e.submitter, async () => {
      await api.updateProfile(p.id, { role: f.get("role"), dongs: f.getAll("dongs") });
      dlg.close();
      toast("저장했습니다.");
      renderUsers();
    });
  });
}

renderUsers();
$("#reset")?.addEventListener("click", () => {
  if (!confirm("데모 데이터를 초기화할까요? 입력한 메모·이력이 모두 사라집니다.")) return;
  api.resetDemo();
  toast("초기화했습니다.");
  setTimeout(() => (location.href = "dashboard.html"), 600);
});
