// 頁首常駐的「登入／帳號」入口
// 未登入：精簡的「登入」按鈕；本機已有紀錄時旁邊多一個小提示點。
// 已登入：頭像（或名稱縮寫）＋同步狀態，點開是帳號選單（同步狀態、我的投稿紀錄、登出）。

import { esc, toast } from './util.js';
import { store } from './store.js';
import { sbEnabled, getClient, errText } from './sb.js';
import { sync } from './sync.js';

let current = null;     // 目前登入的 Google 使用者
let onChangeCb = () => {};
let ctxRef = null;

const STATUS_TEXT = {
  off: '尚未同步',
  syncing: '同步中…',
  synced: '雲端已同步',
  offline: '目前離線，恢復連線後會自動同步',
  error: '同步暫時失敗，稍後會自動重試',
};

const localCounts = () => {
  const s = store.snapshot();
  return { fav: Object.keys(s.fav).length, visited: Object.keys(s.visited).length };
};

function displayName(u) {
  const m = u.user_metadata || {};
  return m.full_name || m.name || u.email || '使用者';
}
function avatarHTML(u, size = 30) {
  const m = u.user_metadata || {};
  const url = m.avatar_url || m.picture;
  const initial = Array.from(displayName(u).trim())[0] || '我';
  // 頭像圖片疊在名稱縮寫上；圖片載入失敗就移除，露出縮寫
  return `<span class="avatar-wrap" style="width:${size}px;height:${size}px" aria-hidden="true">
    <span class="avatar initial">${esc(initial)}</span>
    ${url ? `<img class="avatar" src="${esc(url)}" alt="" width="${size}" height="${size}" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
  </span>`;
}

function renderButton() {
  const btn = document.getElementById('acctBtn');
  if (!btn) return;
  if (!sbEnabled) { btn.hidden = true; return; }
  btn.hidden = false;
  if (!current) {
    const c = localCounts();
    const hasLocal = c.fav + c.visited > 0;
    btn.className = 'acct-btn';
    btn.innerHTML = `登入${hasLocal ? '<span class="acct-dot" title="本機有尚未備份的紀錄"></span>' : ''}`;
    btn.setAttribute('aria-label', hasLocal ? '登入（本機有尚未備份的紀錄）' : '登入');
  } else {
    btn.className = `acct-btn signed sync-${sync.status}`;
    btn.innerHTML = `${avatarHTML(current)}<span class="sync-dot" aria-hidden="true"></span>`;
    btn.setAttribute('aria-label', `帳號選單：${displayName(current)}，${STATUS_TEXT[sync.status]}`);
  }
}

async function login() {
  try {
    const c = await getClient();
    const back = new URL(location.href);
    back.hash = '';
    ['code', 'error', 'error_description'].forEach((k) => back.searchParams.delete(k));
    const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back.toString() } });
    if (error) throw error;
  } catch (e) {
    toast(errText(e));
  }
}

async function logout(clearLocal) {
  const dlg = document.getElementById('acctDlg');
  dlg.close();
  await sync.stop({ clearLocal });
  try { const c = await getClient(); await c.auth.signOut(); } catch { /* ignore */ }
  current = null;
  renderButton();
  onChangeCb();
  toast(clearLocal
    ? '已登出，並清除這台裝置的紀錄。雲端備份仍在，下次登入就會回來'
    : '已登出。這台裝置的紀錄會保留，已同步到雲端的資料也不會遺失', 4200);
}

export function openAccountMenu() {
  const dlg = document.getElementById('acctDlg');
  if (!current) {
    const c = localCounts();
    dlg.innerHTML = `<div class="form">
      <h3>登入洋流航圖</h3>
      <p>登入 Google 帳號，即可將本機的收藏與登陸紀錄安全備份並跨裝置同步。</p>
      ${c.fav + c.visited ? `<p class="notice small">這台裝置目前有 <b>${c.fav}</b> 間收藏、<b>${c.visited}</b> 筆登陸紀錄。登入後會和雲端自動合併，不會遺失。</p>` : ''}
      <button class="btn primary huge" type="button" id="acctLogin">用 Google 登入</button>
      <p class="hint">私人備忘錄也會一起備份，只有你自己看得到。我們不會公開你的姓名或 Email。</p>
      <div class="btn-row"><button class="btn ghost" type="button" id="acctClose">稍後再說</button></div>
    </div>`;
    dlg.querySelector('#acctLogin').onclick = login;
  } else {
    const c = localCounts();
    dlg.innerHTML = `<div class="form">
      <div class="acct-head">${avatarHTML(current, 44)}<div><b>${esc(displayName(current))}</b><br><span class="mono small muted">${esc(current.email || '')}</span></div></div>
      <p class="sync-line sync-${sync.status}"><span class="sync-dot"></span> ${STATUS_TEXT[sync.status]}<br><span class="small muted">收藏 ${c.fav} 間・登陸 ${c.visited} 筆</span></p>
      <div class="menu-list">
        <button class="btn" type="button" id="acctSync">🔄 立即同步</button>
        <button class="btn" type="button" id="acctSubs">📝 我的投稿紀錄</button>
        <button class="btn" type="button" id="acctWall">🎏 我的飄帶牆</button>
      </div>
      <div class="menu-list">
        <button class="btn" type="button" id="acctOut">登出</button>
        <button class="btn danger" type="button" id="acctOutClear">登出並清除這台裝置的紀錄</button>
      </div>
      <p class="hint">登出後，已同步到雲端的資料不會遺失。在共用電腦上，建議選「登出並清除這台裝置的紀錄」。</p>
      <div class="btn-row"><button class="btn ghost" type="button" id="acctClose">關閉</button></div>
    </div>`;
    dlg.querySelector('#acctSync').onclick = async () => { await sync.syncNow(); openAccountMenu(); };
    dlg.querySelector('#acctSubs').onclick = () => { dlg.close(); ctxRef?.showView('submit'); setTimeout(() => document.getElementById('mySubs')?.scrollIntoView({ behavior: 'smooth' }), 400); };
    dlg.querySelector('#acctWall').onclick = () => { dlg.close(); ctxRef?.showView('wall'); };
    dlg.querySelector('#acctOut').onclick = () => logout(false);
    dlg.querySelector('#acctOutClear').onclick = () => {
      if (confirm('確定要登出並清除這台裝置上的收藏與登陸紀錄嗎？（雲端備份會保留）')) logout(true);
    };
  }
  dlg.querySelector('#acctClose').onclick = () => dlg.close();
  if (!dlg.open) dlg.showModal();
}

async function handleUser(u) {
  const google = u && !u.is_anonymous ? u : null;
  if (google?.id === current?.id) { renderButton(); return; }
  current = google;
  renderButton();
  onChangeCb();
  if (!current) return;
  const r = await sync.start(current, {
    confirmForeign: async () => confirm('這台裝置上的收藏與登陸紀錄來自另一個帳號。要把它們合併到目前登入的帳號嗎？\n\n選「取消」則只載入目前帳號的雲端紀錄。'),
  });
  if (r?.merged) {
    const parts = [];
    if (r.toCloud) parts.push(`已同步並合併 ${r.toCloud} 筆本機收藏／登陸紀錄`);
    if (r.fromCloud) parts.push(`從雲端帶回 ${r.fromCloud} 筆`);
    toast(`☁️ 登入成功！${parts.length ? parts.join('，') : '雲端與本機已同步'}`, 4200);
  }
}

export async function initAccount(ctx, onChange) {
  ctxRef = ctx;
  onChangeCb = onChange || (() => {});
  document.getElementById('acctBtn').onclick = openAccountMenu;
  sync.onStatus(() => {
    renderButton();
    const dlg = document.getElementById('acctDlg');
    if (dlg.open && current && dlg.querySelector('.sync-line')) openAccountMenu();
  });
  store.onChange(renderButton);
  renderButton();
  if (!sbEnabled) return;
  try {
    const c = await getClient();
    const { data } = await c.auth.getSession();
    await handleUser(data.session?.user || null);
    c.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED' || event === 'INITIAL_SESSION') {
        setTimeout(() => handleUser(session?.user || null), 0);
      }
    });
  } catch { /* 連不上資料庫時維持未登入的樣子 */ }
}

export const currentUser = () => current;
