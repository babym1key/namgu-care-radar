// 모든 화면 공통: 로그인 확인 + 상단 메뉴 그리기
import { api, IS_DEMO_MODE } from "./api.js";
import { $, esc, html } from "./util.js";

const OFFICER_MENU = [
  ["dashboard", "dashboard.html", "대시보드"],
  ["households", "households.html", "위험 가구"],
  ["observe", "observe.html", "관찰 입력"],
  ["upload", "upload.html", "데이터 올리기"],
  ["services", "services.html", "복지 서비스"],
  ["settings", "settings.html", "설정"],
];
const OBSERVER_MENU = [["observe", "observe.html", "관찰 입력"]];

/**
 * 화면 시작 시 호출
 * @param {{need:'officer'|'observer'|'any', active:string}} opt
 *   need='officer' : 공무원만 (관찰자는 관찰 화면으로 보냄)
 *   need='observer': 공무원·관찰자 모두 가능
 * @returns {Promise<object>} 로그인한 사용자
 */
export async function initPage({ need = "officer", active = "" } = {}) {
  const user = await api.getUser();
  if (!user) {
    location.replace("login.html?next=" + encodeURIComponent(location.pathname.split("/").pop() + location.search));
    throw new Error("로그인 필요");
  }
  if (user.role === "pending") {
    renderPending(user);
    throw new Error("승인 대기");
  }
  if (need === "officer" && user.role !== "officer") {
    location.replace("observe.html");
    throw new Error("권한 없음");
  }
  renderHeader(user, active);
  return user;
}

function renderHeader(user, active) {
  const menu = user.role === "officer" ? OFFICER_MENU : OBSERVER_MENU;
  const header = html(`
    <header class="topbar">
      <a class="brand" href="${user.role === "officer" ? "dashboard.html" : "observe.html"}">
        <span class="brand-mark" aria-hidden="true">◎</span> 남구 돌봄 레이더
      </a>
      <button class="menu-toggle" aria-label="메뉴 열기" aria-expanded="false">☰</button>
      <nav class="nav">
        ${menu.map(([k, href, label]) => `<a href="${href}" class="${k === active ? "on" : ""}">${label}</a>`).join("")}
      </nav>
      <div class="who">
        <span class="who-name">${esc(user.display_name)} <small>${user.role === "officer" ? "공무원" : "관찰자"}</small></span>
        <button class="btn btn-ghost btn-sm" id="logout">로그아웃</button>
      </div>
    </header>`);
  document.body.prepend(header);
  if (IS_DEMO_MODE) {
    header.after(html(`<div class="demo-banner">데모 모드 · 모든 이름·주소·연락처는 <b>가상</b>이며 이 브라우저에만 저장됩니다.</div>`));
  }
  $(".menu-toggle", header).addEventListener("click", (e) => {
    const open = header.classList.toggle("open");
    e.currentTarget.setAttribute("aria-expanded", String(open));
  });
  $("#logout", header).addEventListener("click", async () => {
    await api.signOut();
    location.href = "login.html";
  });
}

function renderPending(user) {
  document.body.innerHTML = `
    <main class="center-page">
      <div class="card narrow">
        <h1>승인 대기 중</h1>
        <p>${esc(user.email || "")} 계정은 아직 담당 공무원의 승인을 받지 않았습니다.</p>
        <p class="muted">동 행정복지센터에 연락해 역할(관찰자)과 담당 동을 지정받으면 이용할 수 있습니다.</p>
        <button class="btn" id="logout">로그아웃</button>
      </div>
    </main>`;
  $("#logout").addEventListener("click", async () => {
    await api.signOut();
    location.href = "login.html";
  });
}
