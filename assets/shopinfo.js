// 店家詳情：卡片上的店名可點開。最下方是「相關貼文與報導」，以及「＋補充相關貼文／新聞」。
// 相關連結只用輕量清單呈現（平台小標籤＋標題＋另開新分頁），不嵌入任何 IG／FB／YouTube 外掛框。

import {
  esc, toast, catInfo, TAG_EMOJI, mapsUrl, PLATFORM_LABEL, platformOf, sourceLevel, linkKey,
  deviceId, blurOnBlankTap, charLen, isOnline, shopLinkUrl } from './util.js';
import { sbEnabled, getClient, getTurnstileToken, invokeFn, errText, errCode } from './sb.js';

const SHOW_FIRST = 5;
let openId = null;
let expanded = false;
let formOpen = false;
const cache = new Map(); // shopId → 已核准的連結

async function loadLinks(shopId, force = false) {
  if (!sbEnabled) return [];
  if (!force && cache.has(shopId)) return cache.get(shopId);
  const c = await getClient();
  const { data, error } = await c.from('shop_links')
    .select('id, url, title, platform, approved_at')
    .eq('shop_id', shopId).eq('status', 'approved')
    .order('approved_at', { ascending: false }).limit(50);
  if (error) throw error;
  cache.set(shopId, data || []);
  return data || [];
}

function linksHTML(links) {
  if (!links.length) return '<p class="hint">還沒有相關貼文或報導。</p>';
  const shown = expanded ? links : links.slice(0, SHOW_FIRST);
  return `<ul class="link-list">${shown.map((l) => {
    // 只顯示 https 且在白名單裡的連結（雙重保險）
    const safe = sourceLevel(l.url) === 'trusted';
    return `<li>
      <span class="plat plat-${esc(l.platform)}">${esc(PLATFORM_LABEL[l.platform] || '連結')}</span>
      ${safe ? `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(l.title)} <span aria-hidden="true">↗</span><span class="visually-hidden">（另開新分頁）</span></a>` : `<span>${esc(l.title)}</span>`}
    </li>`;
  }).join('')}</ul>
  ${links.length > SHOW_FIRST ? `<button type="button" class="link" data-links-toggle>${expanded ? '收合' : `展開全部（${links.length} 則）`}</button>` : ''}`;
}

function formHTML() {
  return `<form class="form link-form" id="linkForm" novalidate>
    <div class="field">
      <label class="field-label" for="lfUrl">連結 <b class="req">*</b></label>
      <input id="lfUrl" type="url" inputmode="url" maxlength="500" placeholder="https://www.instagram.com/p/…">
      <small class="url-check" id="lfCheck" hidden></small>
      <small class="hint">只接受 IG、Threads、Facebook、YouTube、PTT、Dcard 與主要新聞媒體的連結。</small>
    </div>
    <div class="field">
      <label class="field-label" for="lfTitle">簡短標題 <b class="req">*</b></label>
      <input id="lfTitle" maxlength="40" autocomplete="off" placeholder="例：店家開幕介紹貼文（4～40 字）">
      <small class="hint"><span id="lfCount">0</span> / 40 字</small>
    </div>
    <div class="hp" aria-hidden="true"><label>網站<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <p class="form-errors" id="lfErr" hidden></p>
    <div class="btn-row">
      <button class="btn primary" type="submit" id="lfSend">送出（待審核）</button>
      <button class="btn ghost" type="button" id="lfCancel">取消</button>
    </div>
  </form>`;
}

export function openShopDetail(shop, ctx, { keepState = false } = {}) {
  const dlg = document.getElementById('detailDlg');
  if (!keepState || openId !== shop.id) { expanded = false; formOpen = false; }
  openId = shop.id;
  const visit = ctx.store.getVisit(shop.id);
  const fav = ctx.store.isFav(shop.id);

  dlg.innerHTML = `<div class="detail">
    <div class="row between">
      <div class="card-top">
        ${isOnline(shop) ? '<span class="pill online-pill">🌐 線上店家</span>' : `<span class="pill dist">${esc(shop.city)}${esc(shop.district)}</span>`}
        ${shop.categories.map((c) => { const ci = catInfo(c); return `<span class="pill cat${ci.custom ? ' custom' : ''}">${ci.emoji} ${esc(ci.label)}</span>`; }).join('')}
      </div>
      <button class="btn icon ghost" type="button" id="detailClose" aria-label="關閉">✕</button>
    </div>
    <h2 class="detail-name">${esc(shop.name)}</h2>
    ${shop.tags.length ? `<div class="tags">${shop.tags.map((t) => `<span class="tag">${TAG_EMOJI[t] || '#'} ${esc(t)}</span>`).join('')}</div>` : ''}
    ${shop.note ? `<p class="note">${esc(shop.note)}</p>` : ''}
    ${visit?.memo ? `<p class="memo">📝 ${esc(visit.memo)}</p>` : ''}
    <div class="actions">
      ${isOnline(shop)
        ? (shopLinkUrl(shop) ? `<a class="btn primary" href="${esc(shopLinkUrl(shop))}" target="_blank" rel="noopener noreferrer nofollow">🌐 前往官網／賣場</a>` : '')
        : `<a class="btn primary" href="${esc(mapsUrl(shop))}" target="_blank" rel="noopener">📍 導航</a>`}
      <button class="btn${fav ? ' on' : ''}" data-act="fav" data-id="${esc(shop.id)}">${fav ? '已收入航圖 🧭' : '收入航圖 🧭'}</button>
      <button class="btn${visit ? ' on' : ''}" data-act="visit" data-id="${esc(shop.id)}">${visit ? '已登陸 ⚓️' : '標記登陸 ⚓️'}</button>
    </div>
    <div class="actions sub">
      <button class="btn ghost small" data-act="boost" data-id="${esc(shop.id)}">推一把 🌊 <b class="mono">${shop.boost_count}</b></button>
      <button class="btn ghost small" data-act="sticker" data-id="${esc(shop.id)}">🏷️ 打卡貼紙</button>
      <button class="btn ghost small" data-act="tags" data-id="${esc(shop.id)}">＋補充標籤</button>
      <button class="link small" data-act="report" data-id="${esc(shop.id)}">回報有誤</button>
    </div>

    <section class="detail-links">
      <h3>相關貼文與報導</h3>
      <div id="linksBox">${sbEnabled ? '<p class="hint">載入中…</p>' : '<p class="hint">網站目前是唯讀模式，暫時無法顯示相關貼文。</p>'}</div>
      ${sbEnabled ? `<div id="linkFormBox">${formOpen ? formHTML() : '<button type="button" class="btn small" id="linkAdd">＋補充相關貼文／新聞</button>'}</div>` : ''}
    </section>
  </div>`;

  dlg.querySelector('#detailClose').onclick = () => dlg.close();
  dlg.onclose = () => { openId = null; };
  if (!dlg.open) dlg.showModal();

  const box = dlg.querySelector('#linksBox');
  const showLinks = (links) => {
    if (openId !== shop.id) return;
    box.innerHTML = linksHTML(links);
    box.querySelector('[data-links-toggle]')?.addEventListener('click', () => { expanded = !expanded; showLinks(links); });
  };
  if (sbEnabled) {
    loadLinks(shop.id).then(showLinks).catch(() => { box.innerHTML = '<p class="hint">暫時無法載入相關貼文。</p>'; });
  }

  const formBox = dlg.querySelector('#linkFormBox');
  if (!formBox) return;
  const bindForm = () => {
    const form = formBox.querySelector('#linkForm');
    if (!form) {
      formBox.querySelector('#linkAdd').onclick = () => { formOpen = true; formBox.innerHTML = formHTML(); bindForm(); formBox.querySelector('#lfUrl').focus(); };
      return;
    }
    blurOnBlankTap(form);
    const url = form.querySelector('#lfUrl');
    const title = form.querySelector('#lfTitle');
    const check = form.querySelector('#lfCheck');
    const err = form.querySelector('#lfErr');
    const showErr = (m) => { err.hidden = !m; err.textContent = m || ''; };
    url.oninput = () => {
      url.classList.remove('invalid');
      showErr('');
      const v = url.value.trim();
      const lv = v ? sourceLevel(v) : '';
      check.hidden = !lv;
      if (lv === 'trusted') { check.className = 'url-check ok'; check.textContent = `✅ ${PLATFORM_LABEL[platformOf(v)]}`; }
      else if (lv) { check.className = 'url-check bad'; check.textContent = '⛔ 這個網站不在可接受的清單裡'; }
    };
    title.oninput = () => { title.classList.remove('invalid'); form.querySelector('#lfCount').textContent = charLen(title.value); };
    form.querySelector('#lfCancel').onclick = () => { formOpen = false; formBox.innerHTML = '<button type="button" class="btn small" id="linkAdd">＋補充相關貼文／新聞</button>'; bindForm(); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const u = url.value.trim();
      const t = title.value.trim().replace(/\s+/g, ' ');
      if (sourceLevel(u) !== 'trusted') { showErr('只接受 IG、Threads、Facebook、YouTube、PTT、Dcard 與主要新聞媒體的連結'); url.classList.add('invalid'); return; }
      const known = (cache.get(shop.id) || []).some((l) => linkKey(l.url) === linkKey(u));
      if (known) { showErr('這則連結已經在相關貼文裡了'); return; }
      if (charLen(t) < 4 || charLen(t) > 40) { showErr('標題需要 4～40 字'); title.classList.add('invalid'); return; }
      url.classList.remove('invalid');
      title.classList.remove('invalid');
      showErr('');
      const btn = form.querySelector('#lfSend');
      btn.disabled = true;
      try {
        const turnstileToken = await getTurnstileToken();
        const r = await invokeFn('shop-links', { shopId: shop.id, url: u, title: t, deviceId: deviceId(), website: form.website.value, turnstileToken });
        toast(r?.status === 'already' ? '這則連結已經有人送過了，正在審核或已公開' : '✅ 已送出，待審核通過後公開顯示', 3400);
        formOpen = false;
        formBox.innerHTML = '<button type="button" class="btn small" id="linkAdd">＋補充相關貼文／新聞</button>';
        bindForm();
      } catch (ex) {
        const code = errCode(ex);
        if (code !== 'CANCELLED') showErr(code === 'INVALID' && ex.field === 'title' ? '標題需要 4～40 字，且不能放網址' : errText(ex));
        btn.disabled = false;
      }
    };
  };
  bindForm();
}

// 收藏／登陸等狀態改變時，若詳情正開著就重畫（保留展開與表單狀態）
export function refreshShopDetail(getShop, ctx) {
  const dlg = document.getElementById('detailDlg');
  if (!dlg?.open || !openId || formOpen) return;
  const shop = getShop(openId);
  if (shop) openShopDetail(shop, ctx, { keepState: true });
}
