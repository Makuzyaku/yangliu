// 「我的口袋名單」分享連結 ＋ 好友分享清單檢視
// 連結格式：?list=tpe-0012,tpe-0045&title=台北週末必去
// 店家 id 本身就是公開資料，連結裡不含任何個人資訊。

import { esc, toast } from './util.js';

const MAX_IDS = 120;
const TITLE_MAX = 30;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export function parseShared(search = location.search) {
  const p = new URLSearchParams(search);
  if (!p.has('list')) return null;
  const ids = [...new Set(p.get('list').split(',').map((s) => s.trim()).filter((s) => ID_RE.test(s)))].slice(0, MAX_IDS);
  if (!ids.length) return null;
  const title = Array.from((p.get('title') || '').trim()).slice(0, TITLE_MAX).join('');
  return { ids, title };
}

export function shareUrl(ids, title) {
  const p = new URLSearchParams();
  p.set('list', ids.slice(0, MAX_IDS).join(','));
  if (title) p.set('title', title);
  return `${location.origin}${location.pathname}?${p.toString()}`;
}

// 分享視窗：設定標題 → 複製連結或叫出系統分享
export function openShareDialog(ids, shopsById) {
  const dlg = document.getElementById('shareDlg');
  const valid = ids.filter((id) => shopsById.has(id));
  if (!valid.length) { toast('口袋名單還是空的，先把喜歡的店「收入航圖 🧭」吧'); return; }
  let title = '';
  try { title = localStorage.getItem('yangliu:listTitle') || ''; } catch { /* ignore */ }

  dlg.innerHTML = `<div class="form" id="shareForm">
    <h3>🔗 分享我的口袋名單</h3>
    <p class="hint">共 ${valid.length} 間${valid.length > MAX_IDS ? `（連結最多放 ${MAX_IDS} 間）` : ''}。朋友打開連結就能看到清單，也能一鍵加入自己的收藏。</p>
    <div class="field">
      <label class="field-label" for="shareTitle">清單標題（選填，${TITLE_MAX} 字內）</label>
      <input id="shareTitle" maxlength="${TITLE_MAX}" value="${esc(title)}" placeholder="例：台北週末必去" autocomplete="off">
    </div>
    <div class="field">
      <label class="field-label" for="shareLink">分享連結</label>
      <input id="shareLink" readonly>
    </div>
    <ul class="share-preview">${valid.slice(0, 6).map((id) => { const s = shopsById.get(id); return `<li>${esc(s.name)}<span class="mono muted small">・${esc(s.district)}</span></li>`; }).join('')}${valid.length > 6 ? `<li class="muted">…還有 ${valid.length - 6} 間</li>` : ''}</ul>
    <div class="btn-row">
      <button class="btn primary" type="button" id="shareCopy">📋 複製連結</button>
      <button class="btn" type="button" id="shareSys" ${navigator.share ? '' : 'hidden'}>📤 分享</button>
      <button class="btn ghost" type="button" id="shareClose">關閉</button>
    </div>
  </div>`;

  const titleInput = dlg.querySelector('#shareTitle');
  const link = dlg.querySelector('#shareLink');
  const update = () => {
    title = Array.from(titleInput.value.trim()).slice(0, TITLE_MAX).join('');
    link.value = shareUrl(valid, title);
    try { localStorage.setItem('yangliu:listTitle', title); } catch { /* ignore */ }
  };
  titleInput.addEventListener('input', update);
  update();

  dlg.querySelector('#shareCopy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link.value);
      toast('已複製口袋名單連結 🔗');
    } catch {
      link.select();
      toast('請長按連結手動複製');
    }
  };
  dlg.querySelector('#shareSys').onclick = async () => {
    try { await navigator.share({ title: title || '我的洋流口袋名單', url: link.value }); } catch { /* 取消分享 */ }
  };
  dlg.querySelector('#shareClose').onclick = () => dlg.close();
  dlg.showModal();
}

// 好友分享的口袋名單檢視
export function renderShared(el, ctx) {
  const shared = ctx.shared();
  if (!shared) { el.innerHTML = ''; return; }
  const shops = shared.ids.map((id) => ctx.byId(id)).filter(Boolean);
  const missing = shared.ids.length - shops.length;
  const notYet = shops.filter((s) => !ctx.store.isFav(s.id));

  el.innerHTML = `<section class="panel shared-head">
    <p class="mono small muted">好友分享的口袋名單</p>
    <h2 class="h2">🧭 ${esc(shared.title || '好友的口袋名單')}</h2>
    <p class="hint">共 ${shops.length} 間${missing ? `（另有 ${missing} 間已下架或不存在）` : ''}${shops.length ? `，你已收藏其中 ${shops.length - notYet.length} 間` : ''}。</p>
    <div class="btn-row">
      <button class="btn primary" type="button" id="sharedAddAll" ${notYet.length ? '' : 'disabled'}>${notYet.length ? `🧭 一鍵全部加入我的收藏（${notYet.length} 間）` : '✅ 已全部在你的收藏裡'}</button>
      <button class="btn ghost" type="button" id="sharedExit">離開分享清單</button>
    </div>
  </section>
  ${shops.length ? `<div class="cards">${shops.map((s) => ctx.renderCard(s)).join('')}</div>` : '<p class="empty">這份清單裡的店家都找不到了。</p>'}`;

  el.querySelector('#sharedAddAll').onclick = () => {
    let n = 0;
    for (const s of notYet) if (!ctx.store.isFav(s.id)) { ctx.store.toggleFav(s.id); n++; }
    toast(n ? `已把 ${n} 間加入你的收藏 🧭` : '都已經在你的收藏裡了');
  };
  el.querySelector('#sharedExit').onclick = () => ctx.exitShared();
}
