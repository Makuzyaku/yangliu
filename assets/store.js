// 個人紀錄：收入航圖、已登陸（含私人備忘錄）、今日推過哪些店
// 全部只存在這台裝置的 localStorage，不會上傳。

import { todayTPE } from './util.js';

const KEY = 'yangliu:v1';
const listeners = new Set();

function blank() {
  return { fav: {}, visited: {}, boosted: {} };
}

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d && typeof d === 'object') return { ...blank(), ...d };
  } catch { /* 無法讀取就用空白紀錄 */ }
  return blank();
}

let data = load();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* 私密模式等情況可能無法寫入 */ }
  listeners.forEach((fn) => fn());
}

export const store = {
  onChange(fn) { listeners.add(fn); },

  isFav: (id) => !!data.fav[id],
  toggleFav(id) {
    if (data.fav[id]) delete data.fav[id]; else data.fav[id] = Date.now();
    save();
    return !!data.fav[id];
  },
  favIds: () => Object.keys(data.fav),

  isVisited: (id) => !!data.visited[id],
  getVisit: (id) => data.visited[id] || null,
  setVisit(id, memo) {
    const prev = data.visited[id];
    data.visited[id] = { ts: prev?.ts || Date.now(), memo: String(memo || '').slice(0, 300) };
    save();
  },
  removeVisit(id) { delete data.visited[id]; save(); },
  visitedIds: () => Object.keys(data.visited),

  boostedToday: (id) => data.boosted[id] === todayTPE(),
  markBoosted(id) {
    const today = todayTPE();
    for (const k of Object.keys(data.boosted)) if (data.boosted[k] !== today) delete data.boosted[k];
    data.boosted[id] = today;
    save();
  },

  exportData() {
    return { app: 'yangliu', version: 1, exportedAt: new Date().toISOString(), fav: data.fav, visited: data.visited };
  },

  // 合併匯入：收藏取聯集；登陸紀錄保留較早的日期，備忘錄以較新的為準
  importData(obj) {
    if (!obj || obj.app !== 'yangliu' || typeof obj.fav !== 'object' || typeof obj.visited !== 'object') {
      throw new Error('格式不符');
    }
    let fav = 0;
    let vis = 0;
    for (const [id, ts] of Object.entries(obj.fav || {})) {
      if (!data.fav[id]) { data.fav[id] = Number(ts) || Date.now(); fav++; }
    }
    for (const [id, v] of Object.entries(obj.visited || {})) {
      if (!v || typeof v !== 'object') continue;
      const cur = data.visited[id];
      if (!cur) {
        data.visited[id] = { ts: Number(v.ts) || Date.now(), memo: String(v.memo || '').slice(0, 300) };
        vis++;
      } else {
        cur.ts = Math.min(cur.ts, Number(v.ts) || cur.ts);
        if (v.memo && !cur.memo) cur.memo = String(v.memo).slice(0, 300);
      }
    }
    save();
    return { fav, vis };
  },
};
