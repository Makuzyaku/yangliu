// 洋流航圖 · 前台主程式
// 負責：載入資料、篩選與搜尋、網址參數同步、店家卡片、四個分頁切換、各種按鈕動作。

import { initMarquees } from './marquee.js';
import { CATEGORIES, CAT, catInfo, TAGS, TAG_EMOJI, DEFAULT_CITY, esc, mapsUrl, nameKey, normCity, toast, downloadBlob, hasCoords, haversineKm, formatDistance, isOnline, shopLinkUrl, webHost } from './util.js';
import { openTagPanel } from './tags.js';
import { store } from './store.js';
import { sbEnabled, getClient, boostShop, errText, errCode } from './sb.js';
import { tileMapSVG, bindTileMap, districtStats, countyStats, layoutFor, COUNTY_LAYOUT, conqueredCount } from './map.js';
import { computeBadges } from './badges.js';
import { parseShared, renderShared, openShareDialog } from './pocket.js';
import { initAccount } from './account.js';
import { openShopDetail, refreshShopDetail } from './shopinfo.js';
import { TW_REGIONS, DISTRICTS, CITY_LIST } from './taiwan-districts.js';
import { openFeedback, bindAdminEgg } from './feedback.js';
import { renderRandom } from './random.js';
import { renderWall } from './ribbons.js';
import { initFontScale } from './fontscale.js';
import { renderSubmit, openReport } from './submit.js';
import { exportCertificate, exportSticker, bindImageDialog } from './canvas.js';

const $ = (s, el = document) => el.querySelector(s);
const VIEWS = ['explore', 'random', 'wall', 'submit', 'shared'];
const PAGE = 40;

let qComposing = false; // 搜尋框是否正在輸入法組字中
const state = {
  shops: [],
  byId: new Map(),
  regions: structuredClone(DISTRICTS),
  view: 'explore',
  f: { mode: 'all', city: DEFAULT_CITY, district: '', cat: '', tag: '', mrt: '', q: '', fav: false, unl: false, sort: '' },
  // 附近店家模式：{ lat, lng, acc, at, radius }。位置只存在這個分頁的記憶體裡，不寫進網址、不存檔、不上傳。
  near: null,
  locating: false,
  limit: PAGE,
  boosting: new Set(),
  shared: parseShared(), // 好友分享的口袋名單 { ids, title }
};

// ---------- 資料 ----------

// 搜尋用的文字：店名、地區、所有類型名稱、標籤、捷運、備註
const searchKey = (shop) => nameKey([shop.name, shop.city, shop.district, ...shop.categories.map((c) => catInfo(c).label),
  ...shop.tags, ...shop.mrt, shop.note].join(' '));

function setShops(rows) {
  const districtOrder = {};
  for (const [city, list] of Object.entries(DISTRICTS)) list.forEach((d, i) => { districtOrder[`${city}|${d}`] = i; });
  const cityOrder = Object.fromEntries(CITY_LIST.map((c, i) => [c, i]));
  state.shops = rows
    .filter((s) => (s.status || 'approved') === 'approved')
    .map((s) => {
      const shop = {
        id: s.id, city: normCity(s.city), district: s.district, name: s.name, category: s.category,
        categories: Array.isArray(s.categories) && s.categories.length ? s.categories : [s.category || 'other'],
        tags: s.tags || [], mrt: s.mrt || [], note: s.note || '', mapUrl: s.mapUrl || s.map_url || '',
        boost_count: s.boost_count || 0,
        lat: s.lat === null || s.lat === undefined || s.lat === '' ? null : Number(s.lat),
        lng: s.lng === null || s.lng === undefined || s.lng === '' ? null : Number(s.lng),
      };
      shop.online = isOnline(shop);
      if (!hasCoords(shop) || shop.online) { shop.lat = null; shop.lng = null; }
      shop._key = searchKey(shop) + (shop.online ? nameKey('線上店家 網購 宅配') : '');
      // 線上店家排在所有實體店家之後
      shop._order = shop.online ? 999000 : (cityOrder[shop.city] ?? 99) * 1000 + (districtOrder[`${shop.city}|${shop.district}`] ?? 999);
      return shop;
    });
  state.byId = new Map(state.shops.map((s) => [s.id, s]));
  // 有新縣市／行政區時，自動補進 regions
  for (const s of state.shops) {
    if (s.online) continue; // 線上店家不是地理區域，不加進縣市／行政區清單
    const list = (state.regions[s.city] ||= []);
    if (!list.includes(s.district)) list.push(s.district);
  }
}

async function fetchAllFromSupabase() {
  const c = await getClient();
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await c.from('shops_public').select('*').order('id').range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

async function loadData() {
  try {
    const res = await fetch('data/shops.json', { cache: 'no-cache' });
    const base = await res.json();
    setShops(base.shops || []);
  } catch {
    toast('離線資料載入失敗');
  }
  renderAll();
  if (!sbEnabled) return;
  try {
    const rows = await fetchAllFromSupabase();
    if (rows.length) { setShops(rows); renderAll(); }
  } catch { /* 資料庫暫時連不上，就用靜態快照 */ }
}

// ---------- 篩選 ----------

// 縣市／行政區以外的篩選條件（附近模式也會疊加這些）
function matchesNonArea(s, f, q) {
  return (!f.cat || s.categories.includes(f.cat))
    && (!f.tag || s.tags.includes(f.tag))
    && (!f.mrt || s.mrt.includes(f.mrt))
    && (!f.fav || store.isFav(s.id))
    && (!f.unl || !store.isVisited(s.id))
    && (!q || s._key.includes(q));
}

function filtered() {
  const f = state.f;
  const q = nameKey(f.q);
  const near = state.near;
  const sortList = (list) => (f.sort === 'boost'
    ? list.sort((a, b) => b.boost_count - a.boost_count || a._order - b._order)
    : list.sort((a, b) => a._order - b._order || a.id.localeCompare(b.id)));
  // 線上店家：不看縣市、行政區、捷運線與距離
  const online = f.mode === 'physical' ? [] : sortList(state.shops.filter((s) => s.online && matchesNonArea(s, f, q)));
  if (f.mode === 'online') return online;
  if (near) {
    // 附近模式：只算有座標的實體店，距離在瀏覽器裡計算；「全部」時線上店家接在最後、不顯示距離
    const list = [];
    for (const s of state.shops) {
      if (s.online || !hasCoords(s) || !matchesNonArea(s, f, q)) continue;
      s._dist = haversineKm(near.lat, near.lng, s.lat, s.lng);
      if (!near.radius || s._dist <= near.radius) list.push(s);
    }
    return [...list.sort((a, b) => a._dist - b._dist), ...online];
  }
  const list = sortList(state.shops.filter((s) => !s.online && (!f.city || s.city === f.city)
    && (!f.district || s.district === f.district)
    && matchesNonArea(s, f, q)));
  return [...list, ...online];
}

// 附近模式下，符合其他條件但還沒有座標的店家數
function missingCoordsCount() {
  const f = state.f;
  const q = nameKey(f.q);
  return state.shops.filter((s) => !s.online && !hasCoords(s) && matchesNonArea(s, f, q)).length;
}

function filterSummary() {
  const f = state.f;
  if (f.mode === 'online') {
    const parts = ['🌐 線上店家', f.cat && catInfo(f.cat).label, f.tag && `${TAG_EMOJI[f.tag] || ''}${f.tag}`, f.q && `「${f.q}」`, f.fav && '我的航圖', f.unl && '未登陸'];
    return parts.filter(Boolean).join('・');
  }
  if (state.near) {
    const parts = [`📍 附近${state.near.radius ? ` ${state.near.radius} 公里內` : '・不限距離'}`, f.cat && catInfo(f.cat).label,
      f.tag && `${TAG_EMOJI[f.tag] || ''}${f.tag}`, f.mrt, f.q && `「${f.q}」`, f.fav && '我的航圖', f.unl && '未登陸'];
    return parts.filter(Boolean).join('・');
  }
  const parts = [f.mode === 'physical' ? '📍 實體店' : '', f.city || '全台', f.district, f.cat && catInfo(f.cat).label, f.tag && `${TAG_EMOJI[f.tag] || ''}${f.tag}`, f.mrt, f.q && `「${f.q}」`, f.fav && '我的航圖', f.unl && '未登陸'];
  return parts.filter(Boolean).join('・');
}

// ---------- 網址參數 ----------

function readURL() {
  const p = new URLSearchParams(location.search);
  const f = state.f;
  if (p.has('city')) f.city = p.get('city') === 'all' ? '' : normCity(p.get('city'));
  f.district = p.get('d') || '';
  f.cat = (p.get('cat') || '').slice(0, 20);
  f.tag = p.get('tag') || '';
  f.mrt = p.get('mrt') || '';
  f.q = p.get('q') || '';
  f.fav = p.get('fav') === '1';
  f.unl = p.get('unl') === '1';
  // 店家種類（全部／實體店／線上店家）不記憶：每次載入一律從「全部」開始
  f.mode = 'all';
  f.sort = p.get('sort') === 'boost' ? 'boost' : '';
  if (VIEWS.includes(p.get('view')) && p.get('view') !== 'shared') state.view = p.get('view');
  if (state.shared) state.view = 'shared';
}

function urlFor(view = state.view) {
  const f = state.f;
  const p = new URLSearchParams();
  if (view === 'shared' && state.shared) {
    p.set('list', state.shared.ids.join(','));
    if (state.shared.title) p.set('title', state.shared.title);
    return `${location.pathname}?${p.toString()}`;
  }
  if (f.city !== DEFAULT_CITY) p.set('city', f.city || 'all');
  if (f.district) p.set('d', f.district);
  if (f.cat) p.set('cat', f.cat);
  if (f.tag) p.set('tag', f.tag);
  if (f.mrt) p.set('mrt', f.mrt);
  if (f.q) p.set('q', f.q);
  if (f.fav) p.set('fav', '1');
  if (f.unl) p.set('unl', '1');
  if (f.sort) p.set('sort', f.sort);
  if (view !== 'explore') p.set('view', view);
  const qs = p.toString();
  return `${location.pathname}${qs ? `?${qs}` : ''}`;
}

const writeURL = () => history.replaceState(null, '', urlFor());

// ---------- 店家卡片 ----------

function renderCard(s) {
  const fav = store.isFav(s.id);
  const visit = store.getVisit(s.id);
  const boosted = store.boostedToday(s.id);
  return `<article class="card${visit ? ' is-landed' : ''}" data-id="${esc(s.id)}">
    <div class="card-top">
      ${state.near && state.view === 'explore' && Number.isFinite(s._dist) ? `<span class="pill near-dist" title="直線距離">📍 ${formatDistance(s._dist)}</span>` : ''}
      ${s.online ? '<span class="pill online-pill" title="線上店家">🌐 線上</span>' : `<span class="pill dist">${esc(s.district)}</span>`}
      ${s.categories.map((c) => { const ci = catInfo(c); return `<span class="pill cat${ci.custom ? ' custom' : ''}">${ci.emoji} ${esc(ci.label)}</span>`; }).join('')}
      ${visit ? '<span class="stamp">已登陸 ⚓️</span>' : ''}
    </div>
    <h3 class="card-name"><button type="button" class="name-btn" data-act="detail" data-id="${esc(s.id)}">${esc(s.name)}<span class="name-more" aria-hidden="true">›</span></button></h3>
    ${s.tags.length || s.mrt.length ? `<div class="tags">${s.tags.map((t) => `<span class="tag">${TAG_EMOJI[t] || '#'} ${esc(t)}</span>`).join('')}${s.mrt.map((m) => `<span class="tag mrt">🚇 ${esc(m)}</span>`).join('')}</div>` : ''}
    ${s.note ? `<p class="note">${esc(s.note)}</p>` : ''}
    ${visit?.memo ? `<p class="memo">📝 ${esc(visit.memo)}</p>` : ''}
    <div class="actions">
      ${s.online
        ? (shopLinkUrl(s) ? `<a class="btn primary" href="${esc(shopLinkUrl(s))}" target="_blank" rel="noopener noreferrer nofollow" title="${esc(webHost(s.mapUrl))}">🌐 前往官網／賣場</a>` : '')
        : `<a class="btn primary" href="${esc(mapsUrl(s))}" target="_blank" rel="noopener">📍 導航</a>`}
      <button class="btn${fav ? ' on' : ''}" data-act="fav" data-id="${esc(s.id)}" aria-pressed="${fav}">${fav ? '已收入航圖 🧭' : '收入航圖 🧭'}</button>
      <button class="btn${visit ? ' on' : ''}" data-act="visit" data-id="${esc(s.id)}" aria-pressed="${!!visit}">${visit ? '已登陸 ⚓️' : '標記登陸 ⚓️'}</button>
    </div>
    <div class="actions sub">
      <button class="btn ghost small${boosted ? ' on' : ''}" data-act="boost" data-id="${esc(s.id)}" aria-label="推一把，目前 ${s.boost_count} 次">推一把 🌊 <b class="mono">${s.boost_count}</b></button>
      <button class="btn ghost small" data-act="sticker" data-id="${esc(s.id)}">🏷️ 打卡貼紙</button>
      <button class="btn ghost small" data-act="tags" data-id="${esc(s.id)}">＋補充標籤</button>
      <button class="link small" data-act="report" data-id="${esc(s.id)}">回報有誤</button>
    </div>
  </article>`;
}

// ---------- 頁首進度 ----------

function renderProgress() {
  const f = state.f;
  const pool = state.shops.filter((s) => !f.city || s.city === f.city);
  const landed = pool.filter((s) => store.isVisited(s.id)).length;
  const pct = pool.length ? Math.round((landed / pool.length) * 100) : 0;
  $('#progress').innerHTML = `<div class="progress-label mono">洋流不息：已登陸 <b>${landed}</b> / ${pool.length} 間好店</div>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${pool.length}" aria-valuenow="${landed}"><i style="width:${pct}%"></i></div>`;
}

// ---------- 探索 ----------

function buildExploreControls() {
  const counts = state.shops.reduce((m, s) => m.set(s.city, (m.get(s.city) || 0) + 1), new Map());
  const extra = Object.keys(state.regions).filter((c) => !CITY_LIST.includes(c));
  $('#citySel').innerHTML = `<option value="">全台 22 縣市</option>${TW_REGIONS.map((g) => `<optgroup label="${g.region}">${
    g.cities.map(({ city }) => `<option value="${esc(city)}">${esc(city)}（${counts.get(city) || 0}）</option>`).join('')}</optgroup>`).join('')}${
    extra.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}`;
  $('#citySel').value = state.f.city;

  const mrts = [...new Set(state.shops.flatMap((s) => s.mrt))].sort();
  $('#mrtSel').hidden = mrts.length === 0;
  $('#mrtSel').innerHTML = `<option value="">🚇 全部捷運線</option>${mrts.map((m) => `<option ${m === state.f.mrt ? 'selected' : ''}>${esc(m)}</option>`).join('')}`;

  // 類型：所有預設類型＋資料中出現過的自訂類型（依店家數排序）
  const customCats = [...state.shops.flatMap((s) => s.categories.filter((c) => !CAT[c] && c !== 'other'))
    .reduce((m, c) => m.set(c, (m.get(c) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const catList = [...CATEGORIES.map((c) => c.id), ...customCats];
  if (state.f.cat && !catList.includes(state.f.cat)) catList.push(state.f.cat);
  $('#catChips').innerHTML = `<button class="chip${!state.f.cat ? ' on' : ''}" data-cat="">全部類型</button>${catList.map((id) => {
    const ci = catInfo(id);
    return `<button class="chip${state.f.cat === id ? ' on' : ''}" data-cat="${esc(id)}">${ci.emoji} ${esc(ci.label)}</button>`;
  }).join('')}`;

  const usedTags = new Set(state.shops.flatMap((s) => s.tags));
  const tags = TAGS.filter((t) => usedTags.has(t.id));
  $('#tagChips').innerHTML = tags.map((t) => `<button class="chip small${state.f.tag === t.id ? ' on' : ''}" data-tag="${esc(t.id)}">${t.emoji} ${esc(t.id)}</button>`).join('');
  $('#tagChips').hidden = tags.length === 0;

  const near = !!state.near;
  const onlineMode = state.f.mode === 'online';
  document.querySelectorAll('.seg-btn[data-mode]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === state.f.mode)));
  $('#citySel').hidden = near || onlineMode;
  $('#sortSel').hidden = near;
  $('#mapBox').hidden = near || onlineMode;
  $('#nearBtn').hidden = near || onlineMode;
  if (onlineMode) $('#mrtSel').hidden = true;
  $('#nearBtn').disabled = state.locating;
  $('#nearBtn').textContent = state.locating ? '📍 定位中…' : '📍 附近店家';
  renderNearBar();
  $('#unlToggle').classList.toggle('on', state.f.unl);
  $('#unlToggle').setAttribute('aria-pressed', state.f.unl);
  $('#favToggle').classList.toggle('on', state.f.fav);
  $('#pocketShareBtn').hidden = !state.f.fav;
  $('#favToggle').setAttribute('aria-pressed', state.f.fav);
  $('#sortSel').value = state.f.sort;
  // 使用者正在輸入（尤其是注音、倉頡組字中）時不覆寫搜尋框，避免打斷輸入法
  const q = $('#q');
  if (!qComposing && document.activeElement !== q && q.value !== state.f.q) q.value = state.f.q;
}

const LEGEND = `<div class="map-legend mono small"><span class="lg lv0"></span>0 間 <span class="lg lv1"></span>1–2 間 <span class="lg lv2"></span>3 間以上<span class="lg-note">（已登陸）</span></div>`;

// 雙層方塊地圖：沒選縣市 → 全台 22 縣市；選了縣市 → 該縣市的行政區
function renderDistrictPicker() {
  const city = state.f.city;
  const box = $('#mapBox');
  const prev = box.querySelector('.tile-scroll');
  const keep = prev && box.dataset.city === city ? prev.scrollLeft : 0;
  box.dataset.city = city;
  requestAnimationFrame(() => { const sc = box.querySelector('.tile-scroll'); if (sc) sc.scrollLeft = keep; });
  if (!city) {
    const cs = countyStats(state.shops, store);
    box.innerHTML = `<div class="map-head"><span class="mono small">點縣市展開行政區・虛線＝待開荒・🚩＝已點亮</span>
      <b class="conquer mono">全台探索進度 ${conqueredCount(cs)} / ${COUNTY_LAYOUT.tiles.length} 縣市</b></div>
      ${tileMapSVG(COUNTY_LAYOUT, cs, { mode: 'county', label: '全台縣市地圖' })}
      ${LEGEND}`;
    return;
  }
  const layout = layoutFor(city);
  box.innerHTML = `<div class="map-head">
      <button class="chip small" type="button" data-map-back>← 返回全台</button>
      <b class="map-title">${esc(city)}</b>
      <button class="chip small${!state.f.district ? ' on' : ''}" type="button" data-district-all>全部區</button>
    </div>
    ${layout ? tileMapSVG(layout, districtStats(state.shops, store, city), { selected: state.f.district, label: `${city}行政區地圖` })
      : '<p class="hint">這個縣市還沒有行政區資料。</p>'}
    ${LEGEND}`;
}

function renderList() {
  const list = filtered();
  $('#resultInfo').textContent = `${filterSummary()}：共 ${list.length} 間`;
  let empty = '<p class="empty">這片海域還沒有符合的店家。<br>換個篩選條件，或到「投稿」回報新航點！</p>';
  if (state.near && !list.length) {
    // 範圍內沒有店：告訴使用者最近的一間有多遠
    const f = state.f;
    const q = nameKey(f.q);
    let nearest = Infinity;
    for (const s of state.shops) {
      if (hasCoords(s) && matchesNonArea(s, f, q)) nearest = Math.min(nearest, haversineKm(state.near.lat, state.near.lng, s.lat, s.lng));
    }
    empty = Number.isFinite(nearest)
      ? `<div class="empty">${state.near.radius} 公里內沒有符合的店家，最近的一間在 ${formatDistance(nearest)} 外。<br><button class="btn small" type="button" data-radius="0">改成不限距離</button></div>`
      : '<p class="empty">目前還沒有符合條件、且已建立座標的店家。<br>可以關閉附近模式，切回縣市瀏覽查看全部。</p>';
  }
  $('#list').innerHTML = list.length ? list.slice(0, state.limit).map(renderCard).join('') : empty;
  $('#moreBtn').hidden = list.length <= state.limit;
  const note = $('#noCoordNote');
  const missing = state.near ? missingCoordsCount() : 0;
  note.hidden = !missing;
  note.textContent = missing ? `另有 ${missing} 間店家尚未建立座標，切回縣市瀏覽可查看全部。` : '';
}

// ---------- 附近店家 ----------

const RADII = [1, 3, 5, 10, 0];

function renderNearBar() {
  const bar = $('#nearBar');
  const n = state.near;
  bar.hidden = !n;
  if (!n) { bar.innerHTML = ''; return; }
  const acc = n.acc ? `・定位誤差約 ${n.acc < 1000 ? `${Math.round(n.acc)} 公尺` : `${(n.acc / 1000).toFixed(1)} 公里`}` : '';
  bar.innerHTML = `<div class="near-head">
      <b>📍 附近店家・由近到遠</b>
      <span class="mono small muted">${new Date(n.at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })} 定位${acc}</span>
    </div>
    <div class="chips" role="group" aria-label="距離範圍">
      ${RADII.map((r) => `<button type="button" class="chip small${n.radius === r ? ' on' : ''}" data-radius="${r}" aria-pressed="${n.radius === r}">${r ? `${r} 公里內` : '不限距離'}</button>`).join('')}
    </div>
    <div class="btn-row tight">
      <button type="button" class="btn small" id="nearRelocate" ${state.locating ? 'disabled' : ''}>${state.locating ? '定位中…' : '🔄 重新定位'}</button>
      <button type="button" class="btn small ghost" id="nearOff">關閉附近模式（切回縣市瀏覽）</button>
    </div>
    <p class="tiny-note">🔒 定位僅在裝置本機計算距離，不會上傳或記錄你的位置。</p>`;
}

const GEO_ERROR = {
  1: '你沒有允許定位，已維持縣市瀏覽。若想使用附近店家，可在瀏覽器的網站設定中允許存取位置。',
  2: '目前無法取得你的位置（可能是訊號不佳或定位服務關閉），已維持縣市瀏覽。',
  3: '定位逾時，已維持縣市瀏覽。可以稍後再試一次。',
};

function locate() {
  if (state.locating) return;
  if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') { toast('這個瀏覽器不支援定位，已維持縣市瀏覽', 3600); return; }
  if (!window.isSecureContext) { toast('定位功能需要在 https 網址下使用', 3600); return; }
  state.locating = true;
  buildExploreControls();
  // 只有在使用者按下按鈕時才會呼叫，網頁開啟時絕不主動詢問定位權限
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.locating = false;
      const first = !state.near;
      state.near = {
        lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy,
        at: Date.now(), radius: state.near?.radius ?? 3,
      };
      state.limit = PAGE;
      renderExplore();
      if (first) toast('📍 已依距離排序（位置只在你的裝置上計算）', 3000);
    },
    (err) => {
      state.locating = false;
      buildExploreControls();
      toast(GEO_ERROR[err?.code] || GEO_ERROR[2], 4600);
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
  );
}

function exitNear() {
  state.near = null;
  state.locating = false;
  state.limit = PAGE;
  for (const s of state.shops) delete s._dist;
  renderExplore();
}

function renderExplore() {
  buildExploreControls();
  renderDistrictPicker();
  renderList();
}

function setFilter(patch, { resetLimit = true } = {}) {
  Object.assign(state.f, patch);
  if (resetLimit) state.limit = PAGE;
  writeURL();
  renderProgress();
  renderExplore();
}

function bindExplore() {
  let t;
  const q = $('#q');
  const runSearch = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (qComposing) return;
      state.f.q = q.value.trim();
      state.limit = PAGE;
      writeURL();
      renderList();
    }, 150);
  };
  // 注音、倉頡等輸入法組字期間不搜尋，組字完成後才搜尋
  q.addEventListener('compositionstart', () => { qComposing = true; clearTimeout(t); });
  q.addEventListener('compositionend', () => { qComposing = false; runSearch(); });
  q.addEventListener('input', (e) => { if (qComposing || e.isComposing) return; runSearch(); });
  $('#citySel').onchange = (e) => setFilter({ city: e.target.value, district: '' });
  $('#mrtSel').onchange = (e) => setFilter({ mrt: e.target.value });
  $('#sortSel').onchange = (e) => setFilter({ sort: e.target.value });
  $('#catChips').onclick = (e) => {
    const b = e.target.closest('[data-cat]');
    if (b) setFilter({ cat: b.dataset.cat === state.f.cat ? '' : b.dataset.cat });
  };
  $('#tagChips').onclick = (e) => {
    const b = e.target.closest('[data-tag]');
    if (b) setFilter({ tag: b.dataset.tag === state.f.tag ? '' : b.dataset.tag });
  };
  bindTileMap($('#mapBox'), (key) => {
    if (!state.f.city) setFilter({ city: key, district: '' });
    else setFilter({ district: state.f.district === key ? '' : key });
  });
  $('#mapBox').addEventListener('click', (e) => {
    if (e.target.closest('[data-district-all]')) setFilter({ district: '' });
    else if (e.target.closest('[data-map-back]')) setFilter({ city: '', district: '' });
  });
  $('#favToggle').onclick = () => setFilter({ fav: !state.f.fav });
  // 全部｜實體店｜線上店家；切到線上店家時離開附近模式（線上店家沒有距離）
  // 只綁探索頁的切換鈕（data-mode），不要碰到投稿表單的實體店／線上店家切換（data-kind）
  document.querySelectorAll('.seg-btn[data-mode]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.mode === state.f.mode) return;
      if (b.dataset.mode === 'online' && state.near) { state.near = null; for (const x of state.shops) delete x._dist; }
      setFilter({ mode: b.dataset.mode });
    };
  });
  $('.panel.filters .seg').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const btns = [...document.querySelectorAll('.seg-btn[data-mode]')];
    const i = btns.findIndex((x) => x.dataset.mode === state.f.mode);
    const next = btns[(i + (e.key === 'ArrowRight' ? 1 : btns.length - 1)) % btns.length];
    next.click(); next.focus(); e.preventDefault();
  });
  $('#unlToggle').onclick = () => setFilter({ unl: !state.f.unl });
  $('#nearBtn').onclick = locate;
  // 距離範圍、重新定位、關閉附近模式（距離按鈕也可能出現在清單的空白提示裡）
  $('#view-explore').addEventListener('click', (e) => {
    const r = e.target.closest('[data-radius]');
    if (r && state.near) { state.near.radius = Number(r.dataset.radius); state.limit = PAGE; renderExplore(); return; }
    if (e.target.closest('#nearRelocate')) locate();
    else if (e.target.closest('#nearOff')) exitNear();
  });
  $('#resetBtn').onclick = () => {
    $('#q').value = '';
    state.near = null;
    setFilter({ mode: 'all', city: DEFAULT_CITY, district: '', cat: '', tag: '', mrt: '', q: '', fav: false, unl: false, sort: '' });
  };
  $('#shareBtn').onclick = async () => {
    const url = `${location.origin}${urlFor('explore')}`;
    const title = `洋流航圖：${filterSummary()}`;
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); toast('已複製這份清單的連結 🔗'); } catch { prompt('複製這個連結：', url); }
  };
  $('#moreBtn').onclick = () => { state.limit += PAGE; renderList(); };
  $('#pocketShareBtn').onclick = () => ctx.sharePocket();
}

// ---------- 分頁 ----------

const ctx = {
  shops: () => state.shops,
  filtered,
  filters: () => state.f,
  filterSummary,
  regions: () => state.regions,
  city: () => state.f.city || DEFAULT_CITY,
  store,
  renderCard,
  toast,
  byId: (id) => state.byId.get(id),
  showView: (v) => showView(v),
  shared: () => state.shared,
  exitShared() {
    state.shared = null;
    showView('explore');
  },
  badges: () => computeBadges(state.shops, store),
  sharePocket() {
    // 依收藏時間排序（先收藏的在前）
    const favs = store.favIds().filter((id) => state.byId.has(id));
    openShareDialog(favs, state.byId);
  },
  updateShopTags(id, tags) {
    const shop = state.byId.get(id);
    if (!shop) return;
    shop.tags = tags;
    shop._key = searchKey(shop);
    renderProgress();
    if (state.view !== 'submit') renderView();
  },
  goExplore(patch) {
    Object.assign(state.f, { district: '', cat: '', tag: '', mrt: '', q: '', fav: false, unl: false }, patch);
    state.near = null;
    state.limit = PAGE;
    showView('explore');
  },
  exportCertificate: () => exportCertificate({
    shops: state.shops.filter((s) => s.city === ctx.city()),
    store, city: ctx.city(), theme: document.documentElement.dataset.theme,
    badges: computeBadges(state.shops, store),
  }),
  exportRecords() {
    const blob = new Blob([JSON.stringify(store.exportData(), null, 1)], { type: 'application/json' });
    downloadBlob(blob, `yangliu-records-${new Date().toISOString().slice(0, 10)}.json`);
  },
  async importRecords(file) {
    if (!file) return;
    try {
      const r = store.importData(JSON.parse(await file.text()));
      toast(`匯入完成：新增 ${r.fav} 間航圖、${r.vis} 筆登陸紀錄`);
    } catch {
      toast('檔案格式不符，請選擇從本站匯出的紀錄 JSON');
    }
  },
};

function renderView() {
  const v = state.view;
  if (v === 'explore') renderExplore();
  else if (v === 'random') renderRandom($('#view-random'), ctx);
  else if (v === 'wall') renderWall($('#view-wall'), ctx);
  else if (v === 'submit') renderSubmit($('#view-submit'), ctx);
  else if (v === 'shared') renderShared($('#view-shared'), ctx);
}

function showView(v) {
  state.view = VIEWS.includes(v) ? v : 'explore';
  if (state.view === 'shared' && !state.shared) state.view = 'explore';
  if (state.view !== 'shared') state.shared = null;
  for (const name of VIEWS) $(`#view-${name}`).hidden = name !== state.view;
  document.querySelectorAll('[data-nav]').forEach((b) => {
    const on = b.dataset.nav === state.view;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  writeURL();
  renderView();
  window.scrollTo({ top: 0 });
}

function renderAll() {
  renderProgress();
  renderView();
}

// ---------- 卡片按鈕（全站共用） ----------

function openMemo(shop) {
  const dlg = $('#memoDlg');
  const visit = store.getVisit(shop.id);
  $('#memoTitle').textContent = visit ? `${shop.name}・登陸備忘` : `登陸 ${shop.name}`;
  $('#memoText').value = visit?.memo || '';
  $('#unvisitBtn').hidden = !visit;
  $('#memoSave').textContent = visit ? '儲存備忘' : '⚓️ 登陸！';
  dlg.returnValue = '';
  dlg.onclose = () => {
    const rv = dlg.returnValue;
    if (rv === 'save') {
      const first = !store.isVisited(shop.id);
      store.setVisit(shop.id, $('#memoText').value.trim());
      if (first) toast(`⚓️ 已登陸 ${shop.name}！`);
    } else if (rv === 'unvisit') {
      store.removeVisit(shop.id);
      toast('已取消登陸');
    }
  };
  dlg.showModal();
}

async function onBoost(shop, btn) {
  if (!sbEnabled) { toast(errText(new Error('NOT_CONFIGURED'))); return; }
  if (store.boostedToday(shop.id)) { toast(errText(new Error('ALREADY_BOOSTED'))); return; }
  if (state.boosting.has(shop.id)) return;
  state.boosting.add(shop.id);
  btn.disabled = true;
  try {
    const n = await boostShop(shop.id);
    shop.boost_count = n;
    store.markBoosted(shop.id);
    toast('🌊 推一把成功！這間店的浪又更大了');
  } catch (e) {
    if (errCode(e) === 'ALREADY_BOOSTED') store.markBoosted(shop.id);
    toast(errText(e));
  } finally {
    state.boosting.delete(shop.id);
    btn.disabled = false;
  }
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const shop = state.byId.get(b.dataset.id);
  if (!shop) return;
  const act = b.dataset.act;
  if (act === 'fav') toast(store.toggleFav(shop.id) ? '已收入航圖 🧭' : '已從航圖移除');
  else if (act === 'visit') openMemo(shop);
  else if (act === 'boost') onBoost(shop, b);
  else if (act === 'sticker') exportSticker(shop, computeBadges(state.shops, store)).catch(() => toast('產生貼紙失敗'));
  else if (act === 'report') openReport(shop);
  else if (act === 'detail') openShopDetail(shop, ctx);
  else if (act === 'tags') {
    openTagPanel(shop, (tags) => {
      shop.tags = tags;
      shop._key = searchKey(shop);
      renderAll();
    });
  }
});

// ---------- 主題 ----------

function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  $('meta[name="theme-color"]').content = t === 'dark' ? '#0D131A' : '#E84A1B';
  try { localStorage.setItem('yangliu:theme', t); } catch { /* ignore */ }
}

// ---------- 啟動 ----------

function fillMarquees() {
  initMarquees();
}

async function init() {
  readURL();
  fillMarquees();
  bindExplore();
  bindImageDialog();
  document.querySelectorAll('[data-nav]').forEach((b) => { b.onclick = () => showView(b.dataset.nav); });
  $('#feedbackBtn').onclick = () => openFeedback();
  bindAdminEgg($('#coordsEgg'));
  // 開啟時依目前主題設定瀏覽器頂欄顏色（夜間為深夜黑潮色）
  $('meta[name="theme-color"]').content = document.documentElement.dataset.theme === 'dark' ? '#0D131A' : '#E84A1B';
  $('#themeBtn').onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  initFontScale($('#fsBtn'));
  store.onChange(() => {
    renderProgress();
    if (state.view !== 'submit') renderView();
    refreshShopDetail((id) => state.byId.get(id), ctx);
  });

  // 從 Google 登入回來時，先讓 Supabase 處理網址上的登入代碼
  if (sbEnabled && new URLSearchParams(location.search).has('code')) {
    try { const c = await getClient(); await c.auth.getSession(); } catch { /* ignore */ }
  }

  for (const name of VIEWS) $(`#view-${name}`).hidden = name !== state.view;
  document.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === state.view));
  writeURL();
  await loadData();

  // 頁首登入／帳號入口與雲端同步（登入狀態改變時，投稿頁也要跟著更新）
  initAccount(ctx, () => {
    renderProgress();
    if (state.view === 'submit') renderSubmit($('#view-submit'), ctx);
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
