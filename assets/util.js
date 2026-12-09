// 共用常數與小工具

import { CITY_LIST } from './taiwan-districts.js';

// ---------- 類型與標籤（與 Edge Functions、003_upgrade.sql 的清單一致） ----------

// 預設類型（id 永久不變；label 可以調整）
export const CATEGORIES = [
  { id: 'meal', label: '正餐', emoji: '🍚' },
  { id: 'snack', label: '小吃', emoji: '🥟' },
  { id: 'fastfood', label: '快餐店', emoji: '🍱' },
  { id: 'cafe', label: '咖啡廳', emoji: '☕' },
  { id: 'dessert', label: '甜點飲品', emoji: '🍧' },
  { id: 'drink', label: '手搖', emoji: '🧋' },
  { id: 'bakery', label: '烘焙麵包', emoji: '🥐' },
  { id: 'bistro', label: '餐酒館', emoji: '🍷' },
  { id: 'latenight', label: '深夜食堂', emoji: '🏮' },
  { id: 'bookstore', label: '獨立書店', emoji: '📚' },
  { id: 'culture', label: '文創小店', emoji: '🎨' },
  { id: 'lifestyle', label: '選物店', emoji: '🧺' },
  { id: 'oldhouse', label: '老屋空間', emoji: '🏚️' },
  { id: 'arts', label: '藝文展演', emoji: '🎭' },
  { id: 'beauty', label: '美髮養生', emoji: '💈' },
  { id: 'tattoo', label: '刺青', emoji: '🖋️' },
];
export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
export const MAX_CATS = 3;

// 舊名稱 → id（匯入舊資料或手打中文時使用）
const CAT_ALIASES = { 書店文創: 'culture', 生活選物: 'lifestyle', 甜點烘焙: 'bakery', 甜點: 'dessert', 其他: 'other' };

// 類型顯示資訊：預設類型用 emoji＋名稱；自訂類型直接顯示文字
export function catInfo(c) {
  if (CAT[c]) return CAT[c];
  if (c === 'other') return { id: 'other', label: '其他', emoji: '🏷️' };
  return { id: c, label: c, emoji: '🏷️', custom: true };
}

// 把「咖啡廳」「cafe」「黑膠唱片行」轉成要存的值（預設類型存 id，自訂類型存文字）
export function toCategoryValue(text) {
  const t = String(text || '').trim();
  if (CAT[t]) return t;
  const byLabel = CATEGORIES.find((c) => c.label === t);
  if (byLabel) return byLabel.id;
  return CAT_ALIASES[t] || t;
}

// 預設特色標籤
export const TAGS = [
  { id: '有貓', emoji: '🐱' },
  { id: '有狗', emoji: '🐶' },
  { id: '寵物友善', emoji: '🐾' },
  { id: '不限時', emoji: '⏳' },
  { id: '有插座', emoji: '🔌' },
  { id: '一人友善', emoji: '🧍' },
  { id: '深夜營業', emoji: '🌙' },
  { id: '素食友善', emoji: '🌱' },
  { id: '早餐', emoji: '🍳' },
  { id: '復古裝潢', emoji: '🪑' },
  { id: '銅板價', emoji: '🪙' },
  { id: '氣氛安靜', emoji: '🤫' },
  { id: '老闆親切', emoji: '😊' },
  { id: '親子友善', emoji: '👶' },
];
export const TAG_EMOJI = Object.fromEntries(TAGS.map((t) => [t.id, t.emoji]));
export const PRESET_TAG_SET = new Set(TAGS.map((t) => t.id));

// ---------- 回報問題（可複選） ----------
// 存進 reports.detail 時會在最前面加上「［問題：類型不對、標籤不對］」，後面接補充說明；
// 不需要改資料表。舊的回報沒有這段前綴，會被當成舊格式（只看 kind）。
// 與 supabase/functions/report/index.ts 的 ISSUES 一致。
export const REPORT_ISSUES = [
  { code: 'closed', label: '已歇業／找不到', emoji: '🚪' },
  { code: 'category', label: '類型不對', emoji: '🏷️' },
  { code: 'tags', label: '標籤不對', emoji: '🔖' },
  { code: 'name', label: '店名有誤', emoji: '✏️' },
  { code: 'area', label: '縣市／行政區有誤', emoji: '🗺️' },
  { code: 'map', label: '地圖連結／座標有誤', emoji: '📍' },
  { code: 'note', label: '備註或其他資訊有誤', emoji: '📝' },
];
const ISSUE_BY_LABEL = Object.fromEntries(REPORT_ISSUES.map((i) => [i.label, i.code]));
export const REPORT_NOTE_MAX = 200;
export function buildReportDetail(codes, note) {
  const labels = REPORT_ISSUES.filter((i) => codes.includes(i.code)).map((i) => i.label);
  const n = String(note || '').trim();
  return `［問題：${labels.join('、')}］${n ? `\n${n}` : ''}`;
}
export function parseReportDetail(detail) {
  const m = /^［問題：([^］]*)］\n?/.exec(String(detail || ''));
  if (!m) return { issues: [], note: String(detail || ''), legacy: true };
  const issues = m[1].split('、').map((l) => ISSUE_BY_LABEL[l.trim()]).filter(Boolean);
  return { issues, note: String(detail).slice(m[0].length), legacy: false };
}
export const MAX_TAGS = 8;

// 自訂類型／標籤：只能是文字、數字、空白與少數符號（不能放網址）
const CUSTOM_RE = /^[\p{L}\p{N}][\p{L}\p{N} ·・&＆+\-]*$/u;
export function validCustom(text, min, max) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  const n = Array.from(t).length;
  return n >= min && n <= max && CUSTOM_RE.test(t) && !/https?|www\.|\.(com|tw|net|org)/i.test(t);
}

export const CITIES = CITY_LIST;

export const DEFAULT_CITY = '台北市';

export const normCity = (s) => String(s || '').trim().replace(/臺/g, '台');

// 店名比對鍵：全形轉半形、小寫、去空白與標點符號
export const nameKey = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');

export const charLen = (s) => Array.from(String(s || '').trim()).length;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- 連結安全（與 supabase/functions/submit/index.ts 的規則一致） ----------

function parseHttps(u) {
  try {
    const x = new URL(String(u || '').trim());
    if (x.protocol !== 'https:' || x.username || x.password || x.port) return null;
    return x;
  } catch {
    return null;
  }
}

export const isHttpsUrl = (u) => !!parseHttps(u);

// Google Maps 嚴格白名單：maps.app.goo.gl、goo.gl/maps、www.google.com/maps、maps.google.com
export function isGoogleMapsUrl(u) {
  const x = parseHttps(u);
  if (!x) return false;
  const h = x.hostname.toLowerCase();
  if (h === 'maps.app.goo.gl' || h === 'maps.google.com') return true;
  if (h === 'goo.gl' || h === 'www.google.com') return x.pathname === '/maps' || x.pathname.startsWith('/maps/');
  return false;
}

// 佐證來源「綠燈」網域（含其子網域，例如 m.facebook.com、news.ltn.com.tw）
export const TRUSTED_SOURCE_DOMAINS = [
  'facebook.com', 'fb.com', 'fb.watch', 'instagram.com', 'threads.net', 'threads.com',
  'youtube.com', 'youtu.be', 'ptt.cc', 'dcard.tw',
  'cna.com.tw', 'pts.org.tw', 'udn.com', 'ltn.com.tw', 'chinatimes.com', 'ettoday.net', 'setn.com',
  'tvbs.com.tw', 'ftvnews.com.tw', 'storm.mg', 'thenewslens.com', 'twreporter.org', 'mirrormedia.mg',
  'cw.com.tw', 'businesstoday.com.tw', 'nownews.com', 'newtalk.tw', 'upmedia.mg', 'rti.org.tw',
  'taipeitimes.com', 'taiwannews.com.tw', 'ctee.com.tw', 'tw.news.yahoo.com', 'today.line.me',
];

// 回傳 'trusted'（綠燈）、'unknown'（黃燈）或 'invalid'（格式錯誤）
export function sourceLevel(u) {
  const x = parseHttps(u);
  if (!x) return 'invalid';
  const h = x.hostname.toLowerCase().replace(/\.$/, '');
  return TRUSTED_SOURCE_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`)) ? 'trusted' : 'unknown';
}

// 導航連結：優先用通過白名單的 mapUrl；沒有時，有座標就用座標，否則用店名搜尋
// ---------- 線上店家 ----------
// 以虛擬地區相容既有資料表：city＝「線上店家」、district＝「線上」、lat／lng 留空，
// map_url 改存官網、IG、Threads、賣貨便或電商網址。
export const ONLINE_CITY = '線上店家';
export const ONLINE_DISTRICT = '線上';
export const isOnline = (s) => String(s?.city || '').trim() === ONLINE_CITY;

// 線上店家網址：只接受 https、不可帶帳密或連接埠、主機名稱要像正常網域（不接受 IP）
export function webUrl(u) {
  try {
    const x = new URL(String(u || '').trim());
    if (x.protocol !== 'https:' || x.username || x.password || x.port) return null;
    const h = x.hostname.toLowerCase().replace(/\.$/, '');
    if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':')) return null;
    return x;
  } catch {
    return null;
  }
}
// 比對重複用：網域（去掉 www.）＋路徑（去掉結尾斜線），忽略追蹤參數
export function webKey(u) {
  const x = webUrl(u);
  if (!x) return '';
  return `${x.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')}${x.pathname.replace(/\/+$/, '').toLowerCase()}`;
}
export const webHost = (u) => webUrl(u)?.hostname.replace(/^www\./, '') || '';

// 卡片／詳情的主要按鈕：實體店→Google 地圖導航；線上店家→官網／賣場（網址不合格時回傳空字串）
export function shopLinkUrl(shop) {
  if (isOnline(shop)) return webUrl(shop.mapUrl ?? shop.map_url) ? String(shop.mapUrl ?? shop.map_url).trim() : '';
  return mapsUrl(shop);
}

export function mapsUrl(shop) {
  if (shop.mapUrl && isGoogleMapsUrl(shop.mapUrl)) return shop.mapUrl;
  if (hasCoords(shop)) return `https://www.google.com/maps/search/?api=1&query=${shop.lat},${shop.lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.city}${shop.district}${shop.name}`)}`;
}

// ---------- 座標 ----------

export const hasCoords = (s) => Number.isFinite(s?.lat) && Number.isFinite(s?.lng);
export const validLatLng = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
// 台灣本島與離島的大致範圍（投稿時用來擋掉明顯填錯的座標）
export const inTaiwan = (lat, lng) => lat >= 20.5 && lat <= 27 && lng >= 116.5 && lng <= 122.5;

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';
const round6 = (n) => Math.round(n * 1e6) / 1e6;

// 從 Google Maps 網址擷取座標：!3d緯度!4d經度（地點本身，最準）→ @緯度,經度（畫面中心）→ query=／q=／ll=緯度,經度
// 短網址（maps.app.goo.gl）不含座標，無法擷取。
export function coordsFromMapUrl(u) {
  let t = String(u || '');
  try { t = decodeURIComponent(t); } catch { /* 保留原樣 */ }
  const pats = [
    new RegExp(`!3d${NUM}!4d${NUM}`),
    new RegExp(`@${NUM},${NUM}`),
    new RegExp(`[?&](?:query|q|ll|center|destination)=${NUM}\\s*,\\s*${NUM}`),
  ];
  for (const re of pats) {
    const m = t.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (validLatLng(lat, lng)) return { lat: round6(lat), lng: round6(lng) };
    }
  }
  return null;
}

// 拆分「25.0339, 121.5644」這種貼上的座標
export function parseLatLngPair(text) {
  const m = String(text || '').trim().match(new RegExp(`^\\(?\\s*${NUM}\\s*[,，\\s]\\s*${NUM}\\s*\\)?$`));
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return validLatLng(lat, lng) ? { lat, lng } : null;
}

// 讓一組「緯度／經度」輸入框支援直接貼上「緯度, 經度」：自動拆到兩欄
export function bindLatLngInputs(latInput, lngInput, onChange = () => {}) {
  const handle = (e) => {
    const pair = parseLatLngPair(e.target.value);
    if (pair) { latInput.value = pair.lat; lngInput.value = pair.lng; }
    onChange();
  };
  latInput.addEventListener('input', handle);
  lngInput.addEventListener('input', handle);
}

// 讀取一組輸入框的座標：{ ok, lat, lng, msg }；兩欄都空白時 lat／lng 為 null
export function readLatLng(latInput, lngInput, { taiwanOnly = false } = {}) {
  const a = latInput.value.trim();
  const b = lngInput.value.trim();
  if (!a && !b) return { ok: true, lat: null, lng: null };
  const lat = Number(a);
  const lng = Number(b);
  if (!a || !b) return { ok: false, msg: '緯度和經度要一起填，或兩個都留空' };
  if (!validLatLng(lat, lng)) return { ok: false, msg: '座標格式不正確（緯度 -90～90、經度 -180～180）' };
  if (taiwanOnly && !inTaiwan(lat, lng)) return { ok: false, msg: '座標不在台灣範圍內，請確認緯度、經度沒有填反' };
  return { ok: true, lat, lng };
}

// 兩點直線距離（公里），Haversine 公式
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371.0088;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// 350 m／1.8 km／12 km
export function formatDistance(km) {
  if (!Number.isFinite(km)) return '';
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

// Google Maps 網址比對鍵：去除追蹤參數（g_st、g_ep、entry、utm_* 等）、統一網域與結尾斜線；
// 地點頁網址若帶有 Google 地點代碼（!1s0x…:0x…）就直接用代碼比對。
const TRACKING_PARAM = /^(g_st|g_ep|entry|utm_[a-z_]+|ved|sa|skid|coh|shorturl|hl|gl|authuser|ucbcb|source|si|fbclid|igsh|igshid|lucs|rclk)$/i;

export function mapKey(u) {
  let x;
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

// 相關貼文／新聞連結：比對鍵（去除追蹤參數、統一網域）與平台判定
const LINK_TRACKING = /^(utm_[a-z_]+|fbclid|gclid|igsh|igshid|si|ref|ref_src|ref_url|mibextid|rdid|share_url|feature|from|_rdr|__tn__|__cft__.*|g_st|t|s)$/i;
const HOST_ALIAS = { 'fb.com': 'facebook.com', 'threads.com': 'threads.net' };

function linkHost(x) {
  const h = x.hostname.toLowerCase().replace(/\.$/, '').replace(/^(www|m|mobile|mbasic|web)\./, '');
  return HOST_ALIAS[h] || h;
}

export function linkKey(u) {
  let x;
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
export function platformOf(u) {
  let x;
  try {
    x = new URL(String(u || '').trim());
  } catch {
    return '';
  }
  const h = linkHost(x);
  const is = (d) => h === d || h.endsWith(`.${d}`);
  if (is('instagram.com')) return 'ig';
  if (is('threads.net')) return 'threads';
  if (is('facebook.com') || is('fb.watch')) return 'fb';
  if (is('youtube.com') || is('youtu.be')) return 'youtube';
  if (is('ptt.cc')) return 'ptt';
  if (is('dcard.tw')) return 'dcard';
  return 'news';
}

export const PLATFORM_LABEL = { ig: 'IG', threads: 'Threads', fb: 'FB', youtube: 'YouTube', ptt: 'PTT', dcard: 'Dcard', news: '新聞' };

export const virusTotalUrl = (u) => `https://www.virustotal.com/gui/search/${encodeURIComponent(String(u || '').trim())}`;

// 台灣時間的 YYYY-MM-DD
export const todayTPE = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());

export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// 方塊上的簡稱：去掉最後的「區鄉鎮市」，但「東區」這類兩字的保留原樣
export const shortDistrict = (d) => {
  const t = String(d || '');
  return t.length > 2 ? t.replace(/[區鄉鎮市]$/, '') : t;
};

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// 每台裝置一組隨機代碼（只用來做冷卻與每日次數限制，不含任何個人資料）
export function deviceId() {
  try {
    let id = localStorage.getItem('yangliu:device');
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem('yangliu:device', id);
    }
    return id;
  } catch {
    return '';
  }
}

// 點表單裡的空白處 → 讓目前聚焦的輸入框失焦（iOS 預設不會這樣做）
export function blurOnBlankTap(root) {
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('input, select, textarea, button, a, label, [contenteditable], [role="button"]')) return;
    const a = document.activeElement;
    if (a && a !== document.body && root.contains(a)) a.blur();
  });
}

let toastTimer;
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
