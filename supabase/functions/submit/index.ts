// 洋流航圖 · 投稿新店家（Edge Function：submit）
// 前端無法直接寫入 submissions，只能經過這裡的檢查：
//   1. 來源網域（ALLOWED_ORIGINS）  2. 蜜罐欄位  3. Google 登入（拒絕匿名身分）  4. 封鎖名單
//   5. Turnstile 真人驗證  6. 欄位格式（368 行政區、Google Maps 嚴格白名單、佐證連結分級）
//   7. 重複檢查 + 每日 3 筆
// 需要的 Secret：TURNSTILE_SECRET（必填）、ALLOWED_ORIGINS（選填，逗號分隔）
// SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY 由 Supabase 自動提供。
// 部署時請關閉「Verify JWT」（函式內會自己驗證登入身分）。

import { createClient } from "npm:@supabase/supabase-js@2";

const CATEGORIES = ["meal", "snack", "cafe", "dessert", "culture", "lifestyle", "beauty"];
const TAGS = ["有貓", "素食", "深夜", "早餐", "獨立書店"];
const DAILY_LIMIT = 3;

// 全台 22 縣市 × 368 鄉鎮市區（與 assets/taiwan-districts.js 同一份資料）
const TW_RAW: Record<string, string> = {
  "台北市": "中正區 大同區 中山區 松山區 大安區 萬華區 信義區 士林區 北投區 內湖區 南港區 文山區",
  "新北市": "板橋區 三重區 中和區 永和區 新莊區 新店區 樹林區 鶯歌區 三峽區 淡水區 汐止區 瑞芳區 土城區 蘆洲區 五股區 泰山區 林口區 深坑區 石碇區 坪林區 三芝區 石門區 八里區 平溪區 雙溪區 貢寮區 金山區 萬里區 烏來區",
  "基隆市": "仁愛區 信義區 中正區 中山區 安樂區 暖暖區 七堵區",
  "桃園市": "桃園區 中壢區 大溪區 楊梅區 蘆竹區 大園區 龜山區 八德區 龍潭區 平鎮區 新屋區 觀音區 復興區",
  "新竹市": "東區 北區 香山區",
  "新竹縣": "竹北市 竹東鎮 新埔鎮 關西鎮 湖口鄉 新豐鄉 芎林鄉 橫山鄉 北埔鄉 寶山鄉 峨眉鄉 尖石鄉 五峰鄉",
  "苗栗縣": "苗栗市 頭份市 竹南鎮 後龍鎮 通霄鎮 苑裡鎮 卓蘭鎮 造橋鄉 西湖鄉 頭屋鄉 公館鄉 銅鑼鄉 三義鄉 大湖鄉 獅潭鄉 三灣鄉 南庄鄉 泰安鄉",
  "台中市": "中區 東區 南區 西區 北區 北屯區 西屯區 南屯區 太平區 大里區 霧峰區 烏日區 豐原區 后里區 石岡區 東勢區 和平區 新社區 潭子區 大雅區 神岡區 大肚區 沙鹿區 龍井區 梧棲區 清水區 大甲區 外埔區 大安區",
  "彰化縣": "彰化市 員林市 鹿港鎮 和美鎮 北斗鎮 溪湖鎮 田中鎮 二林鎮 線西鄉 伸港鄉 福興鄉 秀水鄉 花壇鄉 芬園鄉 大村鄉 埔鹽鄉 埔心鄉 永靖鄉 社頭鄉 二水鄉 田尾鄉 埤頭鄉 芳苑鄉 大城鄉 竹塘鄉 溪州鄉",
  "南投縣": "南投市 埔里鎮 草屯鎮 竹山鎮 集集鎮 名間鄉 鹿谷鄉 中寮鄉 魚池鄉 國姓鄉 水里鄉 信義鄉 仁愛鄉",
  "雲林縣": "斗六市 斗南鎮 虎尾鎮 西螺鎮 土庫鎮 北港鎮 古坑鄉 大埤鄉 莿桐鄉 林內鄉 二崙鄉 崙背鄉 麥寮鄉 東勢鄉 褒忠鄉 台西鄉 元長鄉 四湖鄉 口湖鄉 水林鄉",
  "嘉義市": "東區 西區",
  "嘉義縣": "太保市 朴子市 布袋鎮 大林鎮 民雄鄉 溪口鄉 新港鄉 六腳鄉 東石鄉 義竹鄉 鹿草鄉 水上鄉 中埔鄉 竹崎鄉 梅山鄉 番路鄉 大埔鄉 阿里山鄉",
  "台南市": "中西區 東區 南區 北區 安平區 安南區 永康區 歸仁區 新化區 左鎮區 玉井區 楠西區 南化區 仁德區 關廟區 龍崎區 官田區 麻豆區 佳里區 西港區 七股區 將軍區 學甲區 北門區 新營區 後壁區 白河區 東山區 六甲區 下營區 柳營區 鹽水區 善化區 大內區 山上區 新市區 安定區",
  "高雄市": "新興區 前金區 苓雅區 鹽埕區 鼓山區 旗津區 前鎮區 三民區 楠梓區 小港區 左營區 仁武區 大社區 岡山區 路竹區 阿蓮區 田寮區 燕巢區 橋頭區 梓官區 彌陀區 永安區 湖內區 鳳山區 大寮區 林園區 鳥松區 大樹區 旗山區 美濃區 六龜區 內門區 杉林區 甲仙區 桃源區 那瑪夏區 茂林區 茄萣區",
  "屏東縣": "屏東市 潮州鎮 東港鎮 恆春鎮 萬丹鄉 長治鄉 麟洛鄉 九如鄉 里港鄉 鹽埔鄉 高樹鄉 萬巒鄉 內埔鄉 竹田鄉 新埤鄉 枋寮鄉 新園鄉 崁頂鄉 林邊鄉 南州鄉 佳冬鄉 琉球鄉 車城鄉 滿州鄉 枋山鄉 三地門鄉 霧台鄉 瑪家鄉 泰武鄉 來義鄉 春日鄉 獅子鄉 牡丹鄉",
  "宜蘭縣": "宜蘭市 羅東鎮 蘇澳鎮 頭城鎮 礁溪鄉 壯圍鄉 員山鄉 冬山鄉 五結鄉 三星鄉 大同鄉 南澳鄉",
  "花蓮縣": "花蓮市 鳳林鎮 玉里鎮 新城鄉 吉安鄉 壽豐鄉 光復鄉 豐濱鄉 瑞穗鄉 富里鄉 秀林鄉 萬榮鄉 卓溪鄉",
  "台東縣": "台東市 成功鎮 關山鎮 卑南鄉 鹿野鄉 池上鄉 東河鄉 長濱鄉 太麻里鄉 大武鄉 綠島鄉 海端鄉 延平鄉 金峰鄉 達仁鄉 蘭嶼鄉",
  "澎湖縣": "馬公市 湖西鄉 白沙鄉 西嶼鄉 望安鄉 七美鄉",
  "金門縣": "金城鎮 金湖鎮 金沙鎮 金寧鄉 烈嶼鄉 烏坵鄉",
  "連江縣": "南竿鄉 北竿鄉 莒光鄉 東引鄉",
};
const TW: Record<string, string[]> = Object.fromEntries(Object.entries(TW_RAW).map(([k, v]) => [k, v.split(" ")]));

// 佐證來源「綠燈」網域（含子網域）。與 assets/util.js 的 TRUSTED_SOURCE_DOMAINS 一致。
const TRUSTED_SOURCE_DOMAINS = [
  "facebook.com", "fb.com", "fb.watch", "instagram.com", "threads.net", "threads.com",
  "youtube.com", "youtu.be", "ptt.cc", "dcard.tw",
  "cna.com.tw", "pts.org.tw", "udn.com", "ltn.com.tw", "chinatimes.com", "ettoday.net", "setn.com",
  "tvbs.com.tw", "ftvnews.com.tw", "storm.mg", "thenewslens.com", "twreporter.org", "mirrormedia.mg",
  "cw.com.tw", "businesstoday.com.tw", "nownews.com", "newtalk.tw", "upmedia.mg", "rti.org.tw",
  "taipeitimes.com", "taiwannews.com.tw", "ctee.com.tw", "tw.news.yahoo.com", "today.line.me",
];

const allowedOrigins = () => (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);

function corsHeaders(req: Request): Record<string, string> {
  const allowed = allowedOrigins();
  const origin = req.headers.get("Origin") ?? "";
  const allowOrigin = allowed.length === 0 ? "*" : (allowed.includes(origin) ? origin : allowed[0]);
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const charLen = (s: string) => Array.from(s.trim()).length;

function parseHttps(u: string): URL | null {
  try {
    const x = new URL(u.trim());
    if (x.protocol !== "https:" || x.username || x.password || x.port) return null;
    return x;
  } catch {
    return null;
  }
}

// Google Maps 嚴格白名單
function isGoogleMapsUrl(u: string): boolean {
  const x = parseHttps(u);
  if (!x) return false;
  const h = x.hostname.toLowerCase();
  if (h === "maps.app.goo.gl" || h === "maps.google.com") return true;
  if (h === "goo.gl" || h === "www.google.com") return x.pathname === "/maps" || x.pathname.startsWith("/maps/");
  return false;
}

function sourceLevel(u: string): "trusted" | "unknown" | "invalid" {
  const x = parseHttps(u);
  if (!x) return "invalid";
  const h = x.hostname.toLowerCase().replace(/\.$/, "");
  return TRUSTED_SOURCE_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`)) ? "trusted" : "unknown";
}

async function verifyTurnstile(token: string, ip: string | null): Promise<boolean> {
  const secret = Deno.env.get("TURNSTILE_SECRET");
  if (!secret) throw new Error("SERVER_MISCONFIGURED");
  if (!token) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const d = await r.json();
  return d.success === true;
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req);
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    // 1. 來源網域：有設定 ALLOWED_ORIGINS 時，其他網站送來的請求一律拒絕
    const allowed = allowedOrigins();
    const origin = req.headers.get("Origin");
    if (allowed.length && origin && !allowed.includes(origin)) return reply({ error: "FORBIDDEN_ORIGIN" }, 403);

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return reply({ error: "SERVER_MISCONFIGURED" }, 500);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return reply({ error: "INVALID", field: "body" }, 400);
    }

    // 2. 蜜罐：真人看不到這個欄位，有填就是機器人 → 假裝成功，不寫入
    if (typeof body.website === "string" && body.website.trim() !== "") return reply({ ok: true });

    // 3. 必須是 Google 登入（不接受匿名身分）
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: userData } = await admin.auth.getUser(jwt);
    const user = userData?.user;
    if (!user || user.is_anonymous) return reply({ error: "LOGIN_REQUIRED" }, 401);

    // 4. 封鎖名單
    const { data: banned } = await admin.from("banned_users").select("user_id").eq("user_id", user.id).maybeSingle();
    if (banned) return reply({ error: "BANNED" }, 403);

    // 5. Turnstile
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!(await verifyTurnstile(String(body.turnstileToken ?? ""), ip))) return reply({ error: "TURNSTILE_FAILED" }, 400);

    // 6. 欄位驗證
    const name = String(body.name ?? "").trim();
    const city = String(body.city ?? "").trim().replace(/臺/g, "台");
    const district = String(body.district ?? "").trim().replace(/臺/g, "台");
    const category = String(body.category ?? "");
    const mapUrl = String(body.mapUrl ?? "").trim();
    const reason = String(body.reason ?? "").trim();
    const sourceUrl = String(body.sourceUrl ?? "").trim();
    const tags = Array.isArray(body.tags) ? [...new Set(body.tags.map(String).filter((t) => TAGS.includes(t)))] : [];

    const bad = (field: string) => reply({ error: "INVALID", field }, 400);
    if (charLen(name) < 1 || charLen(name) > 60) return bad("name");
    if (!TW[city]) return bad("city");
    if (!TW[city].includes(district)) return reply({ error: "BAD_DISTRICT", field: "district" }, 400);
    if (!CATEGORIES.includes(category)) return bad("category");
    if (mapUrl.length > 500 || !isGoogleMapsUrl(mapUrl)) return reply({ error: "BAD_MAP_URL", field: "mapUrl" }, 400);
    if (charLen(reason) < 15 || charLen(reason) > 500) return bad("reason");
    let sourceLvl = "";
    if (sourceUrl) {
      sourceLvl = sourceLevel(sourceUrl);
      if (sourceUrl.length > 500 || sourceLvl === "invalid") return reply({ error: "BAD_SOURCE_URL", field: "sourceUrl" }, 400);
    }

    // 7. 重複檢查
    const { data: dups, error: dupErr } = await admin.rpc("find_duplicate", { p_city: city, p_district: district, p_name: name });
    if (dupErr) throw dupErr;
    if (dups?.some((d: { source: string }) => d.source === "shop")) return reply({ error: "DUPLICATE" }, 409);
    if (dups?.some((d: { source: string }) => d.source === "pending")) return reply({ error: "PENDING_DUPLICATE" }, 409);

    // 每日上限
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await admin.from("submissions").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).gte("created_at", since);
    if ((count ?? 0) >= DAILY_LIMIT) return reply({ error: "DAILY_LIMIT" }, 429);

    const { error: insErr } = await admin.from("submissions").insert({
      user_id: user.id, user_email: user.email ?? null,
      city, district, name, category, tags,
      map_url: mapUrl, reason, source_url: sourceUrl, source_level: sourceLvl, status: "pending",
    });
    if (insErr) {
      if (String(insErr.message).includes("DAILY_LIMIT")) return reply({ error: "DAILY_LIMIT" }, 429);
      throw insErr;
    }
    return reply({ ok: true, sourceLevel: sourceLvl });
  } catch (e) {
    console.error(e);
    return reply({ error: "SERVER_ERROR" }, 500);
  }
});
