// 洋流航圖 · 網站設定
// 這三個值都是「公開」金鑰，放在前端是正常且安全的（真正的權限由資料庫 RLS 控管）。
// 還沒填之前，網站會以「唯讀模式」運作：可以瀏覽、收藏、登陸、產圖，但不能推一把與投稿。

export const CONFIG = {
  // Supabase → Project Settings → API：Project URL
  supabaseUrl: 'YOUR_SUPABASE_URL',
  // Supabase → Project Settings → API Keys：Publishable key（或舊版 anon public key）
  supabaseKey: 'YOUR_SUPABASE_PUBLISHABLE_KEY',
  // Cloudflare → Turnstile → 你的網站：Site Key
  turnstileSiteKey: 'YOUR_TURNSTILE_SITE_KEY',
};
