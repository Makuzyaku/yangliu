// 本機 ↔ 雲端同步（只在 Google 登入時啟用）
//
// 1. 剛登入的那一刻（這台裝置第一次和這個帳號同步）：
//    讀取雲端與本機，取「聯集」合併——兩邊都有的登陸紀錄保留較早的時間，備忘錄以有內容的為準——
//    合併後同時寫回雲端與本機。絕不會用一邊直接蓋掉另一邊。
// 2. 登入之後的日常操作：每次收藏／取消收藏／登陸／取消登陸都記成一筆「操作」，
//    畫面立即更新，背景稍等一下（防抖）再寫回雲端。取消的項目會如實同步，不會被合併回來。
// 3. 兩台裝置同時寫入時：雲端有版本號，版本不同就先讀回最新內容，再把這台尚未送出的操作套上去重送。

import { store, cleanFav, cleanVisited } from './store.js';
import { sbEnabled, getClient } from './sb.js';

const USER_KEY = 'yangliu:syncUser';   // 這台裝置目前同步中的帳號
const LAST_KEY = 'yangliu:lastUser';   // 上一個登出的帳號（用來判斷本機資料屬於誰）
const OPS_KEY = 'yangliu:syncOps';     // 還沒送到雲端的操作
const DEBOUNCE_MS = 900;

const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

let user = null;
let base = null;               // 最後一次和雲端一致的內容 { fav, visited, rev }
let ops = ls.get(OPS_KEY, []);
let status = 'off';            // off | syncing | synced | offline | error
let timer = null;
let flushing = null;
const statusListeners = new Set();

function setStatus(s) {
  status = s;
  statusListeners.forEach((fn) => fn(s));
}

// 把操作套到某份內容上
export function applyOps(snapshot, list) {
  const fav = { ...snapshot.fav };
  const visited = { ...snapshot.visited };
  for (const op of list) {
    if (op.t === 'fav') { if (op.v) fav[op.id] = op.v; else delete fav[op.id]; }
    if (op.t === 'visit') { if (op.v) visited[op.id] = { ts: op.v.ts, memo: op.v.memo || '' }; else delete visited[op.id]; }
  }
  return { fav, visited };
}

// 聯集合併：回傳合併結果、要送到雲端的操作、各方向新增的筆數
export function unionMerge(cloud, local) {
  const fav = { ...cloud.fav };
  const visited = JSON.parse(JSON.stringify(cloud.visited));
  const mergeOps = [];
  let toCloud = 0;
  for (const [id, ts] of Object.entries(local.fav)) {
    if (!fav[id]) { fav[id] = ts; toCloud++; mergeOps.push({ t: 'fav', id, v: ts }); }
    else if (ts < fav[id]) { fav[id] = ts; mergeOps.push({ t: 'fav', id, v: ts }); }
  }
  for (const [id, v] of Object.entries(local.visited)) {
    const c = visited[id];
    if (!c) { visited[id] = { ...v }; toCloud++; mergeOps.push({ t: 'visit', id, v: { ...v } }); continue; }
    const merged = { ts: Math.min(c.ts, v.ts), memo: c.memo || v.memo || '' };
    if (merged.ts !== c.ts || merged.memo !== c.memo) { visited[id] = merged; mergeOps.push({ t: 'visit', id, v: { ...merged } }); }
  }
  const fromCloud = Object.keys(cloud.fav).filter((id) => !local.fav[id]).length
    + Object.keys(cloud.visited).filter((id) => !local.visited[id]).length;
  return { fav, visited, mergeOps, toCloud, fromCloud };
}

async function fetchCloud() {
  const c = await getClient();
  const { data, error } = await c.from('user_data').select('fav, visited, rev').maybeSingle();
  if (error) throw error;
  return { fav: cleanFav(data?.fav), visited: cleanVisited(data?.visited), rev: data?.rev || 0 };
}

function saveOps() { ls.set(OPS_KEY, ops); }

function schedule(ms = DEBOUNCE_MS) {
  clearTimeout(timer);
  timer = setTimeout(() => { flush(); }, ms);
}

// 把尚未送出的操作寫回雲端（版本衝突時自動讀回最新內容再重送）
export function flush() {
  if (!user || !base) return Promise.resolve();
  if (flushing) return flushing;
  flushing = (async () => {
    let conflicted = false;
    try {
      for (let attempt = 0; attempt < 4 && ops.length; attempt++) {
        setStatus('syncing');
        const sending = ops.length;
        const target = applyOps(base, ops.slice(0, sending));
        const c = await getClient();
        const { data, error } = await c.rpc('save_user_data', { p_fav: target.fav, p_visited: target.visited, p_rev: base.rev });
        if (error) throw error;
        if (data?.ok) {
          base = { ...target, rev: data.rev };
          ops = ops.slice(sending);
          saveOps();
        } else {
          // 另一台裝置剛寫過：以雲端最新內容為底，重新套上這台的操作
          base = { fav: cleanFav(data?.fav), visited: cleanVisited(data?.visited), rev: data?.rev || 0 };
          conflicted = true;
        }
      }
      if (conflicted) store.replace(...Object.values(applyOps(base, ops)));
      setStatus(ops.length ? 'syncing' : 'synced');
      if (ops.length) schedule(2000);
    } catch {
      setStatus(navigator.onLine === false ? 'offline' : 'error');
      schedule(15000);
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

// 日常操作：登入中才記錄
store.onOp((op) => {
  if (!user) return;
  ops.push(op);
  saveOps();
  setStatus('syncing');
  schedule();
});

export const sync = {
  get status() { return status; },
  get user() { return user; },
  onStatus(fn) { statusListeners.add(fn); },
  pendingCount: () => ops.length,

  // Google 登入後呼叫。回傳 { merged, toCloud, fromCloud } 讓畫面顯示提示
  async start(u, { confirmForeign } = {}) {
    if (!sbEnabled || !u || u.is_anonymous) return null;
    if (user?.id === u.id && base) return null;
    user = u;
    setStatus('syncing');
    let cloud;
    try {
      cloud = await fetchCloud();
    } catch {
      setStatus(navigator.onLine === false ? 'offline' : 'error');
      user = null;
      return null;
    }

    const syncedUser = ls.get(USER_KEY);
    if (syncedUser === u.id) {
      // 這台裝置已經和這個帳號同步過：以雲端為準，套上上次沒送出的操作
      base = cloud;
      store.replace(...Object.values(applyOps(base, ops)));
      if (ops.length) await flush(); else setStatus('synced');
      return { merged: false };
    }

    // 第一次在這台裝置和這個帳號同步 → 聯集合併
    const lastUser = ls.get(LAST_KEY);
    let local = store.snapshot();
    if (lastUser && lastUser !== u.id && (Object.keys(local.fav).length || Object.keys(local.visited).length)) {
      // 本機資料屬於另一個帳號：先問使用者要不要合併
      const ok = confirmForeign ? await confirmForeign() : false;
      if (!ok) local = { fav: {}, visited: {} };
    }
    const m = unionMerge(cloud, local);
    base = cloud;
    ops = m.mergeOps;
    saveOps();
    ls.set(USER_KEY, u.id);
    store.replace(m.fav, m.visited);
    if (ops.length) await flush(); else setStatus('synced');
    return { merged: true, toCloud: m.toCloud, fromCloud: m.fromCloud };
  },

  // 回到這個分頁時，讀一次雲端（例如在另一台裝置改過）
  async pull() {
    if (!user || !base || ops.length || flushing) return;
    try {
      const cloud = await fetchCloud();
      if (cloud.rev !== base.rev) {
        base = cloud;
        store.replace(cloud.fav, cloud.visited);
      }
      setStatus('synced');
    } catch {
      setStatus(navigator.onLine === false ? 'offline' : 'error');
    }
  },

  syncNow() { return ops.length ? flush() : this.pull(); },

  // 登出：先盡量把變更送出，再停止同步；clearLocal 為 true 時一併清除這台裝置的紀錄
  async stop({ clearLocal = false } = {}) {
    clearTimeout(timer);
    if (user && ops.length) { try { await flush(); } catch { /* ignore */ } }
    if (user) ls.set(LAST_KEY, user.id);
    user = null;
    base = null;
    ops = [];
    ls.del(OPS_KEY);
    ls.del(USER_KEY);
    if (clearLocal) { store.clearLocal(); ls.del(LAST_KEY); }
    setStatus('off');
  },
};

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (user && ops.length) flush(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync.pull(); });
}
