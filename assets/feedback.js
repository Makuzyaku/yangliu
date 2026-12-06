// 「聯絡航長／意見箱」與隱藏管理入口
// 意見只能經過 Edge Function（feedback）寫入：Turnstile → 10 分鐘冷卻 → 不雅字詞過濾。

import { charLen, toast } from './util.js';
import { sbEnabled, getTurnstileToken, invokeFn, errText, errCode } from './sb.js';

const MIN = 10;
const MAX = 500;
const COOLDOWN_MS = 10 * 60 * 1000;
const LAST_KEY = 'yangliu:feedbackAt';
const DEVICE_KEY = 'yangliu:device';

const CATS = [
  { id: 'feature', label: '💡 功能建議' },
  { id: 'data', label: '🗂️ 資料回報' },
  { id: 'collab', label: '🤝 合作聯繫' },
];

// 每台裝置一組隨機代碼（只用來做冷卻限制，不含任何個人資料）
function deviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

function lastSent() {
  try { return Number(localStorage.getItem(LAST_KEY)) || 0; } catch { return 0; }
}

export function openFeedback() {
  const dlg = document.getElementById('feedbackDlg');
  dlg.innerHTML = `<form class="form" id="fbForm" novalidate>
    <h3>📮 聯絡航長／意見箱</h3>
    <p class="hint">有功能建議、資料要更正，或想合作，都歡迎寫信給航長。想推薦新店家請改用「投稿」。</p>
    <fieldset class="radio-list">
      <legend>分類</legend>
      ${CATS.map((c, i) => `<label><input type="radio" name="category" value="${c.id}" ${i === 0 ? 'checked' : ''}> ${c.label}</label>`).join('')}
    </fieldset>
    <label>內容 <b class="req">*</b>
      <textarea name="message" rows="5" maxlength="${MAX}" placeholder="想說什麼都可以，請保持友善 🌊（${MIN}–${MAX} 字）"></textarea>
      <small class="hint"><span id="fbCount">0</span> / ${MAX} 字（至少 ${MIN} 字）</small>
    </label>
    <label>聯絡方式（選填）
      <input name="contact" maxlength="100" autocomplete="email" placeholder="Email 或 IG 帳號，需要回覆時才填">
    </label>
    <div class="hp" aria-hidden="true"><label>網站<input name="website" tabindex="-1" autocomplete="off"></label></div>
    <p class="form-errors" id="fbErr" hidden></p>
    <div class="btn-row">
      <button class="btn primary" type="submit" id="fbSend">📮 寄給航長</button>
      <button class="btn ghost" type="button" id="fbClose">取消</button>
    </div>
  </form>`;

  const form = dlg.querySelector('#fbForm');
  const err = dlg.querySelector('#fbErr');
  const showErr = (m) => { err.hidden = !m; err.textContent = m || ''; };
  form.message.oninput = () => { dlg.querySelector('#fbCount').textContent = charLen(form.message.value); };
  dlg.querySelector('#fbClose').onclick = () => dlg.close();

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!sbEnabled) { showErr(errText(new Error('NOT_CONFIGURED'))); return; }
    const message = form.message.value.trim();
    const contact = form.contact.value.trim();
    const n = charLen(message);
    if (n < MIN || n > MAX) { showErr(`內容需要 ${MIN}–${MAX} 字（目前 ${n} 字）`); return; }
    if (charLen(contact) > 100) { showErr('聯絡方式最多 100 字'); return; }
    const wait = lastSent() + COOLDOWN_MS - Date.now();
    if (wait > 0) { showErr(`剛剛已經收到你的來信囉，請 ${Math.ceil(wait / 60000)} 分鐘後再寄`); return; }
    showErr('');

    const btn = dlg.querySelector('#fbSend');
    btn.disabled = true;
    btn.textContent = '寄送中…';
    try {
      dlg.close();
      const turnstileToken = await getTurnstileToken();
      await invokeFn('feedback', {
        category: form.category.value, message, contact,
        deviceId: deviceId(), website: form.website.value, turnstileToken,
      });
      try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch { /* ignore */ }
      toast('📮 已寄給航長，謝謝你！', 3200);
    } catch (ex) {
      if (errCode(ex) === 'COOLDOWN') { try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch { /* ignore */ } }
      if (errCode(ex) !== 'CANCELLED') {
        dlg.showModal();
        showErr(errText(ex));
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '📮 寄給航長';
    }
  };
  dlg.showModal();
  form.message.focus();
}

// 隱藏管理入口：2 秒內連續點頁尾座標 5 下，前往 admin.html
export function bindAdminEgg(el) {
  if (!el) return;
  let n = 0;
  let timer;
  el.addEventListener('click', () => {
    n++;
    clearTimeout(timer);
    timer = setTimeout(() => { n = 0; }, 2000);
    if (n === 3) toast('⚓ …？');
    if (n >= 5) {
      n = 0;
      location.href = 'admin.html';
    }
  });
}

