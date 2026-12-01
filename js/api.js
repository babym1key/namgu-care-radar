// 데이터 접근 창구: config.js 설정에 따라 데모 또는 Supabase 백엔드를 고릅니다.
// 화면 코드는 항상  import { api } from "./api.js"  만 쓰면 됩니다.
import { IS_DEMO } from "./config.js";

export const api = IS_DEMO ? await import("./backend-demo.js") : await import("./backend-supabase.js");
export const IS_DEMO_MODE = IS_DEMO;
