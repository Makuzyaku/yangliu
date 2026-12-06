// 「＋補充標籤」面板：群眾協作補標籤
//   1. 從預設標籤補充：免審核，通過後端驗證後立即生效（每天最多 5 個）
//   2. 建議新的特色標籤：送出後由管理員審核
// 兩者都只能經過 Edge Function（shop-tags）寫入。

import { TAGS, esc, toast, todayTPE, deviceId, validCustom, blurOnBlankTap } from './util.js';
import { sbEnabled, getTurnstileToken, invokeFn, errText, errCode } from './sb.js';

const DAILY_ADD = 5;
const COUNT_KEY = 'yangliu:tagAdds';

function usedToday() {
  try {
    const d = JSON.parse(localStorage.getItem(COUNT_KEY) || '{}');
    return d.date === todayTPE() ? Number(d.n) || 0 : 0;
  } catch {
    return 0;
  }
}
function addUsed(n) {
  try { localStorage.setItem(COUNT_KEY, JSON.stringify({ date: todayTPE(), n: usedToday() + n })); } catch { /* ignore */ }
}

// onTags(newTags)：補標籤成功後通知前台更新畫面
export function openTagPanel(shop, onTags) {
  const dlg = document.getElementById('tagDlg');
  const missing = TAGS.filter((t) => !shop.tags.includes(t.id));
  const left = Math.max(0, DAILY_ADD - usedToday());

  dlg.innerHTML = `<div class="form" id="tagPanel">
    <h3>🏷️ 幫「${esc(shop.name)}」補充標籤</h3>

    <section class="tag-sec">
      <h4>從預設標籤補充 <span class="pill ok-pill">免審核・立即生效</span></h4>
      ${missing.length ? `<div class="chip-list">${missing.map((t) => `<label class="chip-check"><input type="checkbox" name="addTag" value="${esc(t.id)}"> ${t.emoji} ${esc(t.id)}</label>`).join('')}</div>
        <p class="hint">請只選你親身確認過的特色。今天還可以補 <b id="tagLeft">${left}</b> 個。</p>
        <button type="button" class="btn primary" id="tagAddBtn" ${left ? '' : 'disabled'}>補上選好的標籤</button>`
      : '<p class="hint">這間店已經有全部的預設標籤了 🎉</p>'}
    </section>

    <section class="tag-sec">
      <h4>建議新的特色標籤 <span class="pill">需審核</span></h4>
      <div class="field">
        <label class="field-label" for="tagSuggest">特色標籤（2～12 字）</label>
        <input id="tagSuggest" maxlength="12" autocomplete="off" placeholder="例：手沖專門、有黑膠">
      </div>
      <button type="button" class="btn" id="tagSuggestBtn">送出建議</button>
    </section>

    <div class="hp" aria-hidden="true"><label>網站<input id="tagHp" tabindex="-1" autocomplete="off"></label></div>
    <p class="form-errors" id="tagErr" hidden></p>
    <div class="btn-row"><button type="button" class="btn ghost" id="tagClose">關閉</button></div>
  </div>`;

  const panel = dlg.querySelector('#tagPanel');
  blurOnBlankTap(panel);
  const err = dlg.querySelector('#tagErr');
  const showErr = (m) => { err.hidden = !m; err.textContent = m || ''; };
  dlg.querySelector('#tagClose').onclick = () => dlg.close();

  // 勾選數不能超過今天剩下的額度（一次最多 5 個）
  panel.addEventListener('change', (e) => {
    if (e.target.name !== 'addTag') return;
    const n = panel.querySelectorAll('input[name="addTag"]:checked').length;
    if (e.target.checked && n > Math.min(left, DAILY_ADD)) {
      e.target.checked = false;
      showErr(left ? `今天最多再補 ${left} 個` : '今天的補標籤次數用完了，明天再來');
    } else showErr('');
  });

  const send = async (body, btn) => {
    if (!sbEnabled) { showErr(errText(new Error('NOT_CONFIGURED'))); return null; }
    btn.disabled = true;
    try {
      dlg.close();
      const turnstileToken = await getTurnstileToken();
      return await invokeFn('shop-tags', { ...body, shopId: shop.id, deviceId: deviceId(), website: dlg.querySelector('#tagHp').value, turnstileToken });
    } catch (ex) {
      if (errCode(ex) !== 'CANCELLED') {
        dlg.showModal();
        showErr(errCode(ex) === 'PRESET_TAG' ? '這是預設標籤，請直接在上方勾選補充' : errText(ex));
      }
      return null;
    } finally {
      btn.disabled = false;
    }
  };

  const addBtn = dlg.querySelector('#tagAddBtn');
  if (addBtn) {
    addBtn.onclick = async () => {
      const tags = [...panel.querySelectorAll('input[name="addTag"]:checked')].map((i) => i.value);
      if (!tags.length) { showErr('請先勾選要補上的標籤'); return; }
      const r = await send({ action: 'add', tags }, addBtn);
      if (!r) return;
      addUsed(r.added?.length || 0);
      if (Array.isArray(r.tags)) onTags(r.tags);
      if (r.added?.length) toast(`🏷️ 已補上：${r.added.join('、')}${r.limited ? '（今天的額度用完了）' : ''}`, 3200);
      else toast('這些標籤已經有人補上囉', 3000);
    };
  }

  const sugBtn = dlg.querySelector('#tagSuggestBtn');
  sugBtn.onclick = async () => {
    const input = dlg.querySelector('#tagSuggest');
    const tag = input.value.trim().replace(/\s+/g, ' ');
    if (!validCustom(tag, 2, 12)) { showErr('請輸入 2～12 個字（不能放網址或特殊符號）'); input.classList.add('invalid'); return; }
    if (TAGS.some((t) => t.id === tag)) { showErr('這是預設標籤，請直接在上方勾選補充'); return; }
    if (shop.tags.includes(tag)) { showErr('這間店已經有這個標籤了'); return; }
    input.classList.remove('invalid');
    const r = await send({ action: 'suggest', tag }, sugBtn);
    if (!r) return;
    toast(r.status === 'already' ? '已經有人建議過這個標籤，正在審核中' : '✅ 已送出，待審核通過後顯示', 3200);
  };

  dlg.showModal();
}
