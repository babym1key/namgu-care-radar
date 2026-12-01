// 데이터 올리기: CSV 양식 내려받기 → 파일 선택 → 검증 결과 확인 → 반영
import { api } from "../api.js";
import { initPage } from "../layout.js";
import { $, $$, esc, toast, withBusy, downloadText, fmtDate } from "../util.js";
import { KINDS, templateCsv, readFileText, parseCsv, validate } from "../csv.js";

await initPage({ need: "officer", active: "upload" });
const app = $("#app");

let kind = "electricity";
let result = null; // 검증 결과
let fileName = "";

app.innerHTML = `
  <div class="page-head"><div><h1>데이터 올리기</h1><p>전기·수도 사용량, 공과금 체납, 가구 명부를 CSV 파일로 올립니다. 엑셀에서 "CSV" 로 저장하면 됩니다.</p></div></div>
  <div class="grid grid-main">
    <section class="card">
      <div class="seg" id="kinds" style="margin-bottom:14px;flex-wrap:wrap">${Object.entries(KINDS).map(([k, v]) => `<button data-k="${k}">${v.label}</button>`).join("")}</div>
      <div id="spec"></div>
      <div class="dropzone" id="drop" style="margin-top:14px">
        <p style="margin:0 0 8px"><b>CSV 파일을 여기에 끌어다 놓거나</b></p>
        <label class="btn btn-ghost" style="display:inline-flex;margin:0">파일 선택<input type="file" id="file" accept=".csv,text/csv" hidden /></label>
        <p class="hint">UTF-8 과 엑셀 기본(EUC-KR) 인코딩 모두 읽습니다.</p>
      </div>
      <div id="result" style="margin-top:16px"></div>
    </section>
    <section class="card">
      <h2>최근 업로드</h2>
      <div id="history"></div>
    </section>
  </div>`;

function renderSpec() {
  $$("#kinds button").forEach((b) => b.classList.toggle("on", b.dataset.k === kind));
  const k = KINDS[kind];
  $("#spec").innerHTML = `
    <p style="margin-top:0">${esc(k.desc)}</p>
    <div class="table-wrap"><table><thead><tr><th>열 제목</th><th>필수</th><th>설명</th></tr></thead><tbody>
      ${k.columns.map((c) => `<tr><td><code>${esc(c.header)}</code></td><td>${c.required ? "필수" : "선택"}</td><td class="muted">${esc(c.hint || (c.values ? c.values.join(" / ") : c.type === "code" ? "가구 명부의 코드 (예: NG-1001)" : ""))}</td></tr>`).join("")}
    </tbody></table></div>
    <button class="btn btn-ghost btn-sm" id="tpl" style="margin-top:10px">⬇ ${esc(k.label)} 양식 내려받기</button>`;
  $("#tpl").addEventListener("click", () => downloadText(`양식_${k.label.replace(/\s/g, "")}.csv`, templateCsv(kind)));
}

async function handleFile(file) {
  if (!file) return;
  fileName = file.name;
  const text = await readFileText(file);
  const households = await api.listHouseholds();
  const codeToId = new Map(households.map((h) => [h.code, h.id]));
  result = validate(kind, parseCsv(text), codeToId);
  renderResult();
}

function renderResult() {
  const box = $("#result");
  if (!result) return (box.innerHTML = "");
  if (result.headerError) {
    box.innerHTML = `<div class="warn-box"><b>${esc(fileName)}</b>: ${esc(result.headerError)}</div>`;
    return;
  }
  const { rows, errors, total } = result;
  box.innerHTML = `
    <h3>${esc(fileName)} 검증 결과</h3>
    <p>전체 <b>${total}</b>행 · <span class="ok-text">정상 ${rows.length}행</span> · <span class="error-text"><b>오류 ${errors.length}건</b></span></p>
    ${errors.length ? `
      <div class="table-wrap" style="max-height:320px;overflow:auto"><table><thead><tr><th class="num">행</th><th>열</th><th>값</th><th>문제</th></tr></thead><tbody>
      ${errors.slice(0, 200).map((e) => `<tr class="err-row"><td class="num">${e.line}</td><td>${esc(e.column)}</td><td><code>${esc(e.value)}</code></td><td>${esc(e.message)}</td></tr>`).join("")}
      </tbody></table></div>
      ${errors.length > 200 ? `<p class="hint">오류가 많아 처음 200건만 표시합니다.</p>` : ""}
      <p class="hint">오류 행은 건너뜁니다. 엑셀에서 고친 뒤 다시 올리면 덮어씁니다.</p>` : ""}
    <div class="row" style="margin-top:12px">
      <button class="btn" id="apply" ${rows.length ? "" : "disabled"}>정상 ${rows.length}행 반영하기</button>
      <button class="btn btn-ghost" id="cancel">취소</button>
    </div>`;
  $("#cancel").addEventListener("click", () => { result = null; renderResult(); $("#file").value = ""; });
  $("#apply").addEventListener("click", (e) => withBusy(e.target, apply));
}

async function apply() {
  const { rows, errors, total } = result;
  let ids = [];
  if (kind === "electricity" || kind === "water") {
    await api.upsertReadings(rows);
    ids = rows.map((r) => r.household_id);
  } else if (kind === "arrears") {
    await api.upsertArrears(rows);
    ids = rows.map((r) => r.household_id);
  } else {
    await api.upsertHouseholds(rows);
  }
  await api.logUpload({ kind, filename: fileName, total_rows: total, ok_rows: rows.length, error_rows: errors.length });
  // 영향받은 가구 위험 점수 다시 계산
  const n = ids.length ? await api.rescore([...new Set(ids)]) : await api.rescore();
  toast(`${rows.length}행 반영 완료 · ${n}가구 점수 재계산`);
  result = null;
  renderResult();
  $("#file").value = "";
  renderHistory();
}

async function renderHistory() {
  const list = await api.listUploads();
  $("#history").innerHTML = list.length
    ? `<ul class="feed">${list.map((u) => `<li><div><b>${esc(KINDS[u.kind]?.label || u.kind)}</b> <small>${fmtDate(u.created_at, true)}</small>
        <div>${esc(u.filename)}</div><div class="meta">정상 ${u.ok_rows} / 오류 ${u.error_rows} · ${esc(u.uploader_name || "")}</div></div></li>`).join("")}</ul>`
    : `<p class="muted">아직 업로드 기록이 없습니다.</p>`;
}

$("#kinds").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  kind = b.dataset.k;
  result = null;
  renderSpec();
  renderResult();
});
$("#file").addEventListener("change", (e) => handleFile(e.target.files[0]));
const drop = $("#drop");
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("drag"); });
drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("drag"); handleFile(e.dataTransfer.files[0]); });

renderSpec();
renderHistory();
