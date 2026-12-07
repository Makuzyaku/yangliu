// 洋流航圖 · 群眾協作補標籤（Edge Function：shop-tags）
// 兩種動作：
//   action = "add"     從「預設標籤」補充（免審核、立即生效）
//                      → 白名單驗證、不可重複、Turnstile、同一 IP（雜湊）或裝置每天最多 5 個
//   action = "suggest" 建議新的特色標籤（需管理員審核）
//                      → Turnstile、不雅字詞過濾、2～12 字、同一來源每天最多 10 則
// 需要的 Secret：TURNSTILE_SECRET（必填）、ALLOWED_ORIGINS（選填）、FEEDBACK_SALT（選填，IP 雜湊用的鹽）
// 部署時請關閉「Verify JWT」。

import { createClient } from "npm:@supabase/supabase-js@2";

// 預設標籤白名單（與 assets/util.js 的 TAGS、資料庫 preset_tags() 一致）
const PRESET_TAGS = [
  "有貓", "有狗", "寵物友善", "不限時", "有插座", "一人友善", "深夜營業", "素食友善",
  "早餐", "復古裝潢", "銅板價", "氣氛安靜", "老闆親切", "親子友善",
];
const MAX_ADD_PER_REQUEST = 5;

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


// 自訂標籤：只能是文字、數字、空白與少數符號，不能放網址
const CUSTOM_RE = /^[\p{L}\p{N}][\p{L}\p{N} ·・&＆+\-]*$/u;
function validCustom(text: string, min: number, max: number): boolean {
  const n = Array.from(text).length;
  return n >= min && n <= max && CUSTOM_RE.test(text) && !/https?|www\.|\.(com|tw|net|org)/i.test(text);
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

const errCode = (e: unknown) => String((e as { message?: string })?.message ?? e);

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
    if (typeof body.website === "string" && body.website.trim() !== "") return reply({ ok: true, tags: [], added: [] });

    const action = String(body.action ?? "");
    const shopId = String(body.shopId ?? "");
    const rawDevice = String(body.deviceId ?? "");
    const deviceId = /^[A-Za-z0-9-]{8,64}$/.test(rawDevice) ? rawDevice : "";
    if (!["add", "suggest"].includes(action)) return reply({ error: "INVALID", field: "action" }, 400);
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(shopId)) return reply({ error: "NO_SHOP" }, 404);

    // 先驗證輸入，避免浪費 Turnstile
    let addTags: string[] = [];
    let suggestion = "";
    if (action === "add") {
      addTags = Array.isArray(body.tags) ? [...new Set(body.tags.map((t) => String(t).trim()))] : [];
      if (addTags.length < 1 || addTags.length > MAX_ADD_PER_REQUEST) return reply({ error: "INVALID", field: "tags" }, 400);
      if (addTags.some((t) => !PRESET_TAGS.includes(t))) return reply({ error: "INVALID_TAG" }, 400);
    } else {
      suggestion = String(body.tag ?? "").trim().replace(/\s+/g, " ");
      if (!validCustom(suggestion, 2, 12)) return reply({ error: "INVALID", field: "tag" }, 400);
      if (PRESET_TAGS.includes(suggestion)) return reply({ error: "PRESET_TAG" }, 400);
      if (checkWords(suggestion).level !== "ok") return reply({ error: "PROFANITY" }, 422);
    }

    // Turnstile
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!(await verifyTurnstile(String(body.turnstileToken ?? ""), ip))) return reply({ error: "TURNSTILE_FAILED" }, 400);

    const salt = Deno.env.get("FEEDBACK_SALT") ?? Deno.env.get("TURNSTILE_SECRET") ?? "";
    const ipHash = ip ? await sha256(`${salt}:${ip}`) : "";

    const { data: shop } = await admin.from("shops").select("id, tags").eq("id", shopId).eq("status", "approved").maybeSingle();
    if (!shop) return reply({ error: "NO_SHOP" }, 404);

    if (action === "add") {
      const added: string[] = [];
      const skipped: string[] = [];
      let limited = false;
      let tags: string[] = shop.tags ?? [];
      for (const t of addTags) {
        const { data, error } = await admin.rpc("add_crowd_tag", { p_shop_id: shopId, p_tag: t, p_ip_hash: ipHash, p_device_id: deviceId });
        if (error) {
          const code = errCode(error);
          if (code.includes("ALREADY_TAGGED")) { skipped.push(t); continue; }
          if (code.includes("DAILY_LIMIT")) { limited = true; break; }
          throw error;
        }
        tags = data as string[];
        added.push(t);
      }
      if (!added.length && limited) return reply({ error: "DAILY_LIMIT" }, 429);
      if (!added.length && skipped.length) {
        const { data: fresh } = await admin.from("shops").select("tags").eq("id", shopId).maybeSingle();
        tags = fresh?.tags ?? tags;
      }
      return reply({ ok: true, tags, added, skipped, limited });
    }

    // suggest
    if ((shop.tags ?? []).includes(suggestion)) return reply({ error: "ALREADY_TAGGED" }, 409);
    const { data: status, error } = await admin.rpc("suggest_tag", { p_shop_id: shopId, p_tag: suggestion, p_ip_hash: ipHash, p_device_id: deviceId });
    if (error) {
      if (errCode(error).includes("DAILY_LIMIT")) return reply({ error: "DAILY_LIMIT" }, 429);
      throw error;
    }
    return reply({ ok: true, status });
  } catch (e) {
    console.error(e);
    return reply({ error: "SERVER_ERROR" }, 500);
  }
});
