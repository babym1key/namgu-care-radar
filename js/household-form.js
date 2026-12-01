// 가구 등록·수정 대화상자 (목록 화면과 상세 화면에서 함께 사용)
import { api } from "./api.js";
import { DONG_NAMES } from "./dongs.js";
import { $, esc, html, toast, withBusy } from "./util.js";

/**
 * @param {object|null} h 수정할 가구 (null 이면 새 가구)
 * @returns {Promise<string|null>} 저장된 가구 id (취소하면 null)
 */
export function openHouseholdForm(h = null) {
  return new Promise((resolve) => {
    const v = h || { code: "", name: "", birth_year: "", gender: "", dong: DONG_NAMES[0], address: "", phone: "", notes: "" };
    const dlg = html(`
      <dialog>
        <form method="dialog">
          <h2>${h ? "가구 정보 수정" : "가구 등록"}</h2>
          <div class="form-grid">
            <div><label>가구 코드 *</label><input name="code" type="text" required value="${esc(v.code)}" placeholder="예: NG-2001" /><div class="hint">AI 에는 이 코드만 전달됩니다.</div></div>
            <div><label>성명 *</label><input name="name" type="text" required value="${esc(v.name)}" /></div>
            <div><label>출생연도</label><input name="birth_year" type="number" min="1900" max="2026" value="${esc(v.birth_year ?? "")}" /></div>
            <div><label>성별</label><select name="gender"><option value="">-</option>${["여", "남"].map((g) => `<option ${v.gender === g ? "selected" : ""}>${g}</option>`).join("")}</select></div>
            <div><label>동 *</label><select name="dong" required>${DONG_NAMES.map((d) => `<option ${v.dong === d ? "selected" : ""}>${d}</option>`).join("")}</select></div>
            <div><label>연락처</label><input name="phone" type="text" value="${esc(v.phone ?? "")}" /></div>
          </div>
          <div class="field" style="margin-top:12px"><label>주소</label><input name="address" type="text" value="${esc(v.address ?? "")}" /></div>
          <div class="field"><label>비고</label><textarea name="notes" rows="2">${esc(v.notes ?? "")}</textarea></div>
          <div class="actions">
            <button type="button" class="btn btn-ghost" value="cancel">취소</button>
            <button type="submit" class="btn" value="ok">저장</button>
          </div>
        </form>
      </dialog>`);
    document.body.append(dlg);
    dlg.showModal();
    const close = (id) => { dlg.close(); dlg.remove(); resolve(id); };
    $('[value="cancel"]', dlg).addEventListener("click", () => close(null));
    dlg.addEventListener("cancel", () => close(null));
    $("form", dlg).addEventListener("submit", (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const data = Object.fromEntries(f.entries());
      data.birth_year = data.birth_year ? Number(data.birth_year) : null;
      if (h) data.id = h.id;
      withBusy(e.submitter, async () => {
        const id = await api.saveHousehold(data);
        toast("저장했습니다.");
        close(id);
      });
    });
  });
}
