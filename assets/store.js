// 個人紀錄：收入航圖、已登陸（含私人備忘錄）、今日推過哪些店
// 平常存在這台裝置的 localStorage；登入 Google 後由 sync.js 備份到你的私人雲端紀錄（只有你讀得到）。
//
// 每次收藏／登陸的變更都會發出一筆「操作」（op），sync.js 用它來做即時同步：
//   { t: 'fav', id, v: 收藏時間 | null }        null 代表取消收藏
//   { t: 'visit', id, v: { ts, memo } | null }   null 代表取消登陸

import { todayTPE } from './util.js';

const KEY = 'yangliu:v1';
const listeners = new Set();
const opListeners = new Set();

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

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* 私密模式等情況可能無法寫入 */ }
}

function save(ops = []) {
  persist();
  ops.forEach((op) => opListeners.forEach((fn) => fn(op)));
  listeners.forEach((fn) => fn());
}

// 清理成合法格式（雲端或匯入的資料也走這裡）
export function cleanFav(obj) {
  const out = {};
  for (const [id, ts] of Object.entries(obj || {})) {
    if (typeof id === 'string' && id.length <= 40) out[id] = Number(ts) || Date.now();
  }
  return out;
}
export function cleanVisited(obj) {
  const out = {};
  for (const [id, v] of Object.entries(obj || {})) {
    if (typeof id !== 'string' || id.length > 40 || !v || typeof v !== 'object') continue;
    out[id] = { ts: Number(v.ts) || Date.now(), memo: String(v.memo || '').slice(0, 300) };
  }
  return out;
}

export const store = {
  onChange(fn) { listeners.add(fn); },
  onOp(fn) { opListeners.add(fn); },

  isFav: (id) => !!data.fav[id],
  toggleFav(id) {
    let op;
    if (data.fav[id]) { delete data.fav[id]; op = { t: 'fav', id, v: null }; }
    else { data.fav[id] = Date.now(); op = { t: 'fav', id, v: data.fav[id] }; }
    save([op]);
    return !!data.fav[id];
  },
  favIds: () => Object.keys(data.fav).sort((a, b) => data.fav[a] - data.fav[b]),

  isVisited: (id) => !!data.visited[id],
  getVisit: (id) => data.visited[id] || null,
  setVisit(id, memo) {
    const prev = data.visited[id];
    data.visited[id] = { ts: prev?.ts || Date.now(), memo: String(memo || '').slice(0, 300) };
    save([{ t: 'visit', id, v: { ...data.visited[id] } }]);
  },
  removeVisit(id) { delete data.visited[id]; save([{ t: 'visit', id, v: null }]); },
  visitedIds: () => Object.keys(data.visited),

  boostedToday: (id) => data.boosted[id] === todayTPE(),
  markBoosted(id) {
    const today = todayTPE();
    for (const k of Object.keys(data.boosted)) if (data.boosted[k] !== today) delete data.boosted[k];
    data.boosted[id] = today;
    save();
  },

  // 給同步模組：讀出收藏與登陸紀錄的副本
  snapshot: () => ({ fav: { ...data.fav }, visited: JSON.parse(JSON.stringify(data.visited)) }),
  // 給同步模組：用雲端合併後的結果取代本機（不會再發出操作，避免來回同步）
  replace(fav, visited) {
    data.fav = cleanFav(fav);
    data.visited = cleanVisited(visited);
    save();
  },
  // 登出並清除這台裝置的紀錄
  clearLocal() {
    data = blank();
    save();
  },

  exportData() {
    return { app: 'yangliu', version: 1, exportedAt: new Date().toISOString(), fav: data.fav, visited: data.visited };
  },

  // 合併匯入：收藏取聯集；登陸紀錄保留較早的日期，備忘錄以有內容的為準
  importData(obj) {
    if (!obj || obj.app !== 'yangliu' || typeof obj.fav !== 'object' || typeof obj.visited !== 'object') {
      throw new Error('格式不符');
    }
    let fav = 0;
    let vis = 0;
    const ops = [];
    for (const [id, ts] of Object.entries(cleanFav(obj.fav))) {
      if (!data.fav[id]) { data.fav[id] = ts; fav++; ops.push({ t: 'fav', id, v: ts }); }
    }
    for (const [id, v] of Object.entries(cleanVisited(obj.visited))) {
      const cur = data.visited[id];
      if (!cur) {
        data.visited[id] = v;
        vis++;
      } else {
        cur.ts = Math.min(cur.ts, v.ts);
        if (v.memo && !cur.memo) cur.memo = v.memo;
      }
      ops.push({ t: 'visit', id, v: { ...data.visited[id] } });
    }
    save(ops);
    return { fav, vis };
  },
};
