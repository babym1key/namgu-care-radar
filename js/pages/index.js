// 첫 화면: 로그인 상태와 역할에 따라 알맞은 화면으로 이동
import { api } from "../api.js";

const user = await api.getUser();
if (!user) location.replace("login.html");
else if (user.role === "officer") location.replace("dashboard.html");
else location.replace("observe.html");
