// 共用常數與小工具

import { CITY_LIST } from './taiwan-districts.js';

export const CATEGORIES = [
  { id: 'meal', label: '正餐', emoji: '🍚' },
  { id: 'snack', label: '小吃', emoji: '🥟' },
  { id: 'cafe', label: '咖啡廳', emoji: '☕' },
  { id: 'dessert', label: '甜點飲品', emoji: '🍧' },
  { id: 'culture', label: '書店文創', emoji: '📖' },
  { id: 'lifestyle', label: '生活選物', emoji: '🧺' },
  { id: 'beauty', label: '美髮養生', emoji: '💈' },
];
export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export const TAGS = [
  { id: '有貓', emoji: '🐱' },
  { id: '素食', emoji: '🌱' },
  { id: '深夜', emoji: '🌙' },
  { id: '早餐', emoji: '🍳' },
  { id: '獨立書店', emoji: '📚' },
];
export const TAG_EMOJI = Object.fromEntries(TAGS.map((t) => [t.id, t.emoji]));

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

// 導航連結：只採用通過白名單的 mapUrl，否則改用 Google Maps 搜尋網址
export function mapsUrl(shop) {
  if (shop.mapUrl && isGoogleMapsUrl(shop.mapUrl)) return shop.mapUrl;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.city}${shop.district}${shop.name}`)}`;
}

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

let toastTimer;
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
