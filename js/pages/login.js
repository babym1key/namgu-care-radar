// 로그인 화면
//  - 데모 모드: 체험 계정 버튼
//  - 실서비스 모드: 이메일/비밀번호 로그인 + 관찰자 가입 신청
import { api, IS_DEMO_MODE } from "../api.js";
import { $, esc, qsParam, toast, withBusy } from "../util.js";

const app = $("#app");

function goNext(user) {
  const next = qsParam("next");
  if (next && /^[a-z]+\.html(\?.*)?$/.test(next)) location.href = next;
  else location.href = user.role === "officer" ? "dashboard.html" : "observe.html";
}

const head = `
  <div style="text-align:center;margin-bottom:18px">
    <div style="font-size:34px;color:var(--primary)" aria-hidden="true">◎</div>
    <h1>남구 돌봄 레이더</h1>
    <p class="muted" style="margin:0">고립 1인 가구 조기발견 시스템 · 대구광역시 남구</p>
  </div>`;

if (IS_DEMO_MODE) {
  app.innerHTML = `
    <div class="card narrow">
      ${head}
      <div class="warn-box" style="margin-bottom:14px">
        <b>데모 모드</b> — 아직 Supabase 가 연결되지 않아, 가상 데이터로 체험합니다.
        입력한 내용은 이 브라우저에만 저장됩니다.
      </div>
      <div class="stack" id="accounts">
        ${api.DEMO_ACCOUNTS.map((a) => `
          <button class="btn ${a.role === "officer" ? "" : "btn-ghost"} btn-block" data-id="${a.id}" style="flex-direction:column;align-items:flex-start;padding:12px 16px">
            <span>${esc(a.display_name)} — ${a.role === "officer" ? "공무원" : "관찰자"}</span>
            <small style="color:inherit;opacity:.8;font-weight:500">${esc(a.affiliation)}${a.dongs.length ? " · 담당 " + esc(a.dongs.join(", ")) : " · 전체 가구 관리"}</small>
          </button>`).join("")}
      </div>
    </div>`;
  app.querySelectorAll("[data-id]").forEach((b) =>
    b.addEventListener("click", async () => goNext(await api.demoSignIn(b.dataset.id)))
  );
} else {
  const existing = await api.getUser();
  if (existing && existing.role !== "pending") goNext(existing);

  app.innerHTML = `
    <div class="card narrow">
      ${head}
      <div class="seg" style="width:100%;margin-bottom:16px" role="tablist">
        <button class="on" data-tab="login" style="flex:1">로그인</button>
        <button data-tab="signup" style="flex:1">관찰자 가입 신청</button>
      </div>
      <form id="f-login">
        <div class="field"><label for="email">이메일</label><input id="email" type="email" autocomplete="username" required /></div>
        <div class="field"><label for="pw">비밀번호</label><input id="pw" type="password" autocomplete="current-password" required /></div>
        <button class="btn btn-block" style="margin-top:16px">로그인</button>
      </form>
      <form id="f-signup" hidden>
        <p class="hint" style="margin-top:0">통장·상인·배달원 등 이웃 관찰자로 가입합니다. 가입 후 동 행정복지센터 담당자가 승인하면 사용할 수 있습니다.</p>
        <div class="field"><label for="s-name">이름</label><input id="s-name" type="text" required /></div>
        <div class="field"><label for="s-aff">소속·역할</label><input id="s-aff" type="text" placeholder="예: 대명3동 12통 통장, ○○우유 배달" required /></div>
        <div class="field"><label for="s-email">이메일</label><input id="s-email" type="email" required /></div>
        <div class="field"><label for="s-pw">비밀번호 (8자 이상)</label><input id="s-pw" type="password" minlength="8" autocomplete="new-password" required /></div>
        <button class="btn btn-block" style="margin-top:16px">가입 신청</button>
      </form>
    </div>`;

  app.querySelectorAll("[data-tab]").forEach((b) =>
    b.addEventListener("click", () => {
      app.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("on", x === b));
      $("#f-login").hidden = b.dataset.tab !== "login";
      $("#f-signup").hidden = b.dataset.tab !== "signup";
    })
  );
  $("#f-login").addEventListener("submit", (e) => {
    e.preventDefault();
    withBusy(e.submitter, async () => goNext(await api.signIn($("#email").value.trim(), $("#pw").value)));
  });
  $("#f-signup").addEventListener("submit", (e) => {
    e.preventDefault();
    withBusy(e.submitter, async () => {
      await api.signUp($("#s-email").value.trim(), $("#s-pw").value, $("#s-name").value.trim(), $("#s-aff").value.trim());
      toast("가입 신청 완료! 이메일 인증 후, 담당자 승인을 기다려 주세요.");
      e.target.reset();
    });
  });
}
