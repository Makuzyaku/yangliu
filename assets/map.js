// 風格化方塊地圖：每個行政區是一塊粗黑框方塊，大致依地理位置排列。
// 點亮規則：該區已登陸 0 間＝米白、1–2 間＝水藍、3 間以上＝洋流橘紅。
// 日後擴充縣市時，在 TILE_LAYOUTS 加一組 { d: 行政區, c: 欄, r: 列 } 即可。

import { esc, shortDistrict } from './util.js';

export const TILE_LAYOUTS = {
  台北市: {
    cols: 5,
    rows: 4,
    tiles: [
      { d: '北投區', c: 1, r: 0 }, { d: '士林區', c: 2, r: 0 }, { d: '內湖區', c: 3, r: 0 },
      { d: '大同區', c: 1, r: 1 }, { d: '中山區', c: 2, r: 1 }, { d: '松山區', c: 3, r: 1 }, { d: '南港區', c: 4, r: 1 },
      { d: '萬華區', c: 0, r: 2 }, { d: '中正區', c: 1, r: 2 }, { d: '大安區', c: 2, r: 2 }, { d: '信義區', c: 3, r: 2 },
      { d: '文山區', c: 2, r: 3 },
    ],
  },
};

export const TILE = 64;
export const STEP = 74;
export const PAD = 6;

export const litLevel = (n) => (n >= 3 ? 2 : n >= 1 ? 1 : 0);

// stats: { [district]: { landed, total } }
export function tileMapSVG(city, stats, selected = '', interactive = true) {
  const layout = TILE_LAYOUTS[city];
  if (!layout) return '';
  const w = PAD * 2 + layout.cols * STEP;
  const h = PAD * 2 + layout.rows * STEP;
  const tiles = layout.tiles.map(({ d, c, r }) => {
    const x = PAD + c * STEP;
    const y = PAD + r * STEP;
    const st = stats[d] || { landed: 0, total: 0 };
    const lv = litLevel(st.landed);
    const sel = selected === d;
    const attrs = interactive
      ? `role="button" tabindex="0" data-district="${esc(d)}" aria-pressed="${sel}" aria-label="${esc(d)}，已登陸 ${st.landed} 間，共 ${st.total} 間"`
      : `aria-hidden="true"`;
    return `<g class="tile lv${lv}${sel ? ' sel' : ''}" ${attrs}>
      <rect class="t-shadow" x="${x + 4}" y="${y + 4}" width="${TILE}" height="${TILE}" rx="6"/>
      <rect class="t-main" x="${x}" y="${y}" width="${TILE}" height="${TILE}" rx="6"/>
      <text class="t-name" x="${x + TILE / 2}" y="${y + 29}" text-anchor="middle">${esc(shortDistrict(d))}</text>
      <text class="t-count" x="${x + TILE / 2}" y="${y + 50}" text-anchor="middle">${st.landed}/${st.total}</text>
      ${sel ? `<text class="t-anchor" x="${x + TILE - 8}" y="${y + 14}" text-anchor="middle">⚓</text>` : ''}
    </g>`;
  }).join('');
  return `<svg class="tile-map" viewBox="0 0 ${w} ${h}" role="${interactive ? 'group' : 'img'}" aria-label="${esc(city)}行政區地圖">${tiles}</svg>`;
}

// 掛上點擊與鍵盤事件
export function bindTileMap(container, onPick) {
  const handler = (e) => {
    const g = e.target.closest('[data-district]');
    if (!g) return;
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onPick(g.dataset.district);
  };
  container.addEventListener('click', handler);
  container.addEventListener('keydown', handler);
}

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
