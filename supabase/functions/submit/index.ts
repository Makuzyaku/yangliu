// 洋流航圖 · 投稿新店家（Edge Function：submit）
// 前端無法直接寫入 submissions，只能經過這裡的檢查：
//   1. 來源網域（ALLOWED_ORIGINS）  2. 蜜罐欄位  3. Google 登入（拒絕匿名身分）  4. 封鎖名單
//   5. Turnstile 真人驗證  6. 欄位格式（368 行政區、Google Maps 嚴格白名單、佐證連結分級、
//      1～3 個類型、最多 8 個標籤、自訂類型／標籤的長度與不雅字詞過濾、選填座標）
//   7. 重複檢查（Google Maps 連結去除追蹤參數後比對、同縣市同區同名）＋ 每日 3 筆
//      投稿人勾選「這不是同一間店（例如不同分店）」時可以繼續送出，並在後台標示出來。
//      同一間店的多筆「待審」投稿不再擋下，交給後台自動分組合併審核。
// 需要的 Secret：TURNSTILE_SECRET（必填）、ALLOWED_ORIGINS（選填，逗號分隔）
// SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY 由 Supabase 自動提供。
// 部署時請關閉「Verify JWT」（函式內會自己驗證登入身分）。

import { createClient } from "npm:@supabase/supabase-js@2";

// 預設類型與標籤（與 assets/util.js、資料庫 preset_category_ids()／preset_tags() 一致）
const CATEGORIES = ["meal", "snack", "fastfood", "cafe", "dessert", "drink", "bakery", "bistro", "latenight",
  "bookstore", "culture", "lifestyle", "oldhouse", "arts", "beauty", "tattoo"];
const TAGS = ["有貓", "有狗", "寵物友善", "不限時", "有插座", "一人友善", "深夜營業", "素食友善",
  "早餐", "復古裝潢", "銅板價", "氣氛安靜", "老闆親切", "親子友善"];
const MAX_CATS = 3;
const MAX_TAGS = 8;
const DAILY_LIMIT = 3;

// 自訂類型／標籤：只能是文字、數字、空白與少數符號，不能放網址
const CUSTOM_RE = /^[\p{L}\p{N}][\p{L}\p{N} ·・&＆+\-]*$/u;
function validCustom(text: string, min: number, max: number): boolean {
  const n = Array.from(text).length;
  return n >= min && n <= max && CUSTOM_RE.test(text) && !/https?|www\.|\.(com|tw|net|org)/i.test(text);
}
const clean = (t: unknown) => String(t ?? "").trim().replace(/\s+/g, " ");

// ---------- 不雅字詞過濾（與 feedback 函式同一份清單） ----------
// 嚴重：直接攔截（不寫入資料庫）
const BLOCK_WORDS = [
  "幹你娘", "幹妳娘", "幹恁娘", "幹拎娘", "幹林娘", "淦你娘", "干你娘", "姦你娘", "ㄍㄋㄋ",
  "幹你老", "幹妳老", "操你", "操妳", "肏", "他媽的", "你媽的", "妳媽的", "你媽逼",
  "機掰", "雞掰", "機八", "雞巴", "機巴", "婊子", "賤人", "賤貨", "賤婊", "破麻",
  "去死", "死全家", "全家死", "吃屎", "王八蛋", "畜生", "畜牲", "支那",
  "fuck", "fuk", "fck", "motherfucker", "bitch", "cunt", "asshole", "nigger", "nigga",
];
// 輕度：照收但標記為垃圾
const FLAG_WORDS = [
  "靠北", "靠杯", "靠腰", "ㄎㄅ", "三小", "殺小", "廢物", "白癡", "白痴", "北七",
  "智障", "腦殘", "低能", "爛透", "shit", "wtf", "damn", "retard", "idiot", "stupid",
];

// 正規化：全形轉半形、小寫、移除空白／標點／符號／零寬字元，讓「幹 你 娘」「f.u.c.k」也能比對到
const normalize = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}\p{Cf}_]+/gu, "");

function checkWords(text: string): { level: "block" | "flag" | "ok"; word?: string } {
  const t = normalize(text);
  const b = BLOCK_WORDS.find((w) => t.includes(normalize(w)));
  if (b) return { level: "block", word: b };
  const f = FLAG_WORDS.find((w) => t.includes(normalize(w)));
  if (f) return { level: "flag", word: f };
  return { level: "ok" };
}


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

// 線上店家（與 assets/util.js 的 ONLINE_CITY／webUrl／webKey 一致）
const ONLINE_CITY = "線上店家";
const ONLINE_DISTRICT = "線上";
function webUrl(u: string): URL | null {
  const x = parseHttps(u);
  if (!x) return null;
  const h = x.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":")) return null;
  return x;
}
function webKey(u: string): string {
  const x = webUrl(u);
  if (!x) return "";
  return `${x.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "")}${x.pathname.replace(/\/+$/, "").toLowerCase()}`;
}

function sourceLevel(u: string): "trusted" | "unknown" | "invalid" {
  const x = parseHttps(u);
  if (!x) return "invalid";
  const h = x.hostname.toLowerCase().replace(/\.$/, "");
  return TRUSTED_SOURCE_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`)) ? "trusted" : "unknown";
}

// ---------- Google Maps 網址比對（與 assets/util.js 的 mapKey 相同） ----------
// Google Maps 網址比對鍵：去除追蹤參數（g_st、g_ep、entry、utm_* 等）、統一網域與結尾斜線；
// 地點頁網址若帶有 Google 地點代碼（!1s0x…:0x…）就直接用代碼比對。
const TRACKING_PARAM = /^(g_st|g_ep|entry|utm_[a-z_]+|ved|sa|skid|coh|shorturl|hl|gl|authuser|ucbcb|source|si|fbclid|igsh|igshid|lucs|rclk)$/i;

function mapKey(u: string): string {
  let x: URL;
  try {
    x = new URL(String(u || '').trim());
  } catch {
    return '';
  }
  if (x.protocol !== 'https:' && x.protocol !== 'http:') return '';
  let host = x.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  let path = x.pathname;
  try { path = decodeURIComponent(path); } catch { /* 保留原樣 */ }
  if (host === 'maps.google.com') { host = 'google.com'; path = `/maps${path === '/' ? '' : path}`; }
  const placeId = `${x.pathname}${x.search}`.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
  if (placeId) return `place:${placeId[1].toLowerCase()}`;
  if (path.startsWith('/maps/place/')) path = path.split('/@')[0].replace(/\/data=.*$/, '');
  path = path.replace(/\/+$/, '');
  const params = [...x.searchParams.entries()]
    .filter(([k]) => !TRACKING_PARAM.test(k))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`);
  return `${host}${path}${params.length ? `?${params.join('&')}` : ''}`;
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
    const online = city === ONLINE_CITY;
    // 線上店家：行政區固定為「線上」，不收座標
    const district = online ? ONLINE_DISTRICT : String(body.district ?? "").trim().replace(/臺/g, "台");
    // 類型：新版送 categories 陣列；舊版前台送單一 category 也接受
    const rawCats = Array.isArray(body.categories) ? body.categories : (body.category ? [body.category] : []);
    const categories = [...new Set(rawCats.map(clean).filter(Boolean))];
    const rawTags = Array.isArray(body.tags) ? body.tags : [];
    const tags = [...new Set(rawTags.map(clean).filter(Boolean))];
    const mapUrl = String(body.mapUrl ?? "").trim();
    const reason = String(body.reason ?? "").trim();
    const sourceUrl = String(body.sourceUrl ?? "").trim();

    const bad = (field: string) => reply({ error: "INVALID", field }, 400);
    if (charLen(name) < 1 || charLen(name) > 60) return bad("name");
    if (!online && !TW[city]) return bad("city");
    if (!online && !TW[city].includes(district)) return reply({ error: "BAD_DISTRICT", field: "district" }, 400);
    if (categories.length < 1 || categories.length > MAX_CATS) return bad("categories");
    if (categories.some((c) => !CATEGORIES.includes(c) && !validCustom(c, 2, 10))) return bad("categories");
    if (tags.length > MAX_TAGS) return bad("tags");
    if (tags.some((t) => !TAGS.includes(t) && !validCustom(t, 2, 12))) return bad("tags");
    const customText = [...categories.filter((c) => !CATEGORIES.includes(c)), ...tags.filter((t) => !TAGS.includes(t))].join(" ");
    if (customText && checkWords(customText).level !== "ok") return reply({ error: "PROFANITY" }, 422);
    // 店名與推薦原因：命中嚴重違禁詞直接攔截（輕微的仍交給人工審核）
    if (checkWords(name).level === "block" || checkWords(reason).level === "block") return reply({ error: "PROFANITY" }, 422);
    const category = categories.find((c) => CATEGORIES.includes(c)) ?? "other";
    if (mapUrl.length > 500 || !(online ? webUrl(mapUrl) : isGoogleMapsUrl(mapUrl))) return reply({ error: "BAD_MAP_URL", field: "mapUrl" }, 400);
    if (charLen(reason) < 15 || charLen(reason) > 500) return bad("reason");
    // 選填座標：兩個都要有、必須是數字，且落在台灣及離島的範圍內
    const toNum = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" ? null : Number(v));
    const lat = online ? null : toNum(body.lat);
    const lng = online ? null : toNum(body.lng);
    if ((lat === null) !== (lng === null)) return bad("coords");
    if (lat !== null && lng !== null) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 20.5 || lat > 27 || lng < 116.5 || lng > 122.5) return bad("coords");
    }
    let sourceLvl = "";
    if (sourceUrl) {
      sourceLvl = sourceLevel(sourceUrl);
      if (sourceUrl.length > 500 || sourceLvl === "invalid") return reply({ error: "BAD_SOURCE_URL", field: "sourceUrl" }, 400);
    }

    // 每日上限：先檢查，已達上限就不必再跑後面的重複比對查詢（寫入時資料庫觸發器仍會再擋一次）
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count, error: cntErr } = await admin.from("submissions").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).gte("created_at", since);
    if (cntErr) throw cntErr;
    if ((count ?? 0) >= DAILY_LIMIT) return reply({ error: "DAILY_LIMIT" }, 429);

    // 7. 重複檢查（已上架店家）
    const force = body.forceDifferent === true;
    let dupShop: { id: string; name: string; city: string; district: string } | null = null;

    // 7a. 連結相同（只比對同縣市的上架店家，不必掃描全台）：實體店比 Google Maps 地點、線上店家比網址
    const key = online ? webKey(mapUrl) : mapKey(mapUrl);
    const keyOf = online ? webKey : mapKey;
    if (key) {
      for (let from = 0; ; from += 1000) {
        const { data: rows, error } = await admin.from("shops").select("id, name, city, district, map_url")
          .eq("status", "approved").eq("city", city).neq("map_url", "").order("id").range(from, from + 999);
        if (error) throw error;
        const hit = (rows ?? []).find((r: { map_url: string }) => keyOf(r.map_url) === key);
        if (hit) { dupShop = { id: hit.id, name: hit.name, city: hit.city, district: hit.district }; break; }
        if (!rows || rows.length < 1000) break;
      }
      if (dupShop && !force) return reply({ error: "DUPLICATE_MAP", shop: dupShop }, 409);
    }

    // 7b. 同縣市同區、正規化後同名
    const { data: dups, error: dupErr } = await admin.rpc("find_duplicate", { p_city: city, p_district: district, p_name: name });
    if (dupErr) throw dupErr;
    const nameHit = (dups ?? []).find((d: { source: string }) => d.source === "shop") as { ref: string; name: string } | undefined;
    if (nameHit) {
      dupShop ||= { id: nameHit.ref, name: nameHit.name, city, district };
      if (!force) return reply({ error: "DUPLICATE", shop: dupShop }, 409);
    }

    const { error: insErr } = await admin.from("submissions").insert({
      user_id: user.id, user_email: user.email ?? null,
      city, district, name, category, categories, tags,
      map_url: mapUrl, reason, source_url: sourceUrl, source_level: sourceLvl, status: "pending",
      lat, lng,
      dup_ack: force && !!dupShop, dup_shop_id: force && dupShop ? dupShop.id : null,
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
