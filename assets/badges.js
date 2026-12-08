// 探索成就勳章：完全依本機的登陸與收藏紀錄計算，不需要登入
import { computeUnlocks } from './ribbons.js';
import { CITY_LIST } from './taiwan-districts.js';

// metric：landed 已登陸數、counties 點亮縣市數、maxDistrict 單一行政區最多登陸數、
//         ribbons 飄帶數、favs 收藏數、cat:<id> 某類型登陸數、tag:<標籤> 某標籤登陸數
export const BADGES = [
  { id: 'first', emoji: '⚓', name: '初次登陸', desc: '登陸第 1 間店', metric: 'landed', target: 1 },
  { id: 'ten', emoji: '🎒', name: '好店收集家', desc: '登陸 10 間店', metric: 'landed', target: 10 },
  { id: 'thirty', emoji: '🧭', name: '資深探店員', desc: '登陸 30 間店', metric: 'landed', target: 30 },
  { id: 'fifty', emoji: '🌊', name: '洋流達人', desc: '登陸 50 間店', metric: 'landed', target: 50 },
  { id: 'cross3', emoji: '🗺️', name: '跨區探險家', desc: '在 3 個縣市登陸', metric: 'counties', target: 3 },
  { id: 'cross10', emoji: '🚆', name: '環島先鋒', desc: '在 10 個縣市登陸', metric: 'counties', target: 10 },
  { id: 'all22', emoji: '🏆', name: '全台制霸', desc: '22 縣市全部點亮', metric: 'counties', target: CITY_LIST.length },
  { id: 'local', emoji: '🏘️', name: '在地通', desc: '同一個行政區登陸 5 間', metric: 'maxDistrict', target: 5 },
  { id: 'ribbon', emoji: '🎏', name: '飄帶收藏家', desc: '解鎖 3 條洋流飄帶', metric: 'ribbons', target: 3 },
  { id: 'pocket', emoji: '🔖', name: '口袋名單達人', desc: '收入航圖 10 間', metric: 'favs', target: 10 },
  { id: 'cafe', emoji: '☕', name: '咖啡因愛好者', desc: '登陸 5 間咖啡廳', metric: 'cat:cafe', target: 5 },
  { id: 'latenight', emoji: '🏮', name: '深夜食堂常客', desc: '登陸 5 間深夜食堂', metric: 'cat:latenight', target: 5 },
  { id: 'bookstore', emoji: '📚', name: '書店巡禮者', desc: '登陸 5 間獨立書店', metric: 'cat:bookstore', target: 5 },
  { id: 'dessert', emoji: '🍧', name: '甜點雷達', desc: '登陸 5 間甜點飲品', metric: 'cat:dessert', target: 5 },
  { id: 'bakery', emoji: '🥐', name: '麵包控', desc: '登陸 5 間烘焙麵包', metric: 'cat:bakery', target: 5 },
  { id: 'snack', emoji: '🥟', name: '小吃獵人', desc: '登陸 5 間小吃', metric: 'cat:snack', target: 5 },
  { id: 'meal', emoji: '🍚', name: '正餐守護者', desc: '登陸 5 間正餐', metric: 'cat:meal', target: 5 },
  { id: 'bistro', emoji: '🍷', name: '微醺旅人', desc: '登陸 5 間餐酒館', metric: 'cat:bistro', target: 5 },
  { id: 'oldhouse', emoji: '🏚️', name: '老屋迷', desc: '登陸 5 間老屋空間', metric: 'cat:oldhouse', target: 5 },
  { id: 'arts', emoji: '🎭', name: '藝文青年', desc: '登陸 5 間藝文展演', metric: 'cat:arts', target: 5 },
  { id: 'lifestyle', emoji: '🧺', name: '選物控', desc: '登陸 5 間選物店', metric: 'cat:lifestyle', target: 5 },
  { id: 'culture', emoji: '🎨', name: '文創尋寶家', desc: '登陸 5 間文創小店', metric: 'cat:culture', target: 5 },
  { id: 'cat', emoji: '🐱', name: '貓奴認證', desc: '登陸 3 間有貓的店', metric: 'tag:有貓', target: 3 },
];

export function computeBadges(shops, store) {
  const landed = shops.filter((s) => store.isVisited(s.id));
  const counties = new Set(landed.filter((s) => !s.online && s.city !== '線上店家').map((s) => s.city));
  const perDistrict = {};
  const perCat = {};
  const perTag = {};
  for (const s of landed) {
    const k = `${s.city}|${s.district}`;
    perDistrict[k] = (perDistrict[k] || 0) + 1;
    for (const c of s.categories || [s.category]) perCat[c] = (perCat[c] || 0) + 1;
    for (const t of s.tags || []) perTag[t] = (perTag[t] || 0) + 1;
  }
  const ids = new Set(shops.map((s) => s.id));
  const metrics = {
    landed: landed.length,
    counties: counties.size,
    maxDistrict: Math.max(0, ...Object.values(perDistrict)),
    ribbons: computeUnlocks(shops, store).unlocked.length,
    favs: store.favIds().filter((id) => ids.has(id)).length,
  };
  const value = (m) => {
    if (m.startsWith('cat:')) return perCat[m.slice(4)] || 0;
    if (m.startsWith('tag:')) return perTag[m.slice(4)] || 0;
    return metrics[m] || 0;
  };
  return BADGES.map((b) => {
    const cur = value(b.metric);
    return { ...b, cur: Math.min(cur, b.target), unlocked: cur >= b.target };
  });
}
