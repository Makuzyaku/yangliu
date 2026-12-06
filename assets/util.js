// 共用常數與小工具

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

export const CITIES = ['台北市', '新北市', '基隆市', '桃園市', '新竹市', '新竹縣', '苗栗縣', '台中市', '彰化縣', '南投縣',
  '雲林縣', '嘉義市', '嘉義縣', '台南市', '高雄市', '屏東縣', '宜蘭縣', '花蓮縣', '台東縣', '澎湖縣', '金門縣', '連江縣'];

export const DEFAULT_CITY = '台北市';

export const normCity = (s) => String(s || '').trim().replace(/臺/g, '台');

// 店名比對鍵：全形轉半形、小寫、去空白與標點符號
export const nameKey = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');

export const charLen = (s) => Array.from(String(s || '').trim()).length;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function mapsUrl(shop) {
  if (shop.mapUrl) return shop.mapUrl;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.city}${shop.district}${shop.name}`)}`;
}

export function isHttpsUrl(u) {
  try { return new URL(u).protocol === 'https:'; } catch { return false; }
}

export function isGoogleMapsUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:') return false;
    const h = x.hostname.toLowerCase();
    if (h === 'maps.app.goo.gl') return true;
    if (h === 'goo.gl') return x.pathname.startsWith('/maps');
    if (/^(www\.|maps\.)?google\.com(\.tw)?$/.test(h)) return h.startsWith('maps.') || x.pathname.startsWith('/maps');
    return false;
  } catch {
    return false;
  }
}

// 台灣時間的 YYYY-MM-DD
export const todayTPE = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());

export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const shortDistrict = (d) => String(d || '').replace(/[區鄉鎮市]$/, '');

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
