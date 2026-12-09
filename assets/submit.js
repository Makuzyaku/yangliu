// 「回報新航點」投稿頁 ＋「回報歇業／資訊有誤」視窗
// 前端檢查只是讓使用者少走冤枉路，真正的把關在 Edge Function 與資料庫。

import {
  CATEGORIES, TAGS, MAX_CATS, MAX_TAGS, DEFAULT_CITY, esc, nameKey, charLen, isGoogleMapsUrl, sourceLevel,
  toast, validCustom, blurOnBlankTap, mapKey, catInfo, TAG_EMOJI,
  coordsFromMapUrl, bindLatLngInputs, readLatLng, ONLINE_CITY, ONLINE_DISTRICT, webUrl, webKey, webHost,
  REPORT_ISSUES, REPORT_NOTE_MAX, buildReportDetail,
} from './util.js';
import { openTagPanel } from './tags.js';
import { TW_REGIONS, districtsOf, isValidDistrict } from './taiwan-districts.js';
import { sbEnabled, getClient, getUser, getTurnstileToken, ensureSession, invokeFn, errText, errCode } from './sb.js';

const STATUS_TEXT = { pending: '⏳ 審核中', approved: '✅ 已上架', rejected: '↩️ 未通過' };
const FIELD_TEXT = {
  coords: '座標',
  name: '店名', city: '縣市', district: '行政區', categories: '類型', tags: '特色標籤',
  mapUrl: '地圖／網址連結', reason: '推薦原因', sourceUrl: '佐證連結',
};
const MAP_URL_RULE = '只接受 Google Maps 官方連結：maps.app.goo.gl、goo.gl/maps、www.google.com/maps 或 maps.google.com';
const WEB_URL_RULE = '請貼上 https:// 開頭的官網、IG、Threads、賣貨便或電商網址';

let renderedFor = null; // 避免重繪時清掉填到一半的表單

// ---------- 可複選＋自訂的標籤選擇器 ----------
// 只有「方塊本身」可以點；周圍空白處不會觸發任何選取。
function chipPickerHTML({ id, name, presets, customText, customMin, customMax }) {
  return `<div class="chip-picker" id="${id}">
    <div class="chip-list">
      ${presets.map((p) => `<label class="chip-check"><input type="checkbox" name="${name}" value="${esc(p.value)}"> ${p.emoji} ${esc(p.label)}</label>`).join('')}
      <button type="button" class="chip add-custom" data-open-custom>＋ ${esc(customText)}</button>
    </div>
    <div class="custom-row" hidden>
      <input type="text" class="custom-input" maxlength="${customMax}" placeholder="${customMin}～${customMax} 字" aria-label="${esc(customText)}">
      <button type="button" class="btn small" data-add-custom>加入</button>
      <button type="button" class="btn small ghost" data-cancel-custom>取消</button>
    </div>
    <small class="hint picker-hint" aria-live="polite"></small>
  </div>`;
}

function bindChipPicker(root, { name, max, customMin, customMax, onLimit, countWith }) {
  const list = root.querySelector('.chip-list');
  const row = root.querySelector('.custom-row');
  const input = row.querySelector('.custom-input');
  const hint = root.querySelector('.picker-hint');
  const checked = () => [...root.querySelectorAll(`input[name="${name}"]:checked`)];
  const total = () => checked().length + (countWith ? countWith() : 0);
  const update = () => { hint.textContent = `已選 ${checked().length}${countWith ? `（標籤合計 ${total()}）` : ''} / 最多 ${max} 個`; };

  root.addEventListener('change', (e) => {
    if (e.target.name !== name) return;
    if (e.target.checked && total() > max) {
      e.target.checked = false;
      onLimit(`最多只能選 ${max} 個`);
    }
    update();
  });
  root.querySelector('[data-open-custom]').onclick = () => { row.hidden = false; input.focus(); };
  root.querySelector('[data-cancel-custom]').onclick = () => { row.hidden = true; input.value = ''; };
  const add = () => {
    const v = input.value.trim().replace(/\s+/g, ' ');
    if (!validCustom(v, customMin, customMax)) { onLimit(`請輸入 ${customMin}～${customMax} 個字（不能放網址或特殊符號）`); return; }
    const exists = [...root.querySelectorAll(`input[name="${name}"]`)].find((i) => i.value === v);
    if (exists) { exists.checked = true; root.dispatchEvent(new Event('change')); }
    else {
      if (total() >= max) { onLimit(`最多只能選 ${max} 個`); return; }
      const label = document.createElement('label');
      label.className = 'chip-check custom';
      label.innerHTML = `<input type="checkbox" name="${name}" value="${esc(v)}" checked> 🏷️ ${esc(v)}`;
      list.insertBefore(label, list.querySelector('[data-open-custom]'));
    }
    input.value = '';
    row.hidden = true;
    update();
  };
  root.querySelector('[data-add-custom]').onclick = add;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  update();
  return { values: () => checked().map((i) => i.value), reset: () => { root.querySelectorAll('.chip-check.custom').forEach((x) => x.remove()); update(); }, update };
}

export async function renderSubmit(el, ctx, force = false) {
  if (!sbEnabled) {
    el.innerHTML = `<section class="panel"><h2 class="h2">回報新航點</h2>
      <p class="notice">網站目前是唯讀模式（還沒連上資料庫），暫時無法投稿。站長完成設定後就會開放。</p></section>`;
    return;
  }
  let user = null;
  try { user = await getUser(); } catch { /* ignore */ }
  const isGoogle = !!user && !user.is_anonymous;
  const key = isGoogle ? user.id : 'guest';
  if (!force && renderedFor === key && el.childElementCount) return;
  renderedFor = key;

  const rules = `<ul class="rules">
      <li>🛟 所有投稿都會先進入審核，確認後才會上架。</li>
      <li>🔐 需要 Google 登入；每個帳號每天最多投稿 3 間。</li>
      <li class="rule-link">🧭 請附上 Google Maps 連結，以及至少 15 字的推薦原因。</li>
    </ul>`;

  if (!isGoogle) {
    el.innerHTML = `<section class="panel"><h2 class="h2">回報新航點</h2>
      <p>知道一間很讚的友善店家？告訴我們！</p>${rules}
      <button class="btn primary huge" id="loginBtn">用 Google 登入後投稿</button>
      <p class="hint">也可以從頁首右上角的「登入」隨時登入。登入後，本機的收藏與登陸紀錄也會一併備份到雲端。我們不會公開你的姓名或 Email。</p></section>`;
    el.querySelector('#loginBtn').onclick = async () => {
      try {
        const c = await getClient();
        const redirectTo = `${location.origin}${location.pathname}?view=submit`; // 登入後回到投稿頁
        const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
        if (error) throw error;
      } catch (e) {
        toast(errText(e));
      }
    };
    return;
  }

  el.innerHTML = `
  <section class="panel">
    <div class="row between"><h2 class="h2">回報新航點</h2>
      <span class="mono muted small">${esc(user.email || '')} <button class="link" id="logoutBtn">登出</button></span></div>
    ${rules}
    <form id="subForm" class="form" novalidate>
      <div class="form-errors" id="formErrors" role="alert" hidden></div>

      <div class="seg sub-kind" role="radiogroup" aria-label="店家種類">
        <button type="button" class="seg-btn" role="radio" data-kind="physical" aria-checked="true">📍 實體店</button>
        <button type="button" class="seg-btn" role="radio" data-kind="online" aria-checked="false">🌐 線上店家</button>
      </div>
      <p class="hint" id="kindHint">有實體店面、可以導航過去的店家。</p>

      <div class="field">
        <label class="field-label" for="fShopName">店名 <b class="req">*</b></label>
        <input id="fShopName" name="shopName" required maxlength="60" autocomplete="off" placeholder="例：洋流咖啡">
        <div class="dup-box" id="dupBox" hidden></div>
        <div class="dup-card-slot" id="nameDupSlot"></div>
      </div>

      <div class="row two" id="physicalRegion">
        <div class="field">
          <label class="field-label" for="fCity">縣市 <b class="req">*</b></label>
          <select id="fCity" name="city">${TW_REGIONS.map((g) => `<optgroup label="${g.region}">${g.cities.map(({ city }) => `<option ${city === DEFAULT_CITY ? 'selected' : ''}>${city}</option>`).join('')}</optgroup>`).join('')}</select>
        </div>
        <div class="field">
          <label class="field-label" for="fDistrict">行政區 <b class="req">*</b></label>
          <select id="fDistrict" name="district" required></select>
        </div>
      </div>

      <fieldset class="field">
        <legend>類型 <b class="req">*</b> <span class="muted small">（可複選，最多 ${MAX_CATS} 個）</span></legend>
        ${chipPickerHTML({ id: 'catPicker', name: 'cats', presets: CATEGORIES.map((c) => ({ value: c.id, label: c.label, emoji: c.emoji })), customText: '自訂類型', customMin: 2, customMax: 10 })}
      </fieldset>

      <fieldset class="field">
        <legend>特色標籤 <span class="muted small">（選填，含自訂最多 ${MAX_TAGS} 個）</span></legend>
        ${chipPickerHTML({ id: 'tagPicker', name: 'tags', presets: TAGS.map((t) => ({ value: t.id, label: t.id, emoji: t.emoji })), customText: '自訂標籤', customMin: 2, customMax: 12 })}
      </fieldset>

      <div class="field">
        <label class="field-label" for="fMapUrl"><span id="fMapLabel">Google Maps 連結</span> <b class="req">*</b></label>
        <input id="fMapUrl" name="mapUrl" type="url" required inputmode="url" placeholder="https://maps.app.goo.gl/…">
        <small class="hint" id="fMapHint">在 Google Maps 打開店家 → 分享 → 複製連結（例：https://maps.app.goo.gl/…）</small>
        <small class="url-check" id="mapCheck" hidden></small>
        <div class="dup-card-slot" id="mapDupSlot"></div>
      </div>

      <fieldset class="field coords" id="coordsField">
        <legend>座標（選填，用於「附近店家」）</legend>
        <div class="row two">
          <div class="field">
            <label class="field-label" for="fLat">緯度（lat）</label>
            <input id="fLat" name="lat" inputmode="decimal" autocomplete="off" placeholder="25.0339">
          </div>
          <div class="field">
            <label class="field-label" for="fLng">經度（lng）</label>
            <input id="fLng" name="lng" inputmode="decimal" autocomplete="off" placeholder="121.5644">
          </div>
        </div>
        <small class="hint" id="coordHint">貼上的 Google Maps 網址含有座標時會自動帶入；也可以直接在任一欄貼上「25.0339, 121.5644」。短網址（maps.app.goo.gl）不含座標，可以留空。</small>
      </fieldset>

      <div class="field">
        <label class="field-label" for="fReason">推薦原因 <b class="req">*</b></label>
        <textarea id="fReason" name="reason" required rows="4" maxlength="500" placeholder="為什麼推薦？友善在哪裡？（至少 15 字）"></textarea>
        <small class="hint"><span id="reasonCount">0</span> / 至少 15 字</small>
      </div>

      <div class="field">
        <label class="field-label" for="fSourceUrl">佐證來源連結（選填）</label>
        <input id="fSourceUrl" name="sourceUrl" type="url" inputmode="url" placeholder="https://… 店家貼文、新聞、粉專等">
        <small class="url-check" id="sourceCheck" hidden></small>
      </div>

      <div class="hp" aria-hidden="true"><label>網站<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <button class="btn primary huge" type="submit" id="subBtn">🌊 送出新航點</button>
    </form>
  </section>
  <section class="panel">
    <h2 class="h2">我的投稿紀錄</h2>
    <div id="mySubs"><p class="hint">載入中…</p></div>
  </section>`;

  const form = el.querySelector('#subForm');
  blurOnBlankTap(form);
  const errBox = el.querySelector('#formErrors');
  const flash = (msg) => toast(msg, 2600);

  const catPicker = bindChipPicker(el.querySelector('#catPicker'), { name: 'cats', max: MAX_CATS, customMin: 2, customMax: 10, onLimit: flash });
  const tagPicker = bindChipPicker(el.querySelector('#tagPicker'), { name: 'tags', max: MAX_TAGS, customMin: 2, customMax: 12, onLimit: flash });

  // ---------- 實體店／線上店家 ----------
  let kind = 'physical';
  const isOnlineKind = () => kind === 'online';
  const setKind = (k) => {
    kind = k;
    el.querySelectorAll('.sub-kind .seg-btn').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.kind === k)));
    const online = isOnlineKind();
    el.querySelector('#physicalRegion').hidden = online;
    el.querySelector('#coordsField').hidden = online;
    el.querySelector('#kindHint').textContent = online
      ? '宅配美食、獨立選物、IG／Threads 工作室、賣貨便或官網電商等，沒有實體店面也可以。'
      : '有實體店面、可以導航過去的店家。';
    el.querySelector('#fMapLabel').textContent = online ? '官網／IG／賣場網址' : 'Google Maps 連結';
    el.querySelectorAll('.rule-link').forEach((li) => {
      li.textContent = online ? '🔗 請附上官網／IG／賣場連結，以及至少 15 字的推薦原因。' : '🧭 請附上 Google Maps 連結，以及至少 15 字的推薦原因。';
    });
    form.mapUrl.placeholder = online ? 'https://www.instagram.com/…' : 'https://maps.app.goo.gl/…';
    el.querySelector('#fMapHint').textContent = online
      ? '貼上店家的官網、IG、Threads、賣貨便或電商頁面網址（https:// 開頭）'
      : '在 Google Maps 打開店家 → 分享 → 複製連結（例：https://maps.app.goo.gl/…）';
    form.mapUrl.dispatchEvent(new Event('input'));
  };
  el.querySelectorAll('.sub-kind .seg-btn').forEach((b) => { b.onclick = () => { if (b.dataset.kind !== kind) setKind(b.dataset.kind); }; });
  el.querySelector('.sub-kind').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const next = el.querySelector(`.sub-kind .seg-btn[data-kind="${kind === 'online' ? 'physical' : 'online'}"]`);
    next.click(); next.focus(); e.preventDefault();
  });

  const setDistrictField = () => {
    const list = districtsOf(form.city.value);
    form.district.innerHTML = `<option value="">請選擇（${list.length} 區）</option>${list.map((d) => `<option>${esc(d)}</option>`).join('')}`;
    checkDup();
  };

  // ---------- 送出前即時判重 ----------
  // 1. 店名：正規化後相同，且同縣市（已選行政區時同區）→ 視為同一間，顯示提示卡
  // 2. Google Maps 連結：去除追蹤參數後相同 → 視為同一間
  // 3. 名字相近（包含關係）→ 只做輕提示，不擋送出
  const dupBox = el.querySelector('#dupBox');
  const nameSlot = el.querySelector('#nameDupSlot');
  const mapSlot = el.querySelector('#mapDupSlot');
  let exactHit = null;   // { shop, by: 'name' | 'map' }
  let forced = false;    // 使用者勾選「不是同一間店」

  const dupCardHTML = (shop, by) => `<div class="dup-card" role="alert">
      <p class="dup-title">🧭 這間店已經在洋流航圖上了！</p>
      <p class="dup-why small muted">${by === 'map' ? '同一個 Google Maps 地點' : '同縣市、同名的店家'}</p>
      <div class="dup-shop">
        <b>${esc(shop.name)}</b><span class="mono muted small">・${esc(shop.city || '')}${esc(shop.district || '')}</span>
        ${shop.categories?.length ? `<div class="tags">${shop.categories.map((c) => { const ci = catInfo(c); return `<span class="pill cat">${ci.emoji} ${esc(ci.label)}</span>`; }).join('')}</div>` : ''}
        <div class="tags">${(shop.tags || []).length ? shop.tags.map((t) => `<span class="tag">${TAG_EMOJI[t] || '#'} ${esc(t)}</span>`).join('') : '<span class="small muted">還沒有特色標籤</span>'}</div>
      </div>
      <div class="btn-row tight">
        <button type="button" class="btn small" data-dup="view">📍 前往查看店家</button>
        <button type="button" class="btn small primary" data-dup="tags">🏷️ 直接去幫這間店補充標籤</button>
      </div>
      <label class="check dup-force"><input type="checkbox" data-dup="force" ${forced ? 'checked' : ''}> 這不是同一間店（例如不同分店），仍要繼續投稿</label>
    </div>`;

  const showExact = (hit) => {
    exactHit = hit;
    nameSlot.innerHTML = '';
    mapSlot.innerHTML = '';
    if (!hit) { forced = false; return; }
    (hit.by === 'map' ? mapSlot : nameSlot).innerHTML = dupCardHTML(hit.shop, hit.by);
  };

  const checkDup = () => {
    const k = nameKey(form.shopName.value);
    const online = typeof isOnlineKind === 'function' && isOnlineKind();
    const city = online ? ONLINE_CITY : form.city.value;
    const district = online ? ONLINE_DISTRICT : (form.district?.value || '');
    const shops = ctx.shops();
    let byMap = null;
    if (online) {
      const wk = webKey(form.mapUrl.value);
      byMap = wk ? shops.find((s) => s.city === ONLINE_CITY && webKey(s.mapUrl) === wk) : null;
    } else {
      const key = mapKey(form.mapUrl.value);
      byMap = key ? shops.find((s) => s.mapUrl && mapKey(s.mapUrl) === key) : null;
    }
    const byName = k.length >= 2 ? shops.find((s) => s.city === city && (!district || s.district === district) && nameKey(s.name) === k) : null;
    const hit = byMap ? { shop: byMap, by: 'map' } : byName ? { shop: byName, by: 'name' } : null;
    if (hit?.shop.id !== exactHit?.shop.id || hit?.by !== exactHit?.by) { forced = false; showExact(hit); }

    // 名字相近的輕提示（排除已經顯示在提示卡的那一間）
    const similar = k.length >= 3 ? shops.filter((s) => s.id !== hit?.shop.id && (() => {
      const sk = nameKey(s.name);
      return sk === k || sk.includes(k) || k.includes(sk);
    })()).slice(0, 4) : [];
    dupBox.hidden = !similar.length;
    dupBox.className = 'dup-box';
    dupBox.innerHTML = similar.length ? `💡 名單裡有名字相近的店，確認一下不是同一間：
      <ul>${similar.map((s) => `<li>${esc(s.name)}<span class="mono muted">・${esc(s.city)}${esc(s.district)}</span></li>`).join('')}</ul>` : '';
  };

  // 提示卡上的按鈕
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-dup]');
    if (!b || !exactHit) return;
    const shop = ctx.shops().find((s) => s.id === exactHit.shop.id) || exactHit.shop;
    if (b.dataset.dup === 'view') ctx.goExplore({ city: shop.city, district: shop.district, q: shop.name });
    else if (b.dataset.dup === 'tags') {
      if (!shop.tags) shop.tags = [];
      openTagPanel(shop, (tags) => { ctx.updateShopTags(shop.id, tags); showExact({ ...exactHit, shop: { ...shop, tags } }); });
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.matches('[data-dup="force"]')) forced = e.target.checked;
  });

  form.city.onchange = setDistrictField;
  form.district.onchange = checkDup;
  form.shopName.oninput = checkDup;
  form.reason.oninput = () => { el.querySelector('#reasonCount').textContent = charLen(form.reason.value); };
  setDistrictField();

  // 連結即時檢查：地圖連結嚴格白名單；佐證連結分綠燈／黃燈
  const mapCheck = el.querySelector('#mapCheck');
  const sourceCheck = el.querySelector('#sourceCheck');
  const showCheck = (box, cls, text) => { box.hidden = !text; box.className = `url-check ${cls}`; box.textContent = text; };
  // 座標：貼上「緯度, 經度」自動拆兩欄；地圖網址含座標時自動帶入（不會覆蓋使用者已手動修改的值）
  const latIn = form.querySelector('#fLat');
  const lngIn = form.querySelector('#fLng');
  const coordHint = form.querySelector('#coordHint');
  let coordsAuto = true;
  bindLatLngInputs(latIn, lngIn, () => { coordsAuto = !latIn.value && !lngIn.value; latIn.classList.remove('invalid'); lngIn.classList.remove('invalid'); });
  const autoCoords = () => {
    const c = coordsFromMapUrl(form.mapUrl.value);
    if (c && (coordsAuto || (!latIn.value && !lngIn.value))) {
      latIn.value = c.lat;
      lngIn.value = c.lng;
      coordsAuto = true;
      coordHint.textContent = '✅ 已從 Google Maps 網址帶入座標，可以再手動微調或清空。';
    }
  };

  form.mapUrl.oninput = () => {
    if (!isOnlineKind()) autoCoords();
    checkDup();
    const v = form.mapUrl.value.trim();
    if (!v) showCheck(mapCheck, '', '');
    else if (isOnlineKind()) {
      if (webUrl(v)) showCheck(mapCheck, 'ok', `✅ 網址格式正確（${webHost(v)}）`);
      else showCheck(mapCheck, 'bad', `⛔ ${WEB_URL_RULE}`);
    } else if (isGoogleMapsUrl(v)) showCheck(mapCheck, 'ok', '✅ Google Maps 官方連結');
    else showCheck(mapCheck, 'bad', `⛔ ${MAP_URL_RULE}`);
  };
  form.sourceUrl.oninput = () => {
    const v = form.sourceUrl.value.trim();
    const lv = v ? sourceLevel(v) : '';
    if (!lv) showCheck(sourceCheck, '', '');
    else if (lv === 'trusted') showCheck(sourceCheck, 'ok', '✅ 常見來源（社群、論壇或新聞媒體）');
    else if (lv === 'unknown') showCheck(sourceCheck, 'warn', '⚠️ 不在常見來源清單，可以送出，但管理員會先查毒再審核');
    else showCheck(sourceCheck, 'bad', '⛔ 連結需以 https:// 開頭');
  };

  el.querySelector('#logoutBtn').onclick = async () => {
    const c = await getClient();
    await c.auth.signOut();
    renderSubmit(el, ctx, true);
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const errs = [];
    const online = isOnlineKind();
    const v = {
      name: form.shopName.value.trim(),
      city: online ? ONLINE_CITY : form.city.value,
      district: online ? ONLINE_DISTRICT : form.district.value.trim(),
      categories: catPicker.values(),
      tags: tagPicker.values(),
      mapUrl: form.mapUrl.value.trim(),
      reason: form.reason.value.trim(),
      sourceUrl: form.sourceUrl.value.trim(),
      website: form.website.value,
    };
    const coords = online ? { ok: true, lat: null, lng: null } : readLatLng(latIn, lngIn, { taiwanOnly: true });
    form.querySelectorAll('.invalid').forEach((x) => x.classList.remove('invalid'));
    const mark = (field, msg) => {
      errs.push(msg);
      const target = { name: '#fShopName', district: '#fDistrict', categories: '#catPicker', mapUrl: '#fMapUrl', reason: '#fReason', sourceUrl: '#fSourceUrl' }[field];
      if (target) form.querySelector(target)?.classList.add('invalid');
    };
    if (!v.name) mark('name', '請填寫店名');
    if (!online && !isValidDistrict(v.city, v.district)) mark('district', '請選擇行政區');
    if (v.categories.length < 1) mark('categories', '請至少選擇 1 個類型');
    if (v.categories.length > MAX_CATS) mark('categories', `類型最多 ${MAX_CATS} 個`);
    if (v.tags.length > MAX_TAGS) mark('tags', `特色標籤最多 ${MAX_TAGS} 個`);
    if (online ? !webUrl(v.mapUrl) : !isGoogleMapsUrl(v.mapUrl)) mark('mapUrl', online ? WEB_URL_RULE : MAP_URL_RULE);
    if (charLen(v.reason) < 15) mark('reason', `推薦原因至少 15 字（目前 ${charLen(v.reason)} 字）`);
    if (v.sourceUrl && sourceLevel(v.sourceUrl) === 'invalid') mark('sourceUrl', '佐證連結需以 https:// 開頭');
    if (!coords.ok) { errs.push(coords.msg); latIn.classList.add('invalid'); lngIn.classList.add('invalid'); }
    else { v.lat = coords.lat; v.lng = coords.lng; }
    if (exactHit && !forced) mark(exactHit.by === 'map' ? 'mapUrl' : 'name', `「${exactHit.shop.name}」已經在網站上了。如果是不同分店，請勾選提示卡上的「這不是同一間店」再送出`);
    if (errs.length) {
      errBox.hidden = false;
      errBox.innerHTML = `<ul>${errs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
      errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    errBox.hidden = true;

    const btn = el.querySelector('#subBtn');
    btn.disabled = true;
    btn.textContent = '送出中…';
    try {
      const turnstileToken = await getTurnstileToken();
      await invokeFn('submit', { ...v, forceDifferent: !!(exactHit && forced), turnstileToken });
      toast('🌊 收到你的新航點！審核通過後就會上架', 3800);
      form.reset();
      forced = false;
      showExact(null);
      catPicker.reset();
      tagPicker.reset();
      setDistrictField();
      el.querySelector('#reasonCount').textContent = '0';
      dupBox.hidden = true;
      coordsAuto = true;
      coordHint.textContent = '貼上的 Google Maps 網址含有座標時會自動帶入；也可以直接在任一欄貼上「25.0339, 121.5644」。短網址（maps.app.goo.gl）不含座標，可以留空。';
      mapCheck.hidden = true;
      sourceCheck.hidden = true;
      loadMine(el);
    } catch (err) {
      const code = errCode(err);
      let msg = errText(err);
      if (code === 'INVALID' && err.field && FIELD_TEXT[err.field]) msg = `「${FIELD_TEXT[err.field]}」格式不正確`;
      if (code === 'BAD_MAP_URL') msg = MAP_URL_RULE;
      // 後端保險：伺服器發現重複時，同樣顯示提示卡讓使用者確認
      if ((code === 'DUPLICATE_MAP' || code === 'DUPLICATE') && err.data?.shop) {
        const local = ctx.shops().find((x) => x.id === err.data.shop.id);
        showExact({ shop: local || err.data.shop, by: code === 'DUPLICATE_MAP' ? 'map' : 'name' });
        msg = `「${err.data.shop.name}」已經在網站上了。如果是不同分店，請勾選提示卡上的「這不是同一間店」再送出`;
      }
      errBox.hidden = false;
      errBox.innerHTML = esc(msg);
    } finally {
      btn.disabled = false;
      btn.textContent = '🌊 送出新航點';
    }
  };

  loadMine(el);
}

async function loadMine(el) {
  const box = el.querySelector('#mySubs');
  if (!box) return;
  try {
    const c = await getClient();
    const { data, error } = await c.from('submissions')
      .select('id,name,city,district,status,admin_note,created_at')
      .order('created_at', { ascending: false }).limit(20);
    if (error) throw error;
    box.innerHTML = data.length ? `<ul class="landed-list">${data.map((s) => `<li class="landed-row">
      <div><b>${esc(s.name)}</b><span class="mono muted"> ${esc(s.district)}・${new Date(s.created_at).toLocaleDateString('zh-TW')}</span>
      ${s.admin_note ? `<p class="memo">管理員備註：${esc(s.admin_note)}</p>` : ''}</div>
      <span class="status-pill ${s.status}">${STATUS_TEXT[s.status] || s.status}</span></li>`).join('')}</ul>`
      : '<p class="empty">還沒有投稿紀錄。</p>';
  } catch {
    box.innerHTML = '<p class="empty">暫時無法載入投稿紀錄。</p>';
  }
}

// ---------- 回報歇業／資訊有誤 ----------

export function openReport(shop) {
  if (!sbEnabled) { toast(errText(new Error('NOT_CONFIGURED'))); return; }
  const dlg = document.getElementById('reportDlg');
  dlg.innerHTML = `<form method="dialog" class="form" id="reportForm">
    <h3>回報：${esc(shop.name)}</h3>
    <p class="hint">回報只會送給管理員查核，不會自動隱藏店家。可以一次勾選多個問題。</p>
    <fieldset class="radio-list check-list">
      <legend>發現了什麼問題？（可複選）</legend>
      ${REPORT_ISSUES.map((i) => `<span class="opt-row"><input type="checkbox" id="rIssue-${i.code}" name="issue" value="${i.code}"><label class="opt" for="rIssue-${i.code}">${i.emoji} ${esc(i.label)}</label></span>`).join('')}
    </fieldset>
    <div class="field">
      <label class="field-label" for="rDetail">補充說明（選填）</label>
      <textarea id="rDetail" name="detail" rows="3" maxlength="${REPORT_NOTE_MAX}" placeholder="正確的資訊是？例如：已搬到隔壁巷、應該是手搖不是咖啡廳"></textarea>
    </div>
    <div class="hp" aria-hidden="true"><label>網站<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <p class="form-errors" hidden></p>
    <div class="btn-row">
      <button class="btn primary" value="send" id="reportSend">送出回報</button>
      <button class="btn ghost" value="cancel" formnovalidate>取消</button>
    </div>
  </form>`;
  const form = dlg.querySelector('form');
  blurOnBlankTap(form);
  const errBox = dlg.querySelector('.form-errors');
  form.addEventListener('change', () => { errBox.hidden = true; });
  form.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'send') return;
    e.preventDefault();
    const issues = [...form.querySelectorAll('input[name="issue"]:checked')].map((x) => x.value);
    const note = form.detail.value.trim();
    if (!issues.length) {
      errBox.hidden = false;
      errBox.textContent = '請至少勾選一個問題';
      return;
    }
    if (charLen(note) > REPORT_NOTE_MAX) {
      errBox.hidden = false;
      errBox.textContent = `補充說明最多 ${REPORT_NOTE_MAX} 字`;
      return;
    }
    // kind／detail 照舊格式一起送出：即使伺服器函式還是舊版，也能正常收下
    const kind = issues.includes('closed') ? 'closed' : 'wrong';
    const detail = buildReportDetail(issues, note);
    const btn = dlg.querySelector('#reportSend');
    btn.disabled = true;
    try {
      dlg.close();
      await ensureSession();
      const turnstileToken = await getTurnstileToken();
      const r = await invokeFn('report', { shopId: shop.id, kind, detail, issues, note, website: form.website.value, turnstileToken });
      toast(r?.already ? '你已經回報過這間店，管理員會盡快處理' : '謝謝回報！管理員會盡快查核', 3200);
    } catch (err) {
      toast(errText(err), 3200);
    } finally {
      btn.disabled = false;
    }
  });
  dlg.showModal();
}
