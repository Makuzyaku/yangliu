// 管理員後台背景：全系列原創飄帶，多排交錯、緩慢流動的背景牆
//
// * 固定在最底層（position: fixed; pointer-events: none），不影響後台操作。
// * 飄帶先用 canvas 畫成圖片再排進軌道，捲動時只是在移動圖片，手機也很順。
// * 沿用 v8 跑馬燈的安全寫法：每排由多組等寬的 .track-inner 各自位移 -100%，
//   每一組換算成實體像素都控制在 iOS 合成層上限以內，避免卡住或出現空白。
// * 尊重系統的「減少動態效果」設定（共用 style.css 的 prefers-reduced-motion 規則）。
// * 「🎀 飄帶背景」開關存在 localStorage；「👀 純欣賞」會暫時收起前景面板。

import { RIBBON_STYLES, RW, RH, ribbonImage, ribbonTexts } from './ribbons.js';

const KEY = 'yangliu:adminRibbonBg';
const PLACES = ['大安', '鹿港', '美濃', '九份', '安平', '淡水', '羅東', '旗津', '池上', '北投', '鳳林', '東港'];
const RIB_W = 56;                       // 背景飄帶寬（CSS px）
const RIB_H = Math.round((RIB_W * RH) / RW);
const GAP = 16;
const MAX_LAYER_PX = 3600;              // 單一合成層的實體像素寬度上限（iOS 為 4096）

let layer = null;
let images = null;

const isOn = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
const save = (on) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* 無痕模式等情況忽略 */ } };

function makeImages() {
  if (images) return images;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  images = RIBBON_STYLES.map((_, i) => ribbonImage(i, PLACES[i % PLACES.length], 3 + ((i * 5) % 9), RIB_W, dpr));
  return images;
}

function ribbonNode(src) {
  const img = document.createElement('img');
  img.src = src;
  img.alt = '';
  img.width = RIB_W;
  img.height = RIB_H;
  img.decoding = 'async';
  img.draggable = false;
  return img;
}

// 一排：一個單位 = 全系列飄帶各一條（每排起點錯開）。
// 兩組就能蓋滿時用兩組；一組換算成實體像素太寬時，改成每組只放一個單位、用更多組。
function buildRow(row, rowIndex, needW) {
  const imgs = makeImages();
  const n = imgs.length;
  const unitW = n * (RIB_W + GAP);
  const dpr = window.devicePixelRatio || 1;
  let reps = Math.max(1, Math.ceil((needW + 1) / unitW));
  let groups = 2;
  if (reps * unitW * dpr > MAX_LAYER_PX) {
    reps = 1;
    groups = Math.ceil((needW + 1) / unitW) + 1;
  }
  const track = document.createElement('div');
  track.className = 'track rb-row-track';
  for (let g = 0; g < groups; g += 1) {
    const inner = document.createElement('div');
    inner.className = 'track-inner';
    for (let k = 0; k < n * reps; k += 1) inner.appendChild(ribbonNode(imgs[(k + rowIndex * 3) % n]));
    track.appendChild(inner);
  }
  // 每排 40～60 秒走完一個單位，各排速度略有差異
  const secs = 40 + (rowIndex % 3) * 10;
  track.style.setProperty('--marquee-dur', `${(reps * secs).toFixed(1)}s`);
  row.appendChild(track);
  requestAnimationFrame(() => track.classList.add('marquee-ready'));
}

function build() {
  destroy();
  layer = document.createElement('div');
  layer.className = 'rb-bg';
  layer.setAttribute('aria-hidden', 'true');
  const tilt = document.createElement('div');
  tilt.className = 'rb-bg-tilt';
  layer.appendChild(tilt);
  // 微斜角排列：容器放大，確保旋轉後四角仍被蓋滿
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const needW = Math.ceil(Math.hypot(vw, vh) * 1.05);
  const rows = Math.ceil((Math.hypot(vw, vh) * 1.05) / (RIB_H + 22));
  tilt.style.width = `${needW}px`;
  tilt.style.height = `${needW}px`;
  for (let r = 0; r < rows; r += 1) {
    const row = document.createElement('div');
    row.className = `rb-row${r % 2 ? ' rev' : ''}`;
    tilt.appendChild(row);
    buildRow(row, r, needW);
  }
  document.body.prepend(layer);
  document.body.classList.add('has-rb-bg');
}

function destroy() {
  layer?.remove();
  layer = null;
  document.body.classList.remove('has-rb-bg');
}

function syncButtons() {
  const on = isOn();
  const bgBtn = document.getElementById('rbBgBtn');
  const viewBtn = document.getElementById('rbViewBtn');
  if (bgBtn) {
    bgBtn.setAttribute('aria-pressed', String(on));
    bgBtn.classList.toggle('on', on);
    bgBtn.textContent = on ? '🎀 飄帶：開' : '🎀 飄帶：關';
  }
  if (viewBtn) viewBtn.hidden = !on;
}

function setView(on) {
  document.body.classList.toggle('rb-view', on);
  let exit = document.getElementById('rbExitView');
  if (on && !exit) {
    exit = document.createElement('button');
    exit.id = 'rbExitView';
    exit.type = 'button';
    exit.className = 'btn primary rb-exit';
    exit.textContent = '↩︎ 返回後台';
    exit.onclick = () => setView(false);
    document.body.appendChild(exit);
    exit.focus();
  } else if (!on && exit) {
    exit.remove();
    document.getElementById('rbViewBtn')?.focus();
  }
}

let started = false;
export function initRibbonBackground() {
  const go = () => { if (isOn()) build(); syncButtons(); };
  // 等網路字型（含名牌用的明體）載入後再畫飄帶，圖片上的字才會是正確字型
  const text = PLACES.join('') + ribbonTexts();
  const loads = document.fonts?.load
    ? Promise.all(['900 16px "Noto Serif TC"', '700 16px "Noto Serif TC"', '900 16px "Noto Sans TC"'].map((f) => document.fonts.load(f, text).catch(() => null)))
    : Promise.resolve();
  loads.then(() => document.fonts?.ready).then(go, go);
  if (started) return;
  started = true;
  document.getElementById('rbBgBtn')?.addEventListener('click', () => {
    const on = !isOn();
    save(on);
    if (on) build(); else { setView(false); destroy(); }
    syncButtons();
  });
  document.getElementById('rbViewBtn')?.addEventListener('click', () => setView(!document.body.classList.contains('rb-view')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('rb-view')) setView(false); });
  let t;
  let lastW = window.innerWidth;
  window.addEventListener('resize', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (!layer || Math.abs(window.innerWidth - lastW) < 40) return;
      lastW = window.innerWidth;
      build();
    }, 250);
  });
}
