// 洋流航圖 · 投稿新店家（Edge Function：submit）
// 前端無法直接寫入 submissions，只能經過這裡的五道檢查：
//   1. 蜜罐欄位  2. Google 登入（拒絕匿名身分）  3. 封鎖名單
//   4. Turnstile 真人驗證  5. 欄位格式 + 重複 + 每日 3 筆
// 需要的 Secret：TURNSTILE_SECRET（必填）、ALLOWED_ORIGINS（選填，逗號分隔）
// SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY 由 Supabase 自動提供。

import { createClient } from "npm:@supabase/supabase-js@2";

const CATEGORIES = ["meal", "snack", "cafe", "dessert", "culture", "lifestyle", "beauty"];
const TAGS = ["有貓", "素食", "深夜", "早餐", "獨立書店"];
const CITIES = ["台北市", "新北市", "基隆市", "桃園市", "新竹市", "新竹縣", "苗栗縣", "台中市", "彰化縣", "南投縣", "雲林縣", "嘉義市", "嘉義縣", "台南市", "高雄市", "屏東縣", "宜蘭縣", "花蓮縣", "台東縣", "澎湖縣", "金門縣", "連江縣"];
const DAILY_LIMIT = 3;

function corsHeaders(req: Request): Record<string, string> {
  const allowed = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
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

function isHttpsUrl(u: string): URL | null {
  try {
    const x = new URL(u);
    return x.protocol === "https:" ? x : null;
  } catch {
    return null;
  }
}

function isGoogleMapsUrl(u: string): boolean {
  const x = isHttpsUrl(u);
  if (!x) return false;
  const h = x.hostname.toLowerCase();
  if (h === "maps.app.goo.gl") return true;
  if (h === "goo.gl") return x.pathname.startsWith("/maps");
  if (/^(www\.|maps\.)?google\.com(\.tw)?$/.test(h)) return h.startsWith("maps.") || x.pathname.startsWith("/maps");
  return false;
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

    // 1. 蜜罐：真人看不到這個欄位，有填就是機器人 → 假裝成功，不寫入
    if (typeof body.website === "string" && body.website.trim() !== "") return reply({ ok: true });

    // 2. 必須是 Google 登入（不接受匿名身分）
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: userData } = await admin.auth.getUser(jwt);
    const user = userData?.user;
    if (!user || user.is_anonymous) return reply({ error: "LOGIN_REQUIRED" }, 401);

    // 3. 封鎖名單
    const { data: banned } = await admin.from("banned_users").select("user_id").eq("user_id", user.id).maybeSingle();
    if (banned) return reply({ error: "BANNED" }, 403);

    // 4. Turnstile
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!(await verifyTurnstile(String(body.turnstileToken ?? ""), ip))) return reply({ error: "TURNSTILE_FAILED" }, 400);

    // 5. 欄位驗證
    const name = String(body.name ?? "").trim();
    const city = String(body.city ?? "").trim().replace(/臺/g, "台");
    const district = String(body.district ?? "").trim();
    const category = String(body.category ?? "");
    const mapUrl = String(body.mapUrl ?? "").trim();
    const reason = String(body.reason ?? "").trim();
    const sourceUrl = String(body.sourceUrl ?? "").trim();
    const tags = Array.isArray(body.tags) ? [...new Set(body.tags.map(String).filter((t) => TAGS.includes(t)))] : [];

    const bad = (field: string) => reply({ error: "INVALID", field }, 400);
    if (charLen(name) < 1 || charLen(name) > 60) return bad("name");
    if (!CITIES.includes(city)) return bad("city");
    if (!/^[一-鿿]{1,4}[區鄉鎮市]$/.test(district)) return bad("district");
    if (!CATEGORIES.includes(category)) return bad("category");
    if (mapUrl.length > 500 || !isGoogleMapsUrl(mapUrl)) return bad("mapUrl");
    if (charLen(reason) < 15 || charLen(reason) > 500) return bad("reason");
    if (sourceUrl && (sourceUrl.length > 500 || !isHttpsUrl(sourceUrl))) return bad("sourceUrl");

    // 重複檢查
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
      map_url: mapUrl, reason, source_url: sourceUrl, status: "pending",
    });
    if (insErr) {
      if (String(insErr.message).includes("DAILY_LIMIT")) return reply({ error: "DAILY_LIMIT" }, 429);
      throw insErr;
    }
    return reply({ ok: true });
  } catch (e) {
    console.error(e);
    return reply({ error: "SERVER_ERROR" }, 500);
  }
});
