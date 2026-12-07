// 洋流航圖 · 店家相關貼文與新聞（Edge Function：shop-links）
// 訪客從店家詳情送出「相關貼文／新聞」連結，一律進入待審，管理員核准後才公開。
// 檢查順序：來源網域 → 蜜罐 → 欄位 → 嚴格白名單 → 標題不雅字詞 → Turnstile → 重複（去除追蹤參數）→ 每日 5 筆
// 需要的 Secret：TURNSTILE_SECRET（必填）、ALLOWED_ORIGINS（選填）、FEEDBACK_SALT（選填，IP 雜湊用的鹽）
// 部署時請關閉「Verify JWT」。

import { createClient } from "npm:@supabase/supabase-js@2";

// 綠燈網域（與 assets/util.js 的 TRUSTED_SOURCE_DOMAINS、submit 函式一致）
const TRUSTED_SOURCE_DOMAINS = [
  "facebook.com", "fb.com", "fb.watch", "instagram.com", "threads.net", "threads.com",
  "youtube.com", "youtu.be", "ptt.cc", "dcard.tw",
  "cna.com.tw", "pts.org.tw", "udn.com", "ltn.com.tw", "chinatimes.com", "ettoday.net", "setn.com",
  "tvbs.com.tw", "ftvnews.com.tw", "storm.mg", "thenewslens.com", "twreporter.org", "mirrormedia.mg",
  "cw.com.tw", "businesstoday.com.tw", "nownews.com", "newtalk.tw", "upmedia.mg", "rti.org.tw",
  "taipeitimes.com", "taiwannews.com.tw", "ctee.com.tw", "tw.news.yahoo.com", "today.line.me",
];

function isTrusted(u: string): boolean {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:" || x.username || x.password || x.port) return false;
    const h = x.hostname.toLowerCase().replace(/\.$/, "");
    return TRUSTED_SOURCE_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

// ---------- 連結比對鍵與平台判定（與 assets/util.js 相同） ----------
// 相關貼文／新聞連結：比對鍵（去除追蹤參數、統一網域）與平台判定
const LINK_TRACKING = /^(utm_[a-z_]+|fbclid|gclid|igsh|igshid|si|ref|ref_src|ref_url|mibextid|rdid|share_url|feature|from|_rdr|__tn__|__cft__.*|g_st|t|s)$/i;
const HOST_ALIAS: Record<string, string> = { 'fb.com': 'facebook.com', 'threads.com': 'threads.net' };

function linkHost(x: URL): string {
  const h = x.hostname.toLowerCase().replace(/\.$/, '').replace(/^(www|m|mobile|mbasic|web)\./, '');
  return HOST_ALIAS[h] || h;
}

function linkKey(u: string): string {
  let x: URL;
  try {
    x = new URL(String(u || '').trim());
  } catch {
    return '';
  }
  if (x.protocol !== 'https:') return '';
  const host = linkHost(x);
  const path = x.pathname.replace(/\/+$/, '');
  if (host === 'youtu.be') return `youtube.com/watch?v=${path.slice(1).split('/')[0]}`;
  if (host === 'youtube.com' && path.startsWith('/shorts/')) return `youtube.com/watch?v=${path.split('/')[2] || ''}`;
  const params = [...x.searchParams.entries()]
    .filter(([k]) => !LINK_TRACKING.test(k))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`);
  return `${host}${path}${params.length ? `?${params.join('&')}` : ''}`;
}

// 依網域判定平台：ig、threads、fb、youtube、ptt、dcard；其他綠燈網域（新聞媒體）為 news
function platformOf(u: string): string {
  let x: URL;
  try {
    x = new URL(String(u || '').trim());
  } catch {
    return '';
  }
  const h = linkHost(x);
  const is = (d: string) => h === d || h.endsWith(`.${d}`);
  if (is('instagram.com')) return 'ig';
  if (is('threads.net')) return 'threads';
  if (is('facebook.com') || is('fb.watch')) return 'fb';
  if (is('youtube.com') || is('youtu.be')) return 'youtube';
  if (is('ptt.cc')) return 'ptt';
  if (is('dcard.tw')) return 'dcard';
  return 'news';
}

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

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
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
    if (typeof body.website === "string" && body.website.trim() !== "") return reply({ ok: true, status: "created" });

    const shopId = String(body.shopId ?? "");
    const link = String(body.url ?? "").trim();
    const title = String(body.title ?? "").trim().replace(/\s+/g, " ");
    const rawDevice = String(body.deviceId ?? "");
    const deviceId = /^[A-Za-z0-9-]{8,64}$/.test(rawDevice) ? rawDevice : "";

    if (!/^[A-Za-z0-9_-]{1,40}$/.test(shopId)) return reply({ error: "NO_SHOP" }, 404);
    if (link.length < 10 || link.length > 500) return reply({ error: "INVALID", field: "url" }, 400);
    if (!isTrusted(link)) return reply({ error: "LINK_NOT_ALLOWED" }, 400);
    const n = Array.from(title).length;
    if (n < 4 || n > 40 || /https?:|www\./i.test(title)) return reply({ error: "INVALID", field: "title" }, 400);
    if (checkWords(title).level !== "ok") return reply({ error: "PROFANITY" }, 422);
    const key = linkKey(link);
    const platform = platformOf(link);
    if (!key) return reply({ error: "INVALID", field: "url" }, 400);

    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!(await verifyTurnstile(String(body.turnstileToken ?? ""), ip))) return reply({ error: "TURNSTILE_FAILED" }, 400);
    const salt = Deno.env.get("FEEDBACK_SALT") ?? Deno.env.get("TURNSTILE_SECRET") ?? "";
    const ipHash = ip ? await sha256(`${salt}:${ip}`) : "";

    const { data: status, error } = await admin.rpc("add_shop_link", {
      p_shop_id: shopId, p_url: link, p_url_key: key, p_title: title, p_platform: platform,
      p_ip_hash: ipHash, p_device_id: deviceId,
    });
    if (error) {
      const msg = String(error.message);
      if (msg.includes("DAILY_LIMIT")) return reply({ error: "DAILY_LIMIT" }, 429);
      if (msg.includes("NO_SHOP")) return reply({ error: "NO_SHOP" }, 404);
      throw error;
    }
    return reply({ ok: true, status, platform });
  } catch (e) {
    console.error(e);
    return reply({ error: "SERVER_ERROR" }, 500);
  }
});
