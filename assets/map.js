// 風格化方塊地圖（雙層）
// 第一層：全台 22 縣市方塊（依地理位置大致排列），顯示上架店家數，0 間的縣市以虛線淡色呈現「待開荒」。
// 第二層：點選縣市後展開行政區方塊。22 縣市都依實際地理方位排位（見 district-layouts.js）。
// 行政區多的縣市（例如高雄 38 區）在手機上維持好點的方塊大小，可左右滑動。
// 點亮規則：已登陸 0 間＝米白、1–2 間＝水藍、3 間以上＝洋流橘紅。

import { esc, shortDistrict } from './util.js';
import { districtsOf } from './taiwan-districts.js';
import { DISTRICT_LAYOUTS } from './district-layouts.js';

export const TILE = 64;
export const STEP = 74;
export const PAD = 6;

// 全台縣市方塊（欄 c、列 r）
export const COUNTY_LAYOUT = {
  cols: 5,
  rows: 9,
  tiles: [
    { key: '連江縣', c: 0, r: 0 }, { key: '台北市', c: 3, r: 0 }, { key: '基隆市', c: 4, r: 0 },
    { key: '桃園市', c: 2, r: 1 }, { key: '新北市', c: 3, r: 1 },
    { key: '新竹市', c: 1, r: 2 }, { key: '新竹縣', c: 2, r: 2 }, { key: '宜蘭縣', c: 3, r: 2 },
    { key: '金門縣', c: 0, r: 3 }, { key: '苗栗縣', c: 1, r: 3 }, { key: '台中市', c: 2, r: 3 },
    { key: '彰化縣', c: 1, r: 4 }, { key: '南投縣', c: 2, r: 4 }, { key: '花蓮縣', c: 3, r: 4 },
    { key: '雲林縣', c: 1, r: 5 },
    { key: '澎湖縣', c: 0, r: 6 }, { key: '嘉義縣', c: 1, r: 6 }, { key: '嘉義市', c: 2, r: 6 }, { key: '台東縣', c: 3, r: 6 },
    { key: '台南市', c: 1, r: 7 }, { key: '高雄市', c: 2, r: 7 },
    { key: '屏東縣', c: 2, r: 8 },
  ],
};

const cache = {};

// 取得某縣市的行政區版面；資料裡出現清單以外的縣市時，才自動排成方格
export function layoutFor(city) {
  if (DISTRICT_LAYOUTS[city]) return DISTRICT_LAYOUTS[city];
  if (cache[city]) return cache[city];
  const ds = districtsOf(city);
  if (!ds.length) return null;
  const cols = ds.length <= 3 ? ds.length : ds.length <= 12 ? 4 : 5;
  cache[city] = {
    cols,
    rows: Math.ceil(ds.length / cols),
    tiles: ds.map((key, i) => ({ key, c: i % cols, r: Math.floor(i / cols) })),
  };
  return cache[city];
}

export const districtList = (city) => layoutFor(city)?.tiles.map((t) => t.key) || [];

export const litLevel = (n) => (n >= 3 ? 2 : n >= 1 ? 1 : 0);

// 通用方塊地圖
// stats：{ [key]: { landed, total } }；mode：'county' 顯示「N 間」，'district' 顯示「已登陸/總數」
export function tileMapSVG(layout, stats, { selected = '', interactive = true, mode = 'district', label = '地圖' } = {}) {
  if (!layout) return '';
  const w = PAD * 2 + layout.cols * STEP;
  const h = PAD * 2 + layout.rows * STEP;
  const tiles = layout.tiles.map(({ key, c, r }) => {
    const x = PAD + c * STEP;
    const y = PAD + r * STEP;
    const st = stats[key] || { landed: 0, total: 0 };
    const lv = litLevel(st.landed);
    const sel = selected === key;
    const name = mode === 'county' ? key : shortDistrict(key);
    const size = Array.from(name).length >= 3 ? 15 : 18;
    const sub = mode === 'county' ? `${st.total} 間` : `${st.landed}/${st.total}`;
    const desc = mode === 'county'
      ? `${key}，${st.total} 間店，已登陸 ${st.landed} 間`
      : `${key}，已登陸 ${st.landed} 間，共 ${st.total} 間`;
    const attrs = interactive
      ? `role="button" tabindex="0" data-pick="${esc(key)}" aria-pressed="${sel}" aria-label="${esc(desc)}"`
      : 'aria-hidden="true"';
    const conquered = mode === 'county' && st.landed > 0;
    return `<g class="tile lv${lv}${sel ? ' sel' : ''}${st.total ? '' : ' empty'}${conquered ? ' conquered' : ''}" ${attrs}>
      <rect class="t-shadow" x="${x + 4}" y="${y + 4}" width="${TILE}" height="${TILE}" rx="6"/>
      <rect class="t-main" x="${x}" y="${y}" width="${TILE}" height="${TILE}" rx="6"/>
      <text class="t-name" x="${x + TILE / 2}" y="${y + 29}" text-anchor="middle" font-size="${size}">${esc(name)}</text>
      <text class="t-count" x="${x + TILE / 2}" y="${y + 50}" text-anchor="middle">${sub}</text>
      ${sel ? `<text class="t-anchor" x="${x + TILE - 8}" y="${y + 14}" text-anchor="middle">⚓</text>` : ''}
      ${conquered ? `<text class="t-flag" x="${x + 9}" y="${y + 15}" text-anchor="middle">🚩</text>` : ''}
    </g>`;
  }).join('');
  // 寬度：理想是 1:1（方塊 64px），容器太窄時最小縮到 72%（方塊約 46px），再窄就改成左右滑動
  const svg = `<svg class="tile-map ${mode}" viewBox="0 0 ${w} ${h}" style="width:${w}px;min-width:${Math.round(w * 0.72)}px" role="${interactive ? 'group' : 'img'}" aria-label="${esc(label)}">${tiles}</svg>`;
  const wide = layout.cols >= 6;
  return `<div class="tile-scroll${wide ? ' wide' : ''}">${svg}</div>${wide ? '<p class="scroll-hint mono small">← 方塊較多，可左右滑動 →</p>' : ''}`;
}

// 掛上點擊與鍵盤事件
export function bindTileMap(container, onPick) {
  const handler = (e) => {
    const g = e.target.closest('[data-pick]');
    if (!g || !container.contains(g)) return;
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onPick(g.dataset.pick);
  };
  container.addEventListener('click', handler);
  container.addEventListener('keydown', handler);
}

// 某縣市各行政區的登陸／總數
export function districtStats(shops, store, city) {
  const out = {};
  for (const s of shops) {
    if (s.city !== city) continue;
    const st = (out[s.district] ||= { landed: 0, total: 0 });
    st.total++;
    if (store.isVisited(s.id)) st.landed++;
  }
  return out;
}

// 全台探索進度：有登陸紀錄的縣市數
export const conqueredCount = (stats) => Object.values(stats).filter((st) => st.landed > 0).length;

// 各縣市的登陸／總數
export function countyStats(shops, store) {
  const out = {};
  for (const s of shops) {
    if (s.online || s.city === '線上店家') continue; // 線上店家不算縣市
    const st = (out[s.city] ||= { landed: 0, total: 0 });
    st.total++;
    if (store.isVisited(s.id)) st.landed++;
  }
  return out;
}
