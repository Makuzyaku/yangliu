// Supabase 連線、Turnstile 真人驗證、匿名身分與錯誤訊息

import { CONFIG } from './config.js';

export const sbEnabled = !!CONFIG.supabaseUrl && !CONFIG.supabaseUrl.startsWith('YOUR_')
  && !!CONFIG.supabaseKey && !CONFIG.supabaseKey.startsWith('YOUR_');

let clientPromise;
export function getClient() {
  if (!sbEnabled) return Promise.reject(new Error('NOT_CONFIGURED'));
  clientPromise ||= import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm').then(({ createClient }) =>
    createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    }));
  return clientPromise;
}

export async function getUser() {
  if (!sbEnabled) return null;
  const c = await getClient();
  const { data } = await c.auth.getSession();
  return data.session?.user || null;
}

// ---------- Turnstile ----------

let tsScript;
function loadTurnstile() {
  tsScript ||= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve(window.turnstile);
    s.onerror = () => { tsScript = null; reject(new Error('NETWORK')); };
    document.head.appendChild(s);
  });
  return tsScript;
}

// 跳出小視窗做一次真人驗證，回傳一次性 token
export async function getTurnstileToken() {
  if (!CONFIG.turnstileSiteKey || CONFIG.turnstileSiteKey.startsWith('YOUR_')) throw new Error('NOT_CONFIGURED');
  const ts = await loadTurnstile();
  const dlg = document.getElementById('tsDlg');
  const box = dlg.querySelector('.ts-box');
  box.innerHTML = '';
  dlg.showModal();
  let widgetId;
  try {
    return await new Promise((resolve, reject) => {
      dlg.querySelector('[data-ts-cancel]').onclick = () => reject(new Error('CANCELLED'));
      dlg.oncancel = (e) => { e.preventDefault(); reject(new Error('CANCELLED')); };
      widgetId = ts.render(box, {
        sitekey: CONFIG.turnstileSiteKey,
        theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        language: 'zh-tw',
        callback: (token) => resolve(token),
        'error-callback': () => reject(new Error('TURNSTILE_FAILED')),
        'expired-callback': () => reject(new Error('TURNSTILE_FAILED')),
      });
    });
  } finally {
    try { if (widgetId !== undefined) ts.remove(widgetId); } catch { /* ignore */ }
    dlg.close();
  }
}

// 沒有身分時，自動建立匿名身分（需要過一次 Turnstile）
export async function ensureSession() {
  const c = await getClient();
  const { data } = await c.auth.getSession();
  if (data.session) return data.session;
  const captchaToken = await getTurnstileToken();
  const { data: d2, error } = await c.auth.signInAnonymously({ options: { captchaToken } });
  if (error) throw error;
  return d2.session;
}

export async function boostShop(shopId) {
  await ensureSession();
  const c = await getClient();
  const { data, error } = await c.rpc('boost_shop', { p_shop_id: shopId });
  if (error) throw new Error(error.message || 'NETWORK');
  return data;
}

// 呼叫 Edge Function，把伺服器回傳的錯誤代碼轉成 Error
export async function invokeFn(name, body) {
  const c = await getClient();
  const { data, error } = await c.functions.invoke(name, { body });
  if (error) {
    let code = 'NETWORK';
    let payload = {};
    try {
      payload = await error.context.json();
      code = payload.error || code;
    } catch { /* ignore */ }
    const err = new Error(code);
    err.field = payload.field;
    err.data = payload;
    throw err;
  }
  return data;
}

// ---------- 錯誤訊息 ----------

const ERROR_TEXT = {
  NOT_CONFIGURED: '網站還沒連上資料庫，目前是唯讀模式',
  LOGIN_REQUIRED: '請先用 Google 登入再投稿',
  NOT_SIGNED_IN: '身分驗證失敗，請重新整理後再試',
  TURNSTILE_FAILED: '真人驗證沒有通過，請再試一次',
  CANCELLED: '已取消驗證',
  DAILY_LIMIT: '今天的次數用完了，明天再來',
  ALREADY_BOOSTED: '今天已經推過這間了，明天再推一把！',
  DUPLICATE: '這間店已經在名單上囉',
  LINK_NOT_ALLOWED: '只接受 IG、Threads、Facebook、YouTube、PTT、Dcard 與主要新聞媒體的連結',
  INVALID_TITLE: '標題需要 4～40 字',
  INVALID_LINK: '要公開的佐證連結格式不正確（標題 4～40 字、只接受白名單網站）',
  DUPLICATE_MAP: '這個 Google Maps 連結已經是網站上的店家了',
  MIXED_CITY: '同一組投稿的縣市不同，請先拆開個別審核',
  PENDING_DUPLICATE: '已經有人投稿這間店，正在審核中',
  BANNED: '這個帳號目前無法投稿或回報',
  INVALID: '有欄位格式不正確，請檢查後再送出',
  BAD_MAP_URL: '只接受 Google Maps 官方連結（maps.app.goo.gl、goo.gl/maps、www.google.com/maps、maps.google.com）',
  BAD_SOURCE_URL: '佐證連結需以 https:// 開頭',
  BAD_DISTRICT: '行政區不正確，請從選單選擇',
  COOLDOWN: '剛剛已經收到你的意見囉，請 10 分鐘後再送出',
  INVALID_TAG: '這不是可以直接補上的預設標籤',
  PRESET_TAG: '這是預設標籤，請直接勾選補充',
  ALREADY_TAGGED: '這間店已經有這個標籤了',
  INVALID_CATEGORY: '類型不正確（最多 3 個，自訂類型 2～10 字）',
  NOT_ACTIVE: '這筆紀錄已經撤銷過了',
  PROFANITY: '內容包含不友善的字詞，請調整用語後再送出 🙏',
  FORBIDDEN_ORIGIN: '這個網址不允許送出資料',
  NO_SHOP: '找不到這間店，可能已經下架',
  FORBIDDEN: '沒有管理員權限',
  NOT_PENDING: '這筆投稿已經處理過了',
  SERVER_MISCONFIGURED: '伺服器設定未完成（缺少 Turnstile 金鑰）',
  NETWORK: '連線失敗，請稍後再試',
};

export function errCode(e) {
  const msg = String(e?.message || e || '').trim();
  if (ERROR_TEXT[msg]) return msg;
  return Object.keys(ERROR_TEXT).find((k) => msg.includes(k)) || 'NETWORK';
}

export const errText = (e) => ERROR_TEXT[errCode(e)];
