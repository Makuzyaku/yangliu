// 介面字體大小：精簡／標準／放大／特大
//
// 設定存在 localStorage（yangliu_font_scale），頁面 <head> 裡的極短 inline script
// 會在 CSS 套用前先掛上 data-font-scale，重新整理時不會閃爍跳動。
// 跑馬燈、飄帶、下載圖卡都使用固定像素，不受這個設定影響。

export const FONT_SCALE_KEY = 'yangliu_font_scale';
const LEVELS = [
  { id: 'sm', name: '精簡', desc: '約 88%・一次看更多店家', sample: .82 },
  { id: 'md', name: '標準', desc: '100%（預設）', sample: 1 },
  { id: 'lg', name: '放大', desc: '約 115%', sample: 1.15 },
  { id: 'xl', name: '特大', desc: '約 130%', sample: 1.3 },
];

export function currentFontScale() {
  const v = document.documentElement.dataset.fontScale;
  return LEVELS.some((l) => l.id === v) ? v : 'md';
}

export function applyFontScale(id) {
  const lv = LEVELS.find((l) => l.id === id) ? id : 'md';
  if (lv === 'md') delete document.documentElement.dataset.fontScale;
  else document.documentElement.dataset.fontScale = lv;
  try {
    if (lv === 'md') localStorage.removeItem(FONT_SCALE_KEY);
    else localStorage.setItem(FONT_SCALE_KEY, lv);
  } catch { /* 無痕模式等情況：只套用到這次瀏覽 */ }
  window.dispatchEvent(new CustomEvent('fontscalechange', { detail: lv }));
}

// 在 button 旁邊掛上 4 段選單；button 需包在 .fs-wrap 裡
export function initFontScale(button, { onChange } = {}) {
  if (!button || button.dataset.fsReady) return;
  button.dataset.fsReady = '1';
  const wrap = button.closest('.fs-wrap') || button.parentElement;
  const menu = document.createElement('div');
  menu.className = 'fs-menu';
  menu.id = `${button.id || 'fs'}-menu`;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '介面字體大小');
  menu.hidden = true;
  menu.innerHTML = LEVELS.map((l) => `<button type="button" role="menuitemradio" data-fs="${l.id}">
      <span>${l.name}<small>${l.desc}</small></span><span class="fs-sample" style="font-size:${l.sample}rem" aria-hidden="true">Aa</span>
    </button>`).join('');
  wrap.appendChild(menu);
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-controls', menu.id);
  button.setAttribute('aria-expanded', 'false');

  const items = [...menu.querySelectorAll('[data-fs]')];
  const sync = () => {
    const cur = currentFontScale();
    items.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.fs === cur)));
    const lv = LEVELS.find((l) => l.id === cur);
    button.title = `介面字體大小：${lv.name}`;
    button.setAttribute('aria-label', `介面字體大小，目前為${lv.name}`);
  };
  const close = (focusBtn) => {
    if (menu.hidden) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focusBtn) button.focus();
  };
  const open = () => {
    sync();
    menu.hidden = false;
    // 選單貼齊按鈕，但不超出畫面左右（大字級時標題列換行、按鈕可能在左側）
    menu.style.left = ''; menu.style.right = '0px';
    const r = menu.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    if (r.left < 8) { menu.style.right = 'auto'; menu.style.left = '0px'; }
    const r2 = menu.getBoundingClientRect();
    if (r2.right > vw - 8) menu.style.left = `${Math.max(8 - wrap.getBoundingClientRect().left, vw - 8 - r2.width - wrap.getBoundingClientRect().left)}px`;
    button.setAttribute('aria-expanded', 'true');
    (items.find((b) => b.getAttribute('aria-checked') === 'true') || items[0]).focus();
  };
  button.addEventListener('click', () => (menu.hidden ? open() : close(true)));
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fs]');
    if (!b) return;
    applyFontScale(b.dataset.fs);
    sync();
    close(true);
    onChange?.(b.dataset.fs);
  });
  menu.addEventListener('keydown', (e) => {
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'Tab') close(false);
  });
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(false); });
  sync();
}
