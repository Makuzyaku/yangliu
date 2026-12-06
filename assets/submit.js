// 「回報新航點」投稿頁 ＋「回報歇業／資訊有誤」視窗
// 前端檢查只是讓使用者少走冤枉路，真正的把關在 Edge Function 與資料庫。

import { CATEGORIES, TAGS, DEFAULT_CITY, esc, nameKey, charLen, isGoogleMapsUrl, sourceLevel, toast } from './util.js';
import { TW_REGIONS, districtsOf, isValidDistrict } from './taiwan-districts.js';
import { sbEnabled, getClient, getUser, getTurnstileToken, ensureSession, invokeFn, errText, errCode } from './sb.js';

const STATUS_TEXT = { pending: '⏳ 審核中', approved: '✅ 已上架', rejected: '↩️ 未通過' };
const FIELD_TEXT = {
  name: '店名', city: '縣市', district: '行政區', category: '類型',
  mapUrl: 'Google Maps 連結', reason: '推薦原因', sourceUrl: '佐證連結',
};
const MAP_URL_RULE = '只接受 Google Maps 官方連結：maps.app.goo.gl、goo.gl/maps、www.google.com/maps 或 maps.google.com';

let renderedFor = null; // 避免重繪時清掉填到一半的表單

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
      <li>🧭 請附上 Google Maps 連結，以及至少 15 字的推薦原因。</li>
    </ul>`;

  if (!isGoogle) {
    el.innerHTML = `<section class="panel"><h2 class="h2">回報新航點</h2>
      <p>知道一間很讚的友善店家？告訴我們！</p>${rules}
      <button class="btn primary huge" id="loginBtn">用 Google 登入後投稿</button>
      <p class="hint">我們只會用你的帳號來防止灌水，不會公開你的姓名或 Email。</p></section>`;
    el.querySelector('#loginBtn').onclick = async () => {
      try {
        const c = await getClient();
        const redirectTo = `${location.origin}${location.pathname}?view=submit`;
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
      <label>店名 <b class="req">*</b>
        <input name="shopName" required maxlength="60" autocomplete="off" placeholder="例：洋流咖啡">
      </label>
      <div class="dup-box" id="dupBox" hidden></div>
      <div class="row two">
        <label>縣市 <b class="req">*</b>
          <select name="city">${TW_REGIONS.map((g) => `<optgroup label="${g.region}">${g.cities.map(({ city }) => `<option ${city === DEFAULT_CITY ? 'selected' : ''}>${city}</option>`).join('')}</optgroup>`).join('')}</select>
        </label>
        <label>行政區 <b class="req">*</b><span id="districtField"></span></label>
      </div>
      <label>類型 <b class="req">*</b>
        <select name="category" required><option value="">請選擇</option>
          ${CATEGORIES.map((c) => `<option value="${c.id}">${c.emoji} ${c.label}</option>`).join('')}</select>
      </label>
      <fieldset class="tag-pick"><legend>特色標籤（選填）</legend>
        ${TAGS.map((t) => `<label class="chip-check"><input type="checkbox" name="tags" value="${esc(t.id)}"> ${t.emoji} ${esc(t.id)}</label>`).join('')}
      </fieldset>
      <label>Google Maps 連結 <b class="req">*</b>
        <input name="mapUrl" type="url" required inputmode="url" placeholder="https://maps.app.goo.gl/…">
        <small class="hint">在 Google Maps 打開店家 → 分享 → 複製連結（例：https://maps.app.goo.gl/…）</small>
        <small class="url-check" id="mapCheck" hidden></small>
      </label>
      <label>推薦原因 <b class="req">*</b>
        <textarea name="reason" required rows="4" maxlength="500" placeholder="為什麼推薦？友善在哪裡？（至少 15 字）"></textarea>
        <small class="hint"><span id="reasonCount">0</span> / 至少 15 字</small>
      </label>
      <label>佐證來源連結（選填）
        <input name="sourceUrl" type="url" inputmode="url" placeholder="https://… 店家貼文、新聞、粉專等">
        <small class="url-check" id="sourceCheck" hidden></small>
      </label>
      <div class="hp" aria-hidden="true"><label>網站<input name="website" tabindex="-1" autocomplete="off"></label></div>
      <button class="btn primary huge" type="submit" id="subBtn">🌊 送出新航點</button>
    </form>
  </section>
  <section class="panel">
    <h2 class="h2">我的投稿紀錄</h2>
    <div id="mySubs"><p class="hint">載入中…</p></div>
  </section>`;

  const form = el.querySelector('#subForm');
  const districtField = el.querySelector('#districtField');
  const setDistrictField = () => {
    const list = districtsOf(form.city.value);
    districtField.innerHTML = `<select name="district" required><option value="">請選擇（${list.length} 區）</option>${list.map((d) => `<option>${esc(d)}</option>`).join('')}</select>`;
    checkDup();
  };

  const dupBox = el.querySelector('#dupBox');
  const checkDup = () => {
    const k = nameKey(form.shopName.value);
    if (k.length < 2) { dupBox.hidden = true; return; }
    const city = form.city.value;
    const hits = ctx.shops().filter((s) => {
      const sk = nameKey(s.name);
      return sk === k || (k.length >= 3 && (sk.includes(k) || k.includes(sk)));
    }).slice(0, 4);
    if (!hits.length) { dupBox.hidden = true; return; }
    const exact = hits.some((s) => nameKey(s.name) === k && s.city === city);
    dupBox.hidden = false;
    dupBox.className = `dup-box ${exact ? 'warn' : ''}`;
    dupBox.innerHTML = `${exact ? '⚠️ 這間店可能已經在名單上了：' : '💡 名單裡有名字相近的店，確認一下不是同一間：'}
      <ul>${hits.map((s) => `<li>${esc(s.name)}<span class="mono muted">・${esc(s.city)}${esc(s.district)}</span></li>`).join('')}</ul>`;
  };

  form.city.onchange = setDistrictField;

  // 連結即時檢查：地圖連結嚴格白名單；佐證連結分綠燈／黃燈
  const mapCheck = el.querySelector('#mapCheck');
  const sourceCheck = el.querySelector('#sourceCheck');
  const showCheck = (box, cls, text) => { box.hidden = !text; box.className = `url-check ${cls}`; box.textContent = text; };
  form.mapUrl.oninput = () => {
    const v = form.mapUrl.value.trim();
    if (!v) showCheck(mapCheck, '', '');
    else if (isGoogleMapsUrl(v)) showCheck(mapCheck, 'ok', '✅ Google Maps 官方連結');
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
  form.shopName.oninput = checkDup;
  form.reason.oninput = () => { el.querySelector('#reasonCount').textContent = charLen(form.reason.value); };
  setDistrictField();

  el.querySelector('#logoutBtn').onclick = async () => {
    const c = await getClient();
    await c.auth.signOut();
    renderSubmit(el, ctx, true);
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const errs = [];
    const v = {
      name: form.shopName.value.trim(),
      city: form.city.value,
      district: (form.district?.value || '').trim(),
      category: form.category.value,
      tags: [...form.querySelectorAll('input[name="tags"]:checked')].map((i) => i.value),
      mapUrl: form.mapUrl.value.trim(),
      reason: form.reason.value.trim(),
      sourceUrl: form.sourceUrl.value.trim(),
      website: form.website.value,
    };
    form.querySelectorAll('.invalid').forEach((x) => x.classList.remove('invalid'));
    const mark = (field, msg) => { errs.push(msg); form.elements.namedItem(field === 'name' ? 'shopName' : field)?.classList?.add('invalid'); };
    if (!v.name) mark('name', '請填寫店名');
    if (!isValidDistrict(v.city, v.district)) mark('district', '請選擇行政區');
    if (!v.category) mark('category', '請選擇類型');
    if (!isGoogleMapsUrl(v.mapUrl)) mark('mapUrl', MAP_URL_RULE);
    if (charLen(v.reason) < 15) mark('reason', `推薦原因至少 15 字（目前 ${charLen(v.reason)} 字）`);
    if (v.sourceUrl && sourceLevel(v.sourceUrl) === 'invalid') mark('sourceUrl', '佐證連結需以 https:// 開頭');
    const box = el.querySelector('#formErrors');
    if (errs.length) {
      box.hidden = false;
      box.innerHTML = `<ul>${errs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    box.hidden = true;

    const btn = el.querySelector('#subBtn');
    btn.disabled = true;
    btn.textContent = '送出中…';
    try {
      const turnstileToken = await getTurnstileToken();
      await invokeFn('submit', { ...v, turnstileToken });
      toast('🌊 收到你的新航點！審核通過後就會上架', 3800);
      form.reset();
      setDistrictField();
      el.querySelector('#reasonCount').textContent = '0';
      dupBox.hidden = true;
      mapCheck.hidden = true;
      sourceCheck.hidden = true;
      loadMine(el);
    } catch (err) {
      const code = errCode(err);
      let msg = errText(err);
      if (code === 'INVALID' && err.field && FIELD_TEXT[err.field]) msg = `「${FIELD_TEXT[err.field]}」格式不正確`;
      if (code === 'BAD_MAP_URL') msg = MAP_URL_RULE;
      box.hidden = false;
      box.innerHTML = esc(msg);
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
    <p class="hint">回報只會送給管理員查核，不會自動隱藏店家。</p>
    <fieldset class="radio-list">
      <label><input type="radio" name="kind" value="closed" checked> 🚪 已歇業／搬遷</label>
      <label><input type="radio" name="kind" value="wrong"> ✏️ 資訊有誤（地點、類型等）</label>
      <label><input type="radio" name="kind" value="other"> 💬 其他</label>
    </fieldset>
    <label>說明 <small class="hint">（選「資訊有誤／其他」時至少 5 字）</small>
      <textarea name="detail" rows="3" maxlength="300" placeholder="哪裡有誤？正確的資訊是？"></textarea>
    </label>
    <div class="hp" aria-hidden="true"><label>網站<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <p class="form-errors" hidden></p>
    <div class="btn-row">
      <button class="btn primary" value="send" id="reportSend">送出回報</button>
      <button class="btn ghost" value="cancel" formnovalidate>取消</button>
    </div>
  </form>`;
  const form = dlg.querySelector('form');
  const errBox = dlg.querySelector('.form-errors');
  form.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'send') return;
    e.preventDefault();
    const kind = form.kind.value;
    const detail = form.detail.value.trim();
    if (kind !== 'closed' && charLen(detail) < 5) {
      errBox.hidden = false;
      errBox.textContent = '請簡單說明哪裡有誤（至少 5 字）';
      return;
    }
    const btn = dlg.querySelector('#reportSend');
    btn.disabled = true;
    try {
      dlg.close();
      await ensureSession();
      const turnstileToken = await getTurnstileToken();
      const r = await invokeFn('report', { shopId: shop.id, kind, detail, website: form.website.value, turnstileToken });
      toast(r?.already ? '你已經回報過這間店，管理員會盡快處理' : '謝謝回報！管理員會盡快查核', 3200);
    } catch (err) {
      toast(errText(err), 3200);
    } finally {
      btn.disabled = false;
    }
  });
  dlg.showModal();
}
