// 복지 서비스 목록: 조회 + 공무원 편집
import { api } from "../api.js";
import { initPage } from "../layout.js";
import { $, esc, html, toast, withBusy } from "../util.js";

await initPage({ need: "officer", active: "services" });
const app = $("#app");

// 추천 규칙에 쓰는 태그 (supabase/functions/_shared/ai-core.js 의 needsFromFacts 와 같은 이름)
const TAGS = {
  elderly: "고령", income: "소득·생계", arrears: "체납", health: "건강", isolation: "고립",
  emergency: "긴급", mental: "정신건강", energy: "에너지", housing: "주거", meal: "식사",
};

let services = [];
let q = "";

async function load() {
  services = await api.listServices();
  render();
}

function render() {
  const s = q.trim();
  const rows = services.filter((x) => !s || [x.name, x.provider, x.category, x.target, x.eligibility].join(" ").includes(s));
  const cats = [...new Set(rows.map((x) => x.category))];
  app.innerHTML = `
    <div class="page-head">
      <div><h1>복지 서비스 목록</h1><p>추천에 쓰이는 서비스 목록입니다. 선정 기준은 매년 바뀌므로 최신 고시에 맞게 고쳐 주세요.</p></div>
      <button class="btn" id="add">+ 서비스 추가</button>
    </div>
    <input type="search" id="q" placeholder="서비스 이름·대상·기준 검색" value="${esc(q)}" style="max-width:360px;margin-bottom:14px" aria-label="검색" />
    ${cats.map((c) => `
      <h2 style="margin-top:18px">${esc(c)}</h2>
      <div class="grid grid-2">
        ${rows.filter((x) => x.category === c).map((x) => `
          <article class="card" style="${x.active === false ? "opacity:.55" : ""}">
            <div class="card-head" style="margin-bottom:6px">
              <h3 style="margin:0">${esc(x.name)} ${x.active === false ? '<span class="badge st-none">사용 안 함</span>' : ""}</h3>
              <button class="btn btn-ghost btn-sm" data-edit="${esc(x.id)}">수정</button>
            </div>
            <div class="muted" style="font-size:13px;margin-bottom:8px">${esc(x.provider)}${x.min_age ? ` · 만 ${x.min_age}세 이상` : ""}</div>
            <dl class="info">
              <dt>대상</dt><dd>${esc(x.target)}</dd>
              <dt>선정 기준</dt><dd>${esc(x.eligibility)}</dd>
              <dt>지원 내용</dt><dd>${esc(x.support)}</dd>
              <dt>문의</dt><dd>${esc(x.contact)}</dd>
            </dl>
            <div style="margin-top:8px">${(x.tags || []).map((t) => `<span class="chip">${esc(TAGS[t] || t)}</span>`).join("")}</div>
          </article>`).join("")}
      </div>`).join("") || `<p class="empty">검색 결과가 없습니다.</p>`}`;

  $("#q").addEventListener("input", (e) => {
    q = e.target.value;
    const pos = e.target.selectionStart;
    render();
    $("#q").focus();
    $("#q").setSelectionRange(pos, pos);
  });
  $("#add").addEventListener("click", () => edit(null));
  app.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => edit(services.find((x) => x.id === b.dataset.edit))));
}

function edit(svc) {
  const v = svc || { id: "", name: "", provider: "", category: "", target: "", eligibility: "", support: "", contact: "", tags: [], min_age: null, active: true };
  const dlg = html(`
    <dialog><form>
      <h2>${svc ? "서비스 수정" : "서비스 추가"}</h2>
      <div class="form-grid">
        <div><label>서비스 이름 *</label><input name="name" type="text" required value="${esc(v.name)}" /></div>
        <div><label>분류 *</label><input name="category" type="text" required value="${esc(v.category)}" placeholder="예: 긴급지원" /></div>
        <div><label>제공 기관</label><input name="provider" type="text" value="${esc(v.provider)}" /></div>
        <div><label>최소 연령</label><input name="min_age" type="number" min="0" value="${esc(v.min_age ?? "")}" /></div>
      </div>
      <div class="field" style="margin-top:12px"><label>대상</label><input name="target" type="text" value="${esc(v.target)}" /></div>
      <div class="field"><label>선정 기준</label><textarea name="eligibility" rows="3">${esc(v.eligibility)}</textarea></div>
      <div class="field"><label>지원 내용</label><textarea name="support" rows="2">${esc(v.support)}</textarea></div>
      <div class="field"><label>문의처</label><input name="contact" type="text" value="${esc(v.contact)}" /></div>
      <div class="field"><label>추천 태그 <small class="muted">(가구 상황과 맞으면 추천)</small></label>
        <div class="row">${Object.entries(TAGS).map(([k, l]) => `<label class="chip" style="font-weight:500"><input type="checkbox" name="tags" value="${k}" ${(v.tags || []).includes(k) ? "checked" : ""}/> ${l}</label>`).join("")}</div></div>
      <label class="row" style="margin-top:10px"><input type="checkbox" name="active" ${v.active !== false ? "checked" : ""}/> 추천에 사용</label>
      <div class="actions">
        ${svc ? '<button type="button" class="btn btn-danger" id="del" style="margin-right:auto">삭제</button>' : ""}
        <button type="button" class="btn btn-ghost" id="cancel">취소</button>
        <button class="btn">저장</button>
      </div>
    </form></dialog>`);
  document.body.append(dlg);
  dlg.showModal();
  dlg.addEventListener("close", () => dlg.remove());
  $("#cancel", dlg).addEventListener("click", () => dlg.close());
  $("#del", dlg)?.addEventListener("click", async () => {
    if (!confirm(`'${svc.name}' 을(를) 삭제할까요?`)) return;
    await api.deleteService(svc.id);
    dlg.close();
    toast("삭제했습니다.");
    load();
  });
  $("form", dlg).addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const data = {
      id: svc?.id || "svc-" + Date.now().toString(36),
      name: f.get("name").trim(), category: f.get("category").trim(), provider: f.get("provider").trim(),
      min_age: f.get("min_age") ? Number(f.get("min_age")) : null,
      target: f.get("target").trim(), eligibility: f.get("eligibility").trim(), support: f.get("support").trim(),
      contact: f.get("contact").trim(), tags: f.getAll("tags"), active: f.get("active") === "on",
    };
    withBusy(e.submitter, async () => {
      await api.saveService(data);
      dlg.close();
      toast("저장했습니다.");
      load();
    });
  });
}

await load();
