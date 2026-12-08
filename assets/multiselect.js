// 後台用的下拉元件：
//   * mountMultiSelect：下拉式多選（已選項目以膠囊顯示、可一鍵移除、可設定上限）
//   * mountRegionSelect：縣市＋行政區連動下拉
//
// 清單是「展開在元件下方」而不是浮在畫面上，手機窄螢幕不會超出寬度；
// 每個選項只有選項本身可以點（<label> 不包住整列空白），避免誤觸。

import { esc, ONLINE_CITY, ONLINE_DISTRICT } from './util.js';
import { CITY_LIST, districtsOf } from './taiwan-districts.js';

let seq = 0;

/**
 * @param {HTMLElement} host 放元件的容器
 * @param {{ options: {value:string,label:string}[], selected?: string[], max?: number,
 *           label: string, placeholder?: string, onChange?: (v:string[])=>void }} cfg
 */
export function mountMultiSelect(host, cfg) {
  const id = `ms${(seq += 1)}`;
  const max = cfg.max || Infinity;
  // 目前資料裡有、但不在清單中的值（例如自訂類型）也要能看到、能移除
  const known = new Set(cfg.options.map((o) => o.value));
  const options = [...cfg.options, ...(cfg.selected || []).filter((v) => !known.has(v)).map((v) => ({ value: v, label: v, custom: true }))];
  const labelOf = Object.fromEntries(options.map((o) => [o.value, o.label]));
  let value = [...new Set(cfg.selected || [])].filter(Boolean);

  host.classList.add('ms');
  host.innerHTML = `
    <span class="ms-label" id="${id}-label">${esc(cfg.label)}${Number.isFinite(max) ? `<small>（最多 ${max} 個）</small>` : ''}</span>
    <div class="ms-box">
      <div class="ms-chips" aria-live="polite"></div>
      <button type="button" class="ms-toggle" aria-expanded="false" aria-controls="${id}-list" aria-labelledby="${id}-label">
        <span class="ms-toggle-text"></span><span aria-hidden="true" class="ms-caret">▾</span>
      </button>
    </div>
    <div class="ms-list" id="${id}-list" role="group" aria-labelledby="${id}-label" hidden>
      <p class="ms-hint" hidden></p>
      <div class="ms-opts">${options.map((o, i) => `
        <span class="ms-opt${o.custom ? ' custom' : ''}">
          <input type="checkbox" id="${id}-o${i}" value="${esc(o.value)}">
          <label for="${id}-o${i}">${esc(o.label)}${o.custom ? '<small>（原資料）</small>' : ''}</label>
        </span>`).join('')}
      </div>
    </div>`;

  const chips = host.querySelector('.ms-chips');
  const toggle = host.querySelector('.ms-toggle');
  const list = host.querySelector('.ms-list');
  const hint = host.querySelector('.ms-hint');
  const boxes = [...host.querySelectorAll('.ms-opt input')];

  const render = () => {
    chips.innerHTML = value.length
      ? value.map((v) => `<span class="ms-chip">${esc(labelOf[v] || v)}<button type="button" data-rm="${esc(v)}" aria-label="移除 ${esc(labelOf[v] || v)}">×</button></span>`).join('')
      : `<span class="ms-empty">${esc(cfg.placeholder || '尚未選擇')}</span>`;
    const full = value.length >= max;
    for (const b of boxes) {
      b.checked = value.includes(b.value);
      b.disabled = full && !b.checked;
    }
    hint.hidden = !full;
    hint.textContent = full ? `已達上限 ${max} 個，先移除一個才能再選` : '';
    host.querySelector('.ms-toggle-text').textContent = list.hidden ? (value.length ? '修改' : '選擇') : '收合';
  };
  const change = () => { render(); cfg.onChange?.(value); host.dispatchEvent(new Event('change', { bubbles: true })); };

  toggle.addEventListener('click', () => {
    list.hidden = !list.hidden;
    toggle.setAttribute('aria-expanded', String(!list.hidden));
    render();
  });
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    value = value.filter((v) => v !== b.dataset.rm);
    change();
  });
  for (const b of boxes) {
    b.addEventListener('change', () => {
      if (b.checked && value.length < max) value = [...value, b.value];
      else if (!b.checked) value = value.filter((v) => v !== b.value);
      change();
    });
  }
  render();
  const api = {
    get value() { return [...value]; },
    set value(v) { value = [...new Set(v)].slice(0, max); render(); },
  };
  host.msApi = api;
  return api;
}

/** 縣市＋行政區連動下拉。原資料若不在標準清單裡（例如「臺東市」），會保留並標示，避免改壞。 */
export function mountRegionSelect(host, { city = '', district = '' } = {}) {
  const id = `rg${(seq += 1)}`;
  host.classList.add('region-select');
  host.innerHTML = `
    <div class="field">
      <label class="field-label" for="${id}-c">縣市</label>
      <select id="${id}-c" name="city">
        ${CITY_LIST.includes(city) || !city || city === ONLINE_CITY ? '' : `<option value="${esc(city)}">${esc(city)}（原資料）</option>`}
        ${CITY_LIST.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
        <option value="${ONLINE_CITY}">🌐 ${ONLINE_CITY}</option>
      </select>
    </div>
    <div class="field">
      <label class="field-label" for="${id}-d">行政區</label>
      <select id="${id}-d" name="district"></select>
    </div>`;
  const cSel = host.querySelector('select[name="city"]');
  const dSel = host.querySelector('select[name="district"]');
  const fill = (keep) => {
    // 線上店家：行政區固定為「線上」
    if (cSel.value === ONLINE_CITY) {
      dSel.innerHTML = `<option value="${ONLINE_DISTRICT}">${ONLINE_DISTRICT}</option>`;
      dSel.value = ONLINE_DISTRICT;
      return;
    }
    const list = districtsOf(cSel.value);
    const extra = keep && !list.includes(keep) ? `<option value="${esc(keep)}">${esc(keep)}（原資料）</option>` : '';
    dSel.innerHTML = `<option value="">請選擇行政區</option>${extra}${list.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}`;
    dSel.value = keep && (list.includes(keep) || extra) ? keep : '';
  };
  cSel.value = city || CITY_LIST[0];
  fill(district);
  cSel.addEventListener('change', () => fill(''));
  const api = {
    get value() { return { city: cSel.value, district: dSel.value }; },
  };
  host.regionApi = api;
  return api;
}
