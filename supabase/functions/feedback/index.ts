// 洋流航圖 · 意見回饋／聯絡我們（Edge Function：feedback）
// 訪客不需要登入，但每則意見都要通過：
//   0. 來源網域（ALLOWED_ORIGINS）＋蜜罐＋欄位檢查
//   1. Turnstile 真人驗證
//   2. 冷卻限制：同一 IP（雜湊後保存）或同一裝置，10 分鐘內只能送 1 則
//   3. 不雅字詞過濾：嚴重辱罵直接攔截；輕度不雅字詞照收，但自動歸到「垃圾」不打擾管理員
// 需要的 Secret：TURNSTILE_SECRET（必填）、ALLOWED_ORIGINS（選填）、FEEDBACK_SALT（選填，IP 雜湊用的鹽）
// 部署時請關閉「Verify JWT」。

import { createClient } from "npm:@supabase/supabase-js@2";

const CATEGORIES = ["feature", "data", "collab"];
const MIN_LEN = 10;
const MAX_LEN = 500;
const COOLDOWN_MIN = 10;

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

const charLen = (s: string) => Array.from(s.trim()).length;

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

    // 蜜罐：有填就假裝成功
    if (typeof body.website === "string" && body.website.trim() !== "") return reply({ ok: true });

    const category = String(body.category ?? "");
    const message = String(body.message ?? "").trim();
    const contact = String(body.contact ?? "").trim();
    const rawDevice = String(body.deviceId ?? "");
    const deviceId = /^[A-Za-z0-9-]{8,64}$/.test(rawDevice) ? rawDevice : "";
    if (!CATEGORIES.includes(category)) return reply({ error: "INVALID", field: "category" }, 400);
    if (charLen(message) < MIN_LEN || charLen(message) > MAX_LEN) return reply({ error: "INVALID", field: "message" }, 400);
    if (charLen(contact) > 100) return reply({ error: "INVALID", field: "contact" }, 400);

    // 1. Turnstile
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!(await verifyTurnstile(String(body.turnstileToken ?? ""), ip))) return reply({ error: "TURNSTILE_FAILED" }, 400);

    // 2. 冷卻限制（IP 只保存雜湊值，不保存原始 IP）
    const salt = Deno.env.get("FEEDBACK_SALT") ?? Deno.env.get("TURNSTILE_SECRET") ?? "";
    const sourceHash = ip ? await sha256(`${salt}:${ip}`) : "";
    const conds: string[] = [];
    if (sourceHash) conds.push(`source_hash.eq.${sourceHash}`);
    if (deviceId) conds.push(`device_id.eq.${deviceId}`);
    if (conds.length) {
      const since = new Date(Date.now() - COOLDOWN_MIN * 60 * 1000).toISOString();
      const { count, error } = await admin.from("feedback").select("id", { count: "exact", head: true })
        .gte("created_at", since).or(conds.join(","));
      if (error) throw error;
      if ((count ?? 0) > 0) return reply({ error: "COOLDOWN" }, 429);
    }

    // 3. 不雅字詞過濾
    const check = checkWords(`${message} ${contact}`);
    if (check.level === "block") return reply({ error: "PROFANITY" }, 422);

    const { error: insErr } = await admin.from("feedback").insert({
      category, message, contact,
      status: check.level === "flag" ? "spam" : "new",
      flagged: check.level === "flag" ? `用語不當（${check.word}）` : "",
      source_hash: sourceHash,
      device_id: deviceId,
      user_agent: (req.headers.get("user-agent") ?? "").slice(0, 200),
    });
    if (insErr) {
      if (String(insErr.message).includes("COOLDOWN")) return reply({ error: "COOLDOWN" }, 429);
      throw insErr;
    }
    return reply({ ok: true });
  } catch (e) {
    console.error(e);
    return reply({ error: "SERVER_ERROR" }, 500);
  }
});
