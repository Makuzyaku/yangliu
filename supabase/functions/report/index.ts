// 洋流航圖 · 回報歇業／資訊有誤（Edge Function：report）
// 回報只會寫進 reports 表給管理員查核，「不會」自動隱藏任何店家。
// 匿名身分也可以回報（前台會自動建立），但一樣要過 Turnstile，且每人每天最多 10 筆。
// 需要的 Secret：TURNSTILE_SECRET（必填）、ALLOWED_ORIGINS（選填）

import { createClient } from "npm:@supabase/supabase-js@2";

const KINDS = ["closed", "wrong", "other"];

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
    if (typeof body.website === "string" && body.website.trim() !== "") return reply({ ok: true });

    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: userData } = await admin.auth.getUser(jwt);
    const user = userData?.user;
    if (!user) return reply({ error: "NOT_SIGNED_IN" }, 401);

    const { data: banned } = await admin.from("banned_users").select("user_id").eq("user_id", user.id).maybeSingle();
    if (banned) return reply({ error: "BANNED" }, 403);

    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    if (!(await verifyTurnstile(String(body.turnstileToken ?? ""), ip))) return reply({ error: "TURNSTILE_FAILED" }, 400);

    const shopId = String(body.shopId ?? "");
    const kind = String(body.kind ?? "");
    const detail = String(body.detail ?? "").trim();
    if (!KINDS.includes(kind)) return reply({ error: "INVALID", field: "kind" }, 400);
    if (Array.from(detail).length > 300) return reply({ error: "INVALID", field: "detail" }, 400);
    if (kind !== "closed" && Array.from(detail).length < 5) return reply({ error: "INVALID", field: "detail" }, 400);

    const { data: shop } = await admin.from("shops").select("id").eq("id", shopId).eq("status", "approved").maybeSingle();
    if (!shop) return reply({ error: "NO_SHOP" }, 404);

    // 同一人對同一間店還有未處理的回報 → 不重複寫入
    const { data: existing } = await admin.from("reports").select("id")
      .eq("user_id", user.id).eq("shop_id", shopId).eq("status", "open").limit(1);
    if (existing && existing.length > 0) return reply({ ok: true, already: true });

    const { error: insErr } = await admin.from("reports").insert({ shop_id: shopId, kind, detail, user_id: user.id });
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
