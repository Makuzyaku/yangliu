// 洋流航圖 · 管理員後台
// 安全性不靠「藏網址」：所有讀寫都由資料庫檢查你的帳號是否在 admins 名單裡。

import { initMarquees } from './marquee.js';
import { initRibbonBackground } from './ribbon-bg.js';
import { initFontScale } from './fontscale.js';
import { mountMultiSelect, mountRegionSelect } from './multiselect.js';
import { ONLINE_CITY, isOnline, webUrl, TAGS, REPORT_ISSUES, parseReportDetail, CATEGORIES, CAT, catInfo, toCategoryValue, PRESET_TAG_SET, MAX_CATS, validCustom, mapKey, linkKey, platformOf, PLATFORM_LABEL, coordsFromMapUrl, bindLatLngInputs, readLatLng, inTaiwan, esc, nameKey, normCity, mapsUrl, toast, downloadBlob, isGoogleMapsUrl, sourceLevel, virusTotalUrl } from './util.js';
import { sbEnabled, getClient, errText } from './sb.js';

const main = document.getElementById('adminMain');
let client;
let shops = [];
let tab = 'pending';
let shopQuery = '';
let shopFilter = 'review';

const panel = (html) => `<section class="panel">${html}</section>`;
const splitList = (s) => String(s || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
const fmtDate = (d) => new Date(d).toLocaleString('zh-TW', { hour12: false });

// ---------- 連結安全顯示 ----------
// 通過白名單的連結才會變成可點擊的 <a>；其他一律以純文字顯示，附 VirusTotal 查毒按鈕。
function unsafeUrlBlock(url, why) {
  return `<div class="unsafe-url">
    <span class="badge warn">⚠️ ${esc(why)}</span>
    <code class="url-text">${esc(url)}</code>
    <div class="btn-row tight">
      <a class="btn small" href="${esc(virusTotalUrl(url))}" target="_blank" rel="noopener noreferrer">🛡️ 用 VirusTotal 檢查</a>
      <button class="btn small ghost" type="button" data-copy="${esc(url)}">📋 複製網址</button>
    </div>
  </div>`;
}

// 線上店家的網址：沿用佐證連結的安全顯示（常見社群／電商網域直接連結，其他網域先查毒）
function linkHtmlFor(city, url) {
  return city === ONLINE_CITY ? `🌐 ${sourceLinkHtml(url)}` : mapLinkHtml(url);
}

function mapLinkHtml(url) {
  if (!url) return '（無）';
  if (isGoogleMapsUrl(url)) return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow">✅ 開啟 Google Maps ↗</a>`;
  return unsafeUrlBlock(url, '不是 Google Maps 官方網址，請勿直接開啟');
}

function sourceLinkHtml(url) {
  if (!url) return '（無）';
  const lv = sourceLevel(url);
  if (lv === 'trusted') return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer nofollow">✅ ${esc(url)}</a>`;
  return unsafeUrlBlock(url, lv === 'invalid' ? '格式不正確的連結' : '未知網域，請先查毒再開啟');
}

// 全頁共用：複製按鈕
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.copy); toast('已複製網址'); } catch { prompt('複製這個網址：', b.dataset.copy); }
});

function fillMarquees() {
  initMarquees();
  initRibbonBackground();
  initFontScale(document.getElementById('fsBtn'));
}

async function loadShops() {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from('shops').select('*').order('id').range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  shops = out;
}

function similarShops(city, district, name) {
  const k = nameKey(name);
  return shops.filter((s) => {
    const sk = nameKey(s.name);
    return (s.city === normCity(city) && s.district === district && sk === k) || (k.length >= 3 && (sk.includes(k) || k.includes(sk)));
  }).slice(0, 5);
}

// ---------- 登入與權限 ----------

async function start() {
  fillMarquees();
  if (!sbEnabled) {
    main.innerHTML = panel('<h2 class="h2">尚未設定</h2><p>請先在 <code>assets/config.js</code> 填入 Supabase 網址與金鑰。</p>');
    return;
  }
  client = await getClient();
  const { data: { session } } = await client.auth.getSession();
  const user = session?.user;

  if (!user || user.is_anonymous) {
    main.innerHTML = panel(`<h2 class="h2">管理員登入</h2>
      <p>請用管理員的 Google 帳號登入。</p>
      <button class="btn primary huge" id="loginBtn">用 Google 登入</button>`);
    main.querySelector('#loginBtn').onclick = async () => {
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${location.origin}${location.pathname}` },
      });
      if (error) toast(errText(error));
    };
    return;
  }

  const { data: isAdmin } = await client.rpc('is_admin');
  if (!isAdmin) {
    main.innerHTML = panel(`<h2 class="h2">這個帳號不是管理員</h2>
      <p>目前登入：<b>${esc(user.email || '')}</b></p>
      <button class="btn" id="logoutBtn">登出</button>`);
    main.querySelector('#logoutBtn').onclick = async () => { await client.auth.signOut(); location.reload(); };
    return;
  }

  await loadShops();
  await render();
}

// ---------- 版面 ----------

async function render() {
  const [{ count: pendingN }, { count: reportN }, { count: feedbackN }, { count: tagN }, { count: linkN }] = await Promise.all([
    client.from('submissions').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    client.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    client.from('feedback').select('id', { count: 'exact', head: true }).eq('status', 'new'),
    client.from('tag_suggestions').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    client.from('shop_links').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ]);
  const reviewN = shops.filter((s) => s.review_note).length;
  const tabs = [
    ['pending', `📥 待審投稿 (${pendingN ?? 0})`],
    ['reports', `🚩 回報 (${reportN ?? 0})`],
    ['shops', `🏪 店家管理${reviewN ? ` (${reviewN} 待確認)` : ''}`],
    ['tags', `🏷️ 標籤協作 (${tagN ?? 0})`],
    ['links', `📰 貼文與新聞 (${linkN ?? 0})`],
    ['feedback', `📮 意見箱 (${feedbackN ?? 0})`],
    ['import', '📦 批次匯入／快照'],
  ];
  main.innerHTML = `<div class="admin-tabs">${tabs.map(([k, l]) => `<button class="chip${tab === k ? ' on' : ''}" data-tab="${k}">${l}</button>`).join('')}
    <button class="chip ghost" id="logoutBtn">登出</button></div><div id="tabBody"></div>`;
  main.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
  main.querySelector('#logoutBtn').onclick = async () => { await client.auth.signOut(); location.reload(); };
  const body = main.querySelector('#tabBody');
  if (tab === 'pending') await renderPending(body);
  else if (tab === 'reports') await renderReports(body);
  else if (tab === 'shops') renderShops(body);
  else if (tab === 'feedback') await renderFeedback(body);
  else if (tab === 'tags') await renderTagCollab(body);
  else if (tab === 'links') await renderLinks(body);
  else renderImport(body);
}

// 多類型：以「中文名稱, 逗號分隔」編輯；預設類型存 id，其他視為自訂類型
const catsToText = (cats) => (cats || []).filter((c) => c !== 'other').map((c) => catInfo(c).label).join(', ');
function textToCats(text) {
  const cats = [...new Set(splitList(text).map(toCategoryValue))].filter((c) => c && c !== 'other');
  if (cats.length < 1 || cats.length > MAX_CATS) throw new Error(`類型需要 1～${MAX_CATS} 個`);
  const bad = cats.find((c) => !CAT[c] && !validCustom(c, 2, 10));
  if (bad) throw new Error(`自訂類型「${bad}」需要 2～10 字，且不能有特殊符號`);
  return cats;
}
// ---------- 下拉式欄位（店家管理、回報原地修改共用） ----------
const CAT_OPTIONS = CATEGORIES.map((c) => ({ value: c.id, label: `${c.emoji} ${c.label}` }));
const TAG_OPTIONS = TAGS.map((t) => ({ value: t.id, label: `${t.emoji} ${t.id}` }));
const shopCats = (s) => (s.categories?.length ? s.categories : [s.category]).filter((c) => c && c !== 'other');

// 依容器裡的 data-f 掛上對應元件：region 縣市＋行政區、cats 類型（最多 3）、tags 標籤
function mountShopFields(root, s) {
  root.querySelectorAll('[data-f="region"]').forEach((el) => mountRegionSelect(el, { city: s.city, district: s.district }));
  root.querySelectorAll('[data-f="cats"]').forEach((el) => mountMultiSelect(el, {
    options: CAT_OPTIONS, selected: shopCats(s), max: MAX_CATS, label: '類型', placeholder: '請至少選一個類型',
  }));
  root.querySelectorAll('[data-f="tags"]').forEach((el) => mountMultiSelect(el, {
    options: TAG_OPTIONS, selected: s.tags || [], label: '標籤', placeholder: '沒有標籤',
  }));
}

// 讀出 root 內「看得到」的下拉欄位；不合法時丟出錯誤訊息
function readShopFields(root) {
  const patch = {};
  const visible = (el) => el && !el.closest('[hidden]');
  const region = root.querySelector('[data-f="region"]');
  if (visible(region)) {
    const { city, district } = region.regionApi.value;
    if (!city || !district) throw new Error('請選擇縣市與行政區');
    patch.city = normCity(city);
    patch.district = district;
  }
  const cats = root.querySelector('[data-f="cats"]');
  if (visible(cats)) {
    const v = cats.msApi.value;
    if (!v.length) throw new Error('請至少選一個類型');
    patch.categories = v.slice(0, MAX_CATS);
  }
  const tags = root.querySelector('[data-f="tags"]');
  if (visible(tags)) patch.tags = tags.msApi.value;
  return patch;
}

// 只更新一筆店家並取回資料庫處理後的結果，同步記憶體裡的 shops
async function saveShop(id, patch) {
  const { data, error } = await client.from('shops').update(patch).eq('id', id).select().maybeSingle();
  if (error) throw new Error(error.code === '23505' ? 'DUPLICATE' : error.message);
  const target = shops.find((x) => x.id === id);
  if (target) Object.assign(target, patch, data && !Array.isArray(data) ? data : {});
}

const CAT_HINT = `預設類型：${CATEGORIES.map((c) => c.label).join('、')}；其他文字會成為自訂類型`;
// 顯示類型／標籤，自訂的加上「自訂」標記
const catBadges = (cats) => (cats || []).map((c) => { const ci = catInfo(c); return `<span class="pill cat${ci.custom ? ' custom' : ''}">${ci.emoji} ${esc(ci.label)}${ci.custom ? ' <small>自訂</small>' : ''}</span>`; }).join(' ');
const tagBadges = (tags) => (tags || []).map((t) => `<span class="tag">${esc(t)}${PRESET_TAG_SET.has(t) ? '' : ' <small class="badge warn">自訂</small>'}</span>`).join(' ') || '（無）';

// ---------- 待審投稿 ----------

// ---------- 同店待審投稿自動合併 ----------
// 「同縣市＋同行政區＋正規化店名相同」或「Google Maps 連結相同（去除追蹤參數）」的待審投稿，會歸成同一組。
// 被「拆開個別審核」的投稿，在這次瀏覽期間會個別顯示（存在 sessionStorage，重新整理也保留）。

const SPLIT_KEY = 'yangliu:adminSplit';
function loadSplit() {
  try { return new Set(JSON.parse(sessionStorage.getItem(SPLIT_KEY) || '[]')); } catch { return new Set(); }
}
function saveSplit(set) {
  try { sessionStorage.setItem(SPLIT_KEY, JSON.stringify([...set])); } catch { /* ignore */ }
}

function groupSubmissions(list, split) {
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const byKey = new Map();
  list.forEach((s, i) => {
    if (split.has(s.id)) return;
    const keys = [`n:${s.city}|${s.district}|${nameKey(s.name)}`];
    const mk = mapKey(s.map_url);
    if (mk) keys.push(`m:${mk}`);
    for (const k of keys) {
      if (byKey.has(k)) parent[find(i)] = find(byKey.get(k));
      else byKey.set(k, i);
    }
  });
  const groups = new Map();
  list.forEach((s, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(s);
  });
  return [...groups.values()].map((g) => g.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)));
}

const uniq = (arr) => [...new Set(arr.filter(Boolean))];

// ---------- 座標欄位 ----------
// 兩個輸入框各自有 <label for>，點欄位以外的空白處不會誤觸。支援貼上「緯度, 經度」自動拆兩欄。
function coordFieldsHTML(prefix, lat, lng) {
  const v = (n) => (n === null || n === undefined ? '' : esc(n));
  return `<div class="field">
      <label class="field-label" for="${prefix}-lat">緯度（lat）</label>
      <input id="${prefix}-lat" name="lat" inputmode="decimal" autocomplete="off" value="${v(lat)}" placeholder="25.0339">
    </div>
    <div class="field">
      <label class="field-label" for="${prefix}-lng">經度（lng）</label>
      <input id="${prefix}-lng" name="lng" inputmode="decimal" autocomplete="off" value="${v(lng)}" placeholder="121.5644">
    </div>`;
}

// 地圖連結改變時自動擷取座標（只在座標欄空白，或先前也是自動帶入時才覆蓋）
function bindCoordFields(item) {
  const latIn = item.querySelector('[name="lat"]');
  const lngIn = item.querySelector('[name="lng"]');
  const mapIn = item.querySelector('[name="map_url"]');
  if (!latIn || !lngIn) return;
  let auto = !latIn.value && !lngIn.value;
  bindLatLngInputs(latIn, lngIn, () => { auto = !latIn.value && !lngIn.value; });
  mapIn?.addEventListener('input', () => {
    const c = coordsFromMapUrl(mapIn.value);
    if (c && (auto || (!latIn.value && !lngIn.value))) {
      latIn.value = c.lat;
      lngIn.value = c.lng;
      auto = true;
      toast('已從地圖連結帶入座標');
    }
  });
}

// 讀取座標；不在台灣範圍時再確認一次
function readCoords(item) {
  const c = readLatLng(item.querySelector('[name="lat"]'), item.querySelector('[name="lng"]'));
  if (!c.ok) throw new Error(c.msg);
  if (c.lat !== null && !inTaiwan(c.lat, c.lng) && !confirm('這組座標不在台灣範圍內，確定要儲存嗎？（請確認緯度、經度沒有填反）')) throw new Error('已取消');
  return c;
}

// 佐證連結公開時的預設標題，例如「IG：海風咖啡」
function defaultLinkTitle(s) {
  const t = `${PLATFORM_LABEL[platformOf(s.source_url)] || '連結'}：${s.name.trim()}`;
  return Array.from(t).slice(0, 40).join('');
}

// 類型：勾選＋額外輸入 → 驗證 1～3 個
function finalCats(values) {
  const cats = uniq(values.map(toCategoryValue)).filter((c) => c !== 'other');
  if (cats.length < 1 || cats.length > MAX_CATS) throw new Error(`類型需要 1～${MAX_CATS} 個（目前 ${cats.length} 個）`);
  const bad = cats.find((c) => !CAT[c] && !validCustom(c, 2, 10));
  if (bad) throw new Error(`自訂類型「${bad}」需要 2～10 字，且不能有特殊符號`);
  return cats;
}

async function renderPending(body) {
  const { data, error } = await client.from('submissions').select('*').eq('status', 'pending').order('created_at');
  if (error) { body.innerHTML = panel(`<p>${esc(errText(error))}</p>`); return; }
  if (!data.length) { body.innerHTML = panel('<p class="empty">目前沒有待審投稿 🎉</p>'); return; }

  const split = loadSplit();
  const groups = groupSubmissions(data, split);
  const byIdSub = new Map(data.map((x) => [x.id, x]));
  const byShopId = new Map(shops.map((s) => [s.id, s]));
  const multi = groups.filter((g) => g.length > 1).length;

  body.innerHTML = panel(`
    <p class="hint">共 ${data.length} 筆投稿，整理成 ${groups.length} 組${multi ? `，其中 ${multi} 組是多人投稿同一間店` : ''}。${split.size ? ' <button class="link" id="resetSplit">重設分組</button>' : ''}</p>
    ${groups.map((g, gi) => {
      const first = g[0];
      const n = g.length;
      const catUnion = uniq(g.flatMap((s) => (s.categories?.length ? s.categories : [s.category]))).filter((c) => c !== 'other');
      const tagUnion = uniq(g.flatMap((s) => s.tags || []));
      const names = uniq(g.map((s) => s.name.trim()));
      const maps = uniq(g.map((s) => s.map_url));
      const onlineGroup = first.city === ONLINE_CITY;
      const goodMap = (onlineGroup ? maps.find((m) => webUrl(m)) : maps.find((m) => isGoogleMapsUrl(m))) || maps[0] || '';
      const sim = similarShops(first.city, first.district, first.name);
      const mk = mapKey(first.map_url);
      const mapHit = mk ? shops.find((s) => s.map_url && mapKey(s.map_url) === mk) : null;
      const acks = g.filter((s) => s.dup_ack);
      return `<div class="admin-item group" data-gi="${gi}" data-ids="${g.map((s) => s.id).join(',')}" data-online="${onlineGroup ? '1' : ''}">
        <div class="row between">
          <b>${esc(first.name)}・${esc(first.city)}${esc(first.district)}</b>
          ${n > 1 ? `<span class="badge hot">🔥 ${n} 人同時投稿</span>` : `<span class="mono small muted">#${first.id}・${fmtDate(first.created_at)}</span>`}
        </div>
        ${mapHit ? `<p class="dup-box warn">⚠️ 這個 Google Maps 地點已經是上架店家：${esc(mapHit.name)}（${esc(mapHit.district)}・${esc(mapHit.status)}）</p>` : ''}
        ${sim.length ? `<p class="dup-box">💡 名單裡名字相近：${sim.map((x) => `${esc(x.name)}（${esc(x.district)}・${esc(x.status)}）`).join('、')}</p>` : ''}
        ${acks.map((s) => `<p class="dup-box warn">🏪 投稿人 #${s.id} 表示這不是同一間店（例如不同分店）${s.dup_shop_id ? `，相近的上架店家：${esc(byShopId.get(s.dup_shop_id)?.name || s.dup_shop_id)}` : ''}</p>`).join('')}

        <div class="admin-grid">
          <label>店名<input name="name" value="${esc(names[0])}"></label>
          <label>行政區<input name="district" value="${esc(first.district)}"></label>
          <label>${onlineGroup ? '官網／賣場網址' : '地圖連結'}<input name="map_url" value="${esc(goodMap)}"></label>
          ${onlineGroup ? '' : (() => { const withC = g.find((x) => x.lat !== null && x.lat !== undefined); const c = withC ? { lat: withC.lat, lng: withC.lng } : coordsFromMapUrl(goodMap); return coordFieldsHTML(`g${gi}`, c?.lat, c?.lng); })()}
        </div>
        ${names.length > 1 ? `<p class="small">其他人寫的店名：${names.slice(1).map((x) => `<button type="button" class="chip small" data-fill="name" data-v="${esc(x)}">${esc(x)}</button>`).join(' ')}</p>` : ''}
        ${maps.length > 1 ? `<p class="small">其他人附的地圖連結：${maps.filter((m) => m !== goodMap).map((m) => isGoogleMapsUrl(m) ? `<button type="button" class="chip small" data-fill="map_url" data-v="${esc(m)}">使用這個連結</button> <code class="url-text">${esc(m)}</code>` : unsafeUrlBlock(m, '不是 Google Maps 官方網址')).join(' ')}</p>` : ''}

        <fieldset class="field">
          <legend>類型（所有投稿的聯集，勾選要保留的，最多 ${MAX_CATS} 個）</legend>
          <div class="chip-list">${catUnion.map((c) => { const ci = catInfo(c); return `<label class="chip-check${ci.custom ? ' custom' : ''}"><input type="checkbox" name="cat" value="${esc(c)}" ${catUnion.length <= MAX_CATS ? 'checked' : ''}> ${ci.emoji} ${esc(ci.label)}${ci.custom ? ' <small>自訂</small>' : ''}</label>`; }).join('')}</div>
          <input name="cat_extra" placeholder="其他類型（逗號分隔，可留空）" title="${esc(CAT_HINT)}">
        </fieldset>
        <fieldset class="field">
          <legend>特色標籤（所有投稿的聯集，勾選要保留的）</legend>
          <div class="chip-list">${tagUnion.map((t) => `<label class="chip-check${PRESET_TAG_SET.has(t) ? '' : ' custom'}"><input type="checkbox" name="tag" value="${esc(t)}" checked> ${esc(t)}${PRESET_TAG_SET.has(t) ? '' : ' <small>自訂</small>'}</label>`).join('') || '<span class="small muted">投稿沒有附標籤</span>'}</div>
          <input name="tag_extra" placeholder="其他標籤（逗號分隔，可留空）">
        </fieldset>

        <div class="sub-list">
          ${g.map((s) => `<div class="sub-entry" data-sid="${s.id}">
            <div class="row between">
              <span class="mono small muted">#${s.id}・${esc(s.user_email || s.user_id || '')}・${fmtDate(s.created_at)}</span>
              <button type="button" class="chip small" data-fill="note" data-v="${esc(s.reason)}">用這則當前台備註</button>
            </div>
            <p class="reason-text">${esc(s.reason)}</p>
            <dl>
              <dt>${s.city === ONLINE_CITY ? '網址' : '地圖'}</dt><dd>${linkHtmlFor(s.city, s.map_url)}</dd>
              <dt>佐證</dt><dd>${sourceLinkHtml(s.source_url)}</dd>
            </dl>
            ${s.source_url && sourceLevel(s.source_url) === 'trusted' ? `<div class="publish-link">
              <label class="check"><input type="checkbox" name="pub" value="${s.id}"> 核准時一併將此佐證連結公開顯示於「相關貼文與報導」</label>
              <input name="pubTitle-${s.id}" maxlength="40" value="${esc(defaultLinkTitle(s))}" aria-label="公開時的標題（4～40 字）" placeholder="公開時的標題（4～40 字）">
            </div>` : ''}
            ${n > 1 ? `<div class="btn-row tight"><button type="button" class="btn small danger" data-a="ban-one">⛔ 只退回這則並封鎖此人</button></div>` : ''}
          </div>`).join('')}
        </div>

        <div class="field">
          <label class="field-label" for="note-${gi}">前台備註（卡片上的簡短介紹，可直接編輯）</label>
          <textarea id="note-${gi}" name="note" rows="2" maxlength="200" placeholder="可以點上面任一則「用這則當前台備註」，或自己寫"></textarea>
        </div>
        <div class="field">
          <label class="field-label" for="anote-${gi}">退回原因／給投稿者的備註</label>
          <input id="anote-${gi}" name="admin_note" placeholder="例：找不到這間店的資料">
        </div>
        <div class="btn-row">
          <button class="btn primary" data-a="approve">✅ ${n > 1 ? `合併核准上架（${n} 筆 → 1 間）` : '核准上架'}</button>
          <button class="btn" data-a="reject">↩️ ${n > 1 ? '全部退回' : '退回'}</button>
          ${n === 1 ? '<button class="btn danger" data-a="ban">⛔ 退回並封鎖</button>' : '<button class="btn ghost" data-a="split">✂️ 拆開個別審核</button>'}
        </div>
      </div>`;
    }).join('')}`);

  body.querySelector('#resetSplit')?.addEventListener('click', () => { saveSplit(new Set()); render(); });

  body.querySelectorAll('.admin-item.group').forEach((item) => {
    bindCoordFields(item);
    const ids = item.dataset.ids.split(',').map(Number);
    const val = (n) => item.querySelector(`[name="${n}"]`).value.trim();
    item.addEventListener('click', (e) => {
      const f = e.target.closest('[data-fill]');
      if (f) item.querySelector(`[name="${f.dataset.fill}"]`).value = f.dataset.v;
    });
    // 類型勾選上限
    item.addEventListener('change', (e) => {
      if (e.target.name === 'cat' && e.target.checked && item.querySelectorAll('input[name="cat"]:checked').length > MAX_CATS) {
        e.target.checked = false;
        toast(`類型最多 ${MAX_CATS} 個`);
      }
    });
    item.querySelectorAll('[data-a]').forEach((btn) => {
      btn.onclick = async () => {
        const a = btn.dataset.a;
        if (a === 'split') {
          const sp = loadSplit();
          ids.forEach((id) => sp.add(id));
          saveSplit(sp);
          render();
          return;
        }
        if ((a === 'ban' || a === 'ban-one') && !confirm('確定要退回並封鎖這位投稿者嗎？他之後將無法投稿與回報。')) return;
        if (a === 'reject' && ids.length > 1 && !confirm(`確定要退回這一組全部 ${ids.length} 筆投稿嗎？`)) return;
        const isOnlineGroup = item.dataset.online === '1';
        if (a === 'approve' && !isOnlineGroup && !isGoogleMapsUrl(val('map_url')) && !confirm('地圖連結看起來不是 Google Maps 官方網址，仍要上架嗎？')) return;
        if (a === 'approve' && isOnlineGroup && !webUrl(val('map_url')) && !confirm('網址看起來不是 https:// 開頭的正常網址，仍要上架嗎？')) return;
        btn.disabled = true;
        try {
          if (a === 'approve') {
            const coords = isOnlineGroup ? { lat: null, lng: null } : readCoords(item);
            const cats = finalCats([...item.querySelectorAll('input[name="cat"]:checked')].map((i) => i.value).concat(splitList(val('cat_extra'))));
            const tags = uniq([...item.querySelectorAll('input[name="tag"]:checked')].map((i) => i.value).concat(splitList(val('tag_extra'))));
            // 勾選要公開的佐證連結（只接受白名單網域、標題 4～40 字）
            const links = [...item.querySelectorAll('input[name="pub"]:checked')].map((cb) => {
              const sub = byIdSub.get(Number(cb.value));
              const title = item.querySelector(`[name="pubTitle-${cb.value}"]`).value.trim();
              const n = Array.from(title).length;
              if (n < 4 || n > 40) throw new Error(`公開連結的標題需要 4～40 字（#${cb.value}）`);
              return { url: sub.source_url, url_key: linkKey(sub.source_url), title, platform: platformOf(sub.source_url) };
            });
            const args = {
              p_ids: ids, p_name: val('name'), p_district: val('district'), p_categories: cats,
              p_tags: tags, p_note: val('note'), p_map_url: val('map_url'),
            };
            if (links.length) args.p_links = uniq(links.map((l) => l.url_key)).map((k) => links.find((l) => l.url_key === k));
            const { data: newId, error } = await client.rpc('approve_submission_group', args);
            if (error) throw error;
            // 座標以管理員確認後的欄位為準（空白則清除）
            const { error: e2 } = await client.from('shops').update({ lat: coords.lat, lng: coords.lng }).eq('id', newId);
            if (e2) throw e2;
            toast(ids.length > 1 ? `已合併上架：${newId}（${ids.length} 筆投稿都標記為通過）` : `已上架：${newId}`, 3400);
            await loadShops();
          } else if (a === 'reject') {
            const { error } = await client.rpc('reject_submission_group', { p_ids: ids, p_note: val('admin_note') });
            if (error) throw error;
            toast('已退回');
          } else {
            const sid = a === 'ban-one' ? Number(btn.closest('[data-sid]').dataset.sid) : ids[0];
            const { error } = await client.rpc('reject_submission', { p_id: sid, p_note: val('admin_note'), p_ban: true });
            if (error) throw error;
            toast('已退回並封鎖');
          }
          render();
        } catch (e) {
          toast(/[一-鿿]/.test(e.message || '') ? e.message : errText(e), 3400);
          btn.disabled = false;
        }
      };
    });
  });
}

// ---------- 回報 ----------

const KIND_TEXT = { closed: '🚪 歇業／搬遷', wrong: '✏️ 資訊有誤', other: '💬 其他' };
const ISSUE = Object.fromEntries(REPORT_ISSUES.map((i) => [i.code, i]));
// 可以原地修改的問題 → 對應的欄位
const EDITABLE = ['category', 'tags', 'area', 'name', 'map', 'note'];
const QUICK_LABEL = { category: '類型', tags: '標籤', area: '縣市／行政區', name: '店名', map: '地圖／座標', note: '備註' };

function issueEditor(code, s, open) {
  const hid = open ? '' : ' hidden';
  if (code === 'category') return `<div class="fix-field" data-fix="category"${hid}><div data-f="cats"></div></div>`;
  if (code === 'tags') return `<div class="fix-field" data-fix="tags"${hid}><div data-f="tags"></div></div>`;
  if (code === 'area') return `<div class="fix-field" data-fix="area"${hid}><div data-f="region"></div></div>`;
  if (code === 'name') return `<div class="fix-field" data-fix="name"${hid}><label>店名<input name="name" value="${esc(s.name)}"></label></div>`;
  if (code === 'map') return `<div class="fix-field" data-fix="map"${hid}><label>地圖連結<input name="map_url" value="${esc(s.map_url)}"></label>
      <div class="admin-grid">${coordFieldsHTML(`r-${esc(s.id)}-${Math.random().toString(36).slice(2, 7)}`, s.lat, s.lng)}</div></div>`;
  if (code === 'note') return `<div class="fix-field" data-fix="note"${hid}><label>前台備註<input name="note" value="${esc(s.note)}"></label></div>`;
  return '';
}

async function renderReports(body) {
  const { data, error } = await client.from('reports').select('*').eq('status', 'open').order('created_at');
  if (error) { body.innerHTML = panel(`<p>${esc(errText(error))}</p>`); return; }
  if (!data.length) { body.innerHTML = panel('<p class="empty">目前沒有待處理的回報 🎉</p>'); return; }
  const byShop = new Map(shops.map((x) => [x.id, x]));
  const countByShop = data.reduce((m, r) => m.set(r.shop_id, (m.get(r.shop_id) || 0) + 1), new Map());

  body.innerHTML = panel(data.map((r) => {
    const s = byShop.get(r.shop_id);
    const parsed = parseReportDetail(r.detail);
    // 舊格式：歇業回報視為「已歇業」，其他（資訊有誤／其他）提供快速修改按鈕
    const issues = parsed.legacy ? (r.kind === 'closed' ? ['closed'] : []) : parsed.issues;
    const legacyEdit = parsed.legacy && r.kind !== 'closed';
    const wanted = issues.filter((c) => EDITABLE.includes(c));
    const editors = !s ? '' : legacyEdit
      ? EDITABLE.map((c) => issueEditor(c, s, false)).join('')
      : wanted.map((c) => issueEditor(c, s, true)).join('');
    const issueChips = issues.length
      ? issues.map((c) => `<span class="badge${c === 'closed' ? ' warn' : ''}">${ISSUE[c].emoji} ${esc(ISSUE[c].label)}</span>`).join(' ')
      : `${KIND_TEXT[r.kind] || esc(r.kind)}<span class="muted small">（舊格式回報）</span>`;
    return `<div class="admin-item report-item" data-id="${r.id}" data-shop="${esc(r.shop_id)}">
      <div class="row between"><b>${esc(s?.name || r.shop_id)}</b>
        <span class="mono small muted">${fmtDate(r.created_at)}</span></div>
      <dl>
        <dt>店家</dt><dd>${s ? `${esc(s.city)}${esc(s.district)}・${esc(s.status)}・${esc(shopCats(s).map((c) => catInfo(c).label).join('、'))}・${isOnline(s) ? `網址：${sourceLinkHtml(s.map_url)}` : `<a href="${esc(mapsUrl({ ...s, mapUrl: s.map_url }))}" target="_blank" rel="noopener">地圖 ↗</a>`}` : '已刪除'}</dd>
        <dt>問題</dt><dd class="issue-chips">${issueChips} ${countByShop.get(r.shop_id) > 1 ? `<span class="badge">此店共 ${countByShop.get(r.shop_id)} 筆回報</span>` : ''}</dd>
        <dt>說明</dt><dd>${esc(parsed.note) || '（無）'}</dd>
      </dl>
      ${legacyEdit && s ? `<div class="quick-fix" role="group" aria-label="快速修改欄位">
          <span class="small muted">快速修改欄位：</span>
          ${EDITABLE.map((c) => `<button type="button" class="chip small" data-quick="${c}" aria-pressed="false">${QUICK_LABEL[c]}</button>`).join('')}
        </div>` : ''}
      ${editors ? `<div class="fix-box">${editors}</div>` : ''}
      <div class="btn-row">
        ${editors ? `<button class="btn primary" data-a="fix"${legacyEdit ? ' disabled' : ''}>💾 儲存修改並標記已處理</button>` : ''}
        <button class="btn danger" data-a="close">🚪 確認歇業（下架）</button>
        <button class="btn" data-a="resolved">✅ 僅標記已處理</button>
        <button class="btn ghost" data-a="dismissed">忽略</button>
      </div>
    </div>`;
  }).join(''));

  body.querySelectorAll('.report-item').forEach((item) => {
    const s = byShop.get(item.dataset.shop);
    if (s) {
      mountShopFields(item, s);
      item.querySelectorAll('.fix-field[data-fix="map"]').forEach((f) => bindCoordFields(f));
    }
    const fixBtn = item.querySelector('[data-a="fix"]');
    // 舊格式回報：點欄位按鈕展開／收合對應的修改欄位
    item.querySelectorAll('[data-quick]').forEach((q) => {
      q.onclick = () => {
        const f = item.querySelector(`.fix-field[data-fix="${q.dataset.quick}"]`);
        f.hidden = !f.hidden;
        q.classList.toggle('on', !f.hidden);
        q.setAttribute('aria-pressed', String(!f.hidden));
        if (fixBtn) fixBtn.disabled = !item.querySelector('.fix-field:not([hidden])');
      };
    });
    const markReport = async (status, byShopId = false) => {
      const { error } = await client.from('reports').update({ status })
        .eq(byShopId ? 'shop_id' : 'id', byShopId ? item.dataset.shop : Number(item.dataset.id))
        .eq('status', 'open');
      if (error) throw error;
    };
    item.querySelectorAll('[data-a]').forEach((btn) => {
      btn.onclick = async () => {
        const a = btn.dataset.a;
        if (a === 'close' && !confirm('確定把這間店標記為歇業？前台將不再顯示（資料仍保留）。')) return;
        let patch = null;
        if (a === 'fix') {
          try {
            patch = readShopFields(item);
            const open = (code) => item.querySelector(`.fix-field[data-fix="${code}"]:not([hidden])`);
            if (open('name')) {
              const v = open('name').querySelector('[name="name"]').value.trim();
              if (!v) throw new Error('店名不能空白');
              patch.name = v;
            }
            if (open('note')) patch.note = open('note').querySelector('[name="note"]').value.trim();
            if (open('map')) {
              const f = open('map');
              patch.map_url = f.querySelector('[name="map_url"]').value.trim();
              const c = readCoords(f);
              patch.lat = c.lat;
              patch.lng = c.lng;
            }
            if (!Object.keys(patch).length) throw new Error('沒有要修改的欄位');
          } catch (err) { toast(err.message, 3200); return; }
        }
        btn.disabled = true;
        try {
          if (a === 'fix') {
            await saveShop(item.dataset.shop, patch);
            await markReport('resolved');
            toast('已更新店家資料，並標記為已處理');
          } else if (a === 'close') {
            const { error } = await client.from('shops').update({ status: 'closed' }).eq('id', item.dataset.shop);
            if (error) throw error;
            const target = shops.find((x) => x.id === item.dataset.shop);
            if (target) target.status = 'closed';
            await markReport('resolved', true);
            toast('已下架並處理這間店的所有回報');
          } else {
            await markReport(a === 'dismissed' ? 'dismissed' : 'resolved');
            toast('已處理');
          }
          render();
        } catch (e) {
          toast(errText(e), 3200);
          btn.disabled = false;
        }
      };
    });
  });
}

// ---------- 店家管理 ----------

const SHOP_PAGE = 40;

// 搜尋列只在進入分頁時建立一次；之後搜尋、切換篩選只重繪 #shopList，不會重建 #shopQ（避免打斷輸入法組字）
function renderShops(body) {
  // 智慧預設：沒有待確認的店家時，不要停在「待確認」而顯示 0 間
  if (shopFilter === 'review' && !shops.some((s) => s.review_note)) shopFilter = 'approved';

  body.innerHTML = panel(`
    <div class="row">
      <input id="shopQ" type="search" placeholder="搜尋店名、區、id…" autocomplete="off" value="${esc(shopQuery)}" style="flex:2 1 200px">
      <select id="shopF" aria-label="篩選">
        <option value="review">⚠️ 待確認</option>
        <option value="all">全部</option>
        <option value="approved">上架中</option>
        <option value="closed">已歇業</option>
        <option value="hidden">已下架</option>
        <option value="nocoord">📍 缺少座標</option>
      </select>
      <button type="button" class="chip" id="noCoordBtn">📍 缺少座標</button>
    </div>
    <p class="hint" id="shopCount"></p>
    <div id="shopList"></div>`);

  const q = body.querySelector('#shopQ');
  let t;
  let composing = false;
  const search = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (composing) return;
      shopQuery = q.value;
      renderShopList(body);
    }, 250);
  };
  q.addEventListener('compositionstart', () => { composing = true; clearTimeout(t); });
  q.addEventListener('compositionend', () => { composing = false; search(); });
  q.addEventListener('input', (e) => { if (composing || e.isComposing) return; search(); });
  body.querySelector('#shopF').onchange = (e) => { shopFilter = e.target.value; renderShopList(body); };
  body.querySelector('#noCoordBtn').onclick = () => { shopFilter = shopFilter === 'nocoord' ? 'all' : 'nocoord'; renderShopList(body); };
  renderShopList(body);
}

function renderShopList(body) {
  const k = nameKey(shopQuery);
  const noCoord = (s) => s.lat === null || s.lat === undefined;
  let list = shops;
  if (shopFilter === 'review') list = list.filter((s) => s.review_note);
  else if (shopFilter === 'nocoord') list = list.filter((s) => s.status === 'approved' && noCoord(s));
  else if (shopFilter !== 'all') list = list.filter((s) => s.status === shopFilter);
  if (k) list = list.filter((s) => nameKey(`${s.name}${s.city}${s.district}${s.id}${(s.tags || []).join('')}`).includes(k));
  const shown = list.slice(0, SHOP_PAGE);
  const noCoordN = shops.filter((s) => s.status === 'approved' && noCoord(s)).length;

  body.querySelector('#shopF').value = shopFilter;
  const ncBtn = body.querySelector('#noCoordBtn');
  ncBtn.textContent = `📍 缺少座標（${noCoordN}）`;
  ncBtn.classList.toggle('on', shopFilter === 'nocoord');
  body.querySelector('#shopCount').textContent = `共 ${list.length} 間${list.length > shown.length ? `，顯示前 ${shown.length} 間（請用搜尋縮小範圍）` : ''}`;

  const box = body.querySelector('#shopList');
  box.innerHTML = shown.map((s) => `<div class="admin-item" data-id="${esc(s.id)}">
      <div class="row between"><b>${esc(s.name)}</b><span class="mono small muted">${esc(s.id)}・🌊${s.boost_count}</span></div>
      ${s.review_note ? `<p class="dup-box warn">⚠️ ${esc(s.review_note)}
        <label class="check"><input type="checkbox" name="clear_review"> 已確認，清除這則提醒</label></p>` : ''}
      <div class="admin-grid">
        <label>店名<input name="name" value="${esc(s.name)}"></label>
        <div class="admin-wide" data-f="region"></div>
        <div class="admin-wide" data-f="cats"></div>
        <div class="admin-wide" data-f="tags"></div>
        <label>捷運線（逗號分隔）<input name="mrt" value="${esc((s.mrt || []).join(', '))}"></label>
        <label>前台備註<input name="note" value="${esc(s.note)}"></label>
        <label>地圖連結<input name="map_url" value="${esc(s.map_url)}"></label>
        ${coordFieldsHTML(`s-${esc(s.id)}`, s.lat, s.lng)}
        <label>狀態<select name="status">
          ${['approved', 'closed', 'hidden'].map((st) => `<option value="${st}" ${st === s.status ? 'selected' : ''}>${{ approved: '上架中', closed: '已歇業', hidden: '已下架' }[st]}</option>`).join('')}
        </select></label>
      </div>
      <div class="btn-row"><button class="btn primary small" data-a="save">💾 儲存</button></div>
    </div>`).join('') || '<p class="empty">沒有符合的店家</p>';

  box.querySelectorAll('.admin-item').forEach((item) => {
    const shop = shops.find((x) => x.id === item.dataset.id);
    mountShopFields(item, shop);
    bindCoordFields(item);
    const val = (n) => item.querySelector(`[name="${n}"]`).value.trim();
    item.querySelector('[data-a="save"]').onclick = async (e) => {
      const btn = e.currentTarget;
      const patch = {
        name: val('name'), mrt: splitList(val('mrt')), note: val('note'), map_url: val('map_url'), status: val('status'),
      };
      if (!patch.name) { toast('店名不能空白'); return; }
      try { Object.assign(patch, readShopFields(item)); } catch (err) { toast(err.message, 3200); return; }
      try {
        const c = readCoords(item);
        patch.lat = c.lat;
        patch.lng = c.lng;
      } catch (err) { toast(err.message, 3200); return; }
      const clear = item.querySelector('[name="clear_review"]');
      if (clear?.checked) patch.review_note = null;
      btn.disabled = true;
      try {
        // 只更新這一筆，並取回資料庫處理後的結果（例如觸發器同步的 category），不再重撈全站店家
        await saveShop(item.dataset.id, patch);
        toast('已儲存');
        renderShopList(body);
      } catch (err) {
        toast(errText(err), 3200);
        btn.disabled = false;
      }
    };
  });
}

// ---------- 標籤協作 ----------

async function renderTagCollab(body) {
  const [{ data: sugg, error: e1 }, { data: logs, error: e2 }] = await Promise.all([
    client.from('tag_suggestions').select('*').eq('status', 'pending').order('created_at').limit(100),
    client.from('shop_tag_logs').select('*').order('created_at', { ascending: false }).limit(60),
  ]);
  if (e1 || e2) { body.innerHTML = panel(`<p>${esc(errText(e1 || e2))}</p>`); return; }
  const byId = new Map(shops.map((s) => [s.id, s]));
  const shopLine = (id) => { const s = byId.get(id); return s ? `${esc(s.name)}<span class="mono muted small">・${esc(s.city)}${esc(s.district)}</span>` : esc(id); };
  const src = (r) => `<span class="mono muted small" title="來源雜湊（不含原始 IP）">#${esc((r.ip_hash || r.device_id || '—').slice(0, 8))}</span>`;

  body.innerHTML = panel(`
    <h2 class="h2">待審核自訂標籤</h2>
    <p class="hint">核准後會自動寫入該店家的標籤。可以先修改文字再核准。</p>
    ${(sugg || []).map((t) => `<div class="admin-item" data-sid="${t.id}">
      <div class="row between"><b>${shopLine(t.shop_id)}</b><span class="mono small muted">${fmtDate(t.created_at)} ${src(t)}</span></div>
      <div class="row">
        <input name="tag" value="${esc(t.tag)}" maxlength="12" aria-label="標籤文字" style="flex:1 1 140px">
        <button class="btn small primary" data-a="approve">✅ 核准</button>
        <button class="btn small" data-a="reject">↩️ 退回</button>
      </div>
      <p class="small muted">目前標籤：${tagBadges(byId.get(t.shop_id)?.tags)}</p>
    </div>`).join('') || '<p class="empty">目前沒有待審核的標籤 🎉</p>'}
  `) + panel(`
    <h2 class="h2">近期群眾免審標籤紀錄</h2>
    <p class="hint">訪客從預設標籤直接補上的紀錄（最新 60 筆）。發現亂標，按「撤銷」就會從店家移除。</p>
    ${(logs || []).map((l) => `<div class="admin-item compact${l.reverted ? ' is-reverted' : ''}" data-lid="${l.id}">
      <div class="row between">
        <span><span class="tag">${esc(l.tag)}</span> → ${shopLine(l.shop_id)}</span>
        <span class="mono small muted">${fmtDate(l.created_at)} ${src(l)}</span>
      </div>
      ${l.reverted ? `<p class="small muted">已於 ${fmtDate(l.reverted_at)} 撤銷</p>` : '<div class="btn-row tight"><button class="btn small danger" data-a="revert">↩️ 一鍵撤銷</button></div>'}
    </div>`).join('') || '<p class="empty">還沒有群眾補標籤的紀錄</p>'}
  `);

  body.querySelectorAll('[data-sid]').forEach((item) => {
    const id = Number(item.dataset.sid);
    item.querySelectorAll('[data-a]').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const { error } = btn.dataset.a === 'approve'
            ? await client.rpc('approve_tag_suggestion', { p_id: id, p_tag: item.querySelector('[name="tag"]').value.trim() })
            : await client.rpc('reject_tag_suggestion', { p_id: id });
          if (error) throw error;
          toast(btn.dataset.a === 'approve' ? '已核准並寫入店家標籤' : '已退回');
          await loadShops();
          render();
        } catch (err) {
          toast(errText(err), 3200);
          btn.disabled = false;
        }
      };
    });
  });
  body.querySelectorAll('[data-lid] [data-a="revert"]').forEach((btn) => {
    btn.onclick = async () => {
      const item = btn.closest('[data-lid]');
      if (!confirm('確定撤銷這個標籤？會從店家的標籤中移除。')) return;
      btn.disabled = true;
      try {
        const { error } = await client.rpc('revert_crowd_tag', { p_log_id: Number(item.dataset.lid) });
        if (error) throw error;
        toast('已撤銷');
        await loadShops();
        render();
      } catch (err) {
        toast(errText(err), 3200);
        btn.disabled = false;
      }
    };
  });
}

// ---------- 貼文與新聞 ----------

async function renderLinks(body) {
  const [{ data: pending, error: e1 }, { data: live, error: e2 }] = await Promise.all([
    client.from('shop_links').select('*').eq('status', 'pending').order('created_at').limit(100),
    client.from('shop_links').select('*').eq('status', 'approved').order('approved_at', { ascending: false }).limit(50),
  ]);
  if (e1 || e2) { body.innerHTML = panel(`<p>${esc(errText(e1 || e2))}</p>`); return; }
  const byId = new Map(shops.map((s) => [s.id, s]));
  const shopLine = (id) => { const s = byId.get(id); return s ? `${esc(s.name)}<span class="mono muted small">・${esc(s.city)}${esc(s.district)}</span>` : esc(id); };
  const plat = (p) => `<span class="plat plat-${esc(p)}">${esc(PLATFORM_LABEL[p] || p)}</span>`;

  body.innerHTML = panel(`
    <h2 class="h2">待審核的相關貼文與報導</h2>
    <p class="hint">都已通過白名單網域檢查；仍建議先用 VirusTotal 確認，再決定是否公開。標題可以先修改再核准（4～40 字）。</p>
    ${(pending || []).map((l) => `<div class="admin-item" data-lid="${l.id}">
      <div class="row between"><b>${shopLine(l.shop_id)}</b><span class="mono small muted">${fmtDate(l.created_at)}</span></div>
      <div class="row">${plat(l.platform)}<input name="title" value="${esc(l.title)}" maxlength="40" aria-label="標題" style="flex:1 1 180px"></div>
      <div>${sourceLinkHtml(l.url)}</div>
      <div class="btn-row tight">
        <a class="btn small" href="${esc(virusTotalUrl(l.url))}" target="_blank" rel="noopener noreferrer">🛡️ 用 VirusTotal 檢查</a>
        <button class="btn small primary" data-a="approve">✅ 核准公開</button>
        <button class="btn small" data-a="reject">↩️ 退回</button>
      </div>
    </div>`).join('') || '<p class="empty">目前沒有待審核的連結 🎉</p>'}
  `) + panel(`
    <h2 class="h2">已上架連結</h2>
    <p class="hint">最新 50 則。連結失效或不適合時可以直接刪除。</p>
    ${(live || []).map((l) => `<div class="admin-item compact" data-live="${l.id}">
      <div class="row between"><span>${plat(l.platform)} ${esc(l.title)}</span><span class="mono small muted">${fmtDate(l.approved_at || l.created_at)}${l.source === 'submission' ? '・投稿佐證' : ''}</span></div>
      <p class="small">→ ${shopLine(l.shop_id)}</p>
      <div class="small">${sourceLinkHtml(l.url)}</div>
      <div class="btn-row tight"><button class="btn small danger" data-a="delete">🗑️ 刪除</button></div>
    </div>`).join('') || '<p class="empty">還沒有已上架的連結</p>'}
  `);

  body.querySelectorAll('[data-lid]').forEach((item) => {
    const id = Number(item.dataset.lid);
    item.querySelectorAll('[data-a]').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          if (btn.dataset.a === 'approve') {
            const title = item.querySelector('[name="title"]').value.trim();
            const n = Array.from(title).length;
            if (n < 4 || n > 40) throw new Error('標題需要 4～40 字');
            const { error } = await client.rpc('approve_shop_link', { p_id: id, p_title: title });
            if (error) throw error;
            toast('已核准公開');
          } else {
            const { error } = await client.rpc('reject_shop_link', { p_id: id });
            if (error) throw error;
            toast('已退回');
          }
          render();
        } catch (err) {
          toast(/[\u4e00-\u9fff]/.test(err.message || '') ? err.message : errText(err), 3200);
          btn.disabled = false;
        }
      };
    });
  });
  body.querySelectorAll('[data-live] [data-a="delete"]').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('確定要刪除這則連結嗎？刪除後無法復原。')) return;
      btn.disabled = true;
      try {
        const { error } = await client.from('shop_links').delete().eq('id', Number(btn.closest('[data-live]').dataset.live));
        if (error) throw error;
        toast('已刪除');
        render();
      } catch (err) {
        toast(errText(err), 3200);
        btn.disabled = false;
      }
    };
  });
}

// ---------- 意見箱 ----------

const FB_CAT = { feature: '💡 功能建議', data: '🗂️ 資料回報', collab: '🤝 合作聯繫' };
const FB_STATUS = { new: '未讀', read: '已讀', spam: '垃圾／用語不當' };
let fbFilter = 'new';

async function renderFeedback(body) {
  let q = client.from('feedback').select('*').order('created_at', { ascending: false }).limit(100);
  if (fbFilter !== 'all') q = q.eq('status', fbFilter);
  const { data, error } = await q;
  if (error) { body.innerHTML = panel(`<p>${esc(errText(error))}</p>`); return; }

  body.innerHTML = panel(`
    <div class="row">
      <select id="fbF" aria-label="篩選">
        ${['new', 'read', 'spam', 'all'].map((k) => `<option value="${k}" ${fbFilter === k ? 'selected' : ''}>${k === 'all' ? '全部' : FB_STATUS[k]}</option>`).join('')}
      </select>
      <span class="hint">內容一律以純文字顯示，裡面的網址不會變成連結。</span>
    </div>
    ${data.map((f) => `<div class="admin-item" data-id="${f.id}">
      <div class="row between"><b>${FB_CAT[f.category] || esc(f.category)}</b>
        <span class="mono small muted">${fmtDate(f.created_at)}・${FB_STATUS[f.status] || esc(f.status)}</span></div>
      ${f.flagged ? `<span class="badge warn">⚠️ 自動標記：${esc(f.flagged)}</span>` : ''}
      <p class="fb-message">${esc(f.message)}</p>
      ${f.contact ? `<p class="small"><span class="muted">聯絡方式：</span><code class="url-text">${esc(f.contact)}</code></p>` : ''}
      <div class="btn-row">
        ${f.status !== 'read' ? '<button class="btn small" data-a="read">✅ 標記已讀</button>' : '<button class="btn small" data-a="new">↩️ 標回未讀</button>'}
        ${f.status !== 'spam' ? '<button class="btn small ghost" data-a="spam">🗑️ 標為垃圾</button>' : ''}
        <button class="btn small danger" data-a="delete">刪除</button>
      </div>
    </div>`).join('') || '<p class="empty">這裡沒有意見 🎉</p>'}`);

  body.querySelector('#fbF').onchange = (e) => { fbFilter = e.target.value; renderFeedback(body); };
  body.querySelectorAll('.admin-item').forEach((item) => {
    const id = Number(item.dataset.id);
    item.querySelectorAll('[data-a]').forEach((btn) => {
      btn.onclick = async () => {
        const a = btn.dataset.a;
        if (a === 'delete' && !confirm('確定要永久刪除這則意見嗎？刪除後無法復原。')) return;
        btn.disabled = true;
        try {
          const { error } = a === 'delete'
            ? await client.from('feedback').delete().eq('id', id)
            : await client.from('feedback').update({ status: a }).eq('id', id);
          if (error) throw error;
          toast(a === 'delete' ? '已刪除' : '已更新');
          render();
        } catch (err) {
          toast(errText(err), 3200);
          btn.disabled = false;
        }
      };
    });
  });
}

// ---------- 批次匯入／快照 ----------

const EXAMPLE = `[
  { "city": "新北市", "district": "板橋區", "name": "範例咖啡", "categories": ["咖啡廳", "獨立書店"], "tags": ["有貓", "不限時"], "note": "", "mapUrl": "", "lat": 25.0143, "lng": 121.4672 }
]`;

function parseItems(text) {
  const j = JSON.parse(text);
  const arr = Array.isArray(j) ? j : Array.isArray(j?.shops) ? j.shops : null;
  if (!arr) throw new Error('需要是陣列，或含有 shops 陣列的物件');
  return arr;
}

function renderImport(body) {
  body.innerHTML = panel(`
    <h2 class="h2">JSON 批次匯入</h2>
    <p class="hint">貼上店家陣列（或整份 shops.json）。類型用 categories 陣列（最多 3 個，代碼如 cafe 或中文如 咖啡廳皆可；其他文字會成為自訂類型），舊格式的單一 category 也接受。lat、lng 為選填（兩個都要有效才會存入，否則存為空值）。同縣市同區同名的店家會自動略過。</p>
    <textarea class="import-box" id="importText" placeholder='${esc(EXAMPLE)}'></textarea>
    <div class="btn-row">
      <button class="btn" id="previewBtn">🔍 預覽</button>
      <button class="btn primary" id="importBtn">📦 匯入</button>
    </div>
    <pre class="result" id="importResult" hidden></pre>
  `) + panel(`
    <h2 class="h2">下載 shops.json 快照</h2>
    <p class="hint">GitHub Actions 每天會自動更新 <code>data/shops.json</code>。想立刻更新時，可在這裡下載後手動上傳到 GitHub。</p>
    <button class="btn" id="snapBtn">⬇️ 下載目前上架店家</button>
  `);

  const out = body.querySelector('#importResult');
  const show = (t) => { out.hidden = false; out.textContent = t; };

  body.querySelector('#previewBtn').onclick = () => {
    try {
      const items = parseItems(body.querySelector('#importText').value);
      const dups = items.filter((it) => shops.some((s) => s.city === normCity(it.city) && s.district === String(it.district || '').trim() && nameKey(s.name) === nameKey(it.name)));
      show(`共 ${items.length} 筆，其中 ${dups.length} 筆已存在會被略過，預計新增 ${items.length - dups.length} 筆。${dups.length ? `\n已存在：${dups.slice(0, 30).map((d) => d.name).join('、')}${dups.length > 30 ? '…' : ''}` : ''}`);
    } catch (e) {
      show(`JSON 格式錯誤：${e.message}`);
    }
  };

  body.querySelector('#importBtn').onclick = async (e) => {
    let items;
    try { items = parseItems(body.querySelector('#importText').value); } catch (err) { show(`JSON 格式錯誤：${err.message}`); return; }
    if (!confirm(`確定要匯入 ${items.length} 筆嗎？`)) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      let inserted = 0;
      const skipped = [];
      for (let i = 0; i < items.length; i += 200) {
        const { data, error } = await client.rpc('import_shops', { p_items: items.slice(i, i + 200) });
        if (error) throw error;
        inserted += data.inserted;
        skipped.push(...data.skipped);
      }
      show(`✅ 新增 ${inserted} 筆，略過 ${skipped.length} 筆${skipped.length ? `：\n${skipped.map((s) => `・${s.name || '(無店名)'}：${s.reason}`).join('\n')}` : ''}`);
      await loadShops();
    } catch (err) {
      show(`匯入失敗：${errText(err)}`);
    } finally {
      btn.disabled = false;
    }
  };

  body.querySelector('#snapBtn').onclick = async () => {
    let base = {};
    try { base = await (await fetch('data/shops.json', { cache: 'no-cache' })).json(); } catch { /* ignore */ }
    const approved = shops.filter((s) => s.status === 'approved').map((s) => ({
      id: s.id, city: s.city, district: s.district, name: s.name, category: s.category, tags: s.tags || [], mrt: s.mrt || [],
      note: s.note || '', mapUrl: s.map_url || '', status: s.status, boost_count: s.boost_count || 0,
      categories: s.categories?.length ? s.categories : [s.category],
      lat: s.lat ?? null, lng: s.lng ?? null,
    }));
    const snap = { ...base, updatedAt: new Date().toISOString().slice(0, 10), shops: approved };
    // 單行壓縮輸出，減少檔案體積
    downloadBlob(new Blob([JSON.stringify(snap)], { type: 'application/json' }), 'shops.json');
  };
}

start().catch((e) => {
  main.innerHTML = panel(`<p>載入失敗：${esc(errText(e))}</p>`);
});
