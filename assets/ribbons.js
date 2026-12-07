// 洋流飄帶：5 款設計、解鎖規則、飄帶牆畫面
// 同一份「圖形規格」同時輸出成 SVG（飄帶牆）與 Canvas（飄帶證），兩邊長得一模一樣。

import { esc, shortDistrict } from './util.js';
import { tileMapSVG, bindTileMap, districtStats, countyStats, layoutFor, districtList, COUNTY_LAYOUT, conqueredCount } from './map.js';

export const UNLOCK_AT = 3;
export const RW = 90;   // 飄帶寬（單位座標）
export const RH = 300;  // 飄帶高

const INK = '#141414';
const PAPER = '#F7F4EC';
const OUTLINE = `M0 0 H${RW} V${RH} L${RW / 2} ${RH - 30} L0 ${RH} Z`;

export const RIBBON_STYLES = [
  { key: 'taiuan', name: '橘黑 TÂI-UÂN 款' },
  { key: 'kuroshio', name: '深藍金線航海款' },
  { key: 'wave', name: '水藍波紋款' },
  { key: 'hoya', name: '復古虎爺紅白款' },
  { key: 'kaishin', name: '戒慎恐懼款' },
  { key: 'ticket', name: '復古車票款' },
  { key: 'stamp', name: '日系印章款' },
  { key: 'neon', name: '霓虹夜市款' },
  { key: 'chart', name: '手繪航海圖款' },
];

function vertical(text, color, y0 = 58, step = 36, size = 30) {
  return Array.from(text).map((ch, i) => ({ t: 'text', x: RW / 2, y: y0 + i * step, s: ch, size, fill: color, font: 'cjk' }));
}

// 回傳一組基本圖形（座標以 90×300 為基準）
export function ribbonShapes(styleIndex, district, count) {
  const k = RIBBON_STYLES[styleIndex % RIBBON_STYLES.length].key;
  const S = [];
  const edge = (color, w = 3) => {
    S.push({ t: 'line', x1: 9, y1: 8, x2: 9, y2: 262, stroke: color, sw: w });
    S.push({ t: 'line', x1: RW - 9, y1: 8, x2: RW - 9, y2: 262, stroke: color, sw: w });
  };

  if (k === 'taiuan') {
    S.push({ t: 'path', d: OUTLINE, fill: '#E84A27' });
    for (const y of [26, 34]) S.push({ t: 'line', x1: 0, y1: y, x2: RW, y2: y, stroke: '#FFFFFF', sw: 3 });
    edge(INK, 4);
    S.push({ t: 'text', x: RW / 2, y: 112, s: 'TÂI-UÂN', size: 26, fill: INK, font: 'mono', rotate: true });
  } else if (k === 'kuroshio') {
    S.push({ t: 'path', d: OUTLINE, fill: '#0D1F3C' });
    edge('#E5B95C', 2);
    S.push({ t: 'line', x1: 14, y1: 8, x2: 14, y2: 258, stroke: '#E5B95C', sw: 1 });
    S.push({ t: 'line', x1: RW - 14, y1: 8, x2: RW - 14, y2: 258, stroke: '#E5B95C', sw: 1 });
    for (const [x, y, r] of [[24, 20, 2], [66, 36, 1.5], [30, 182, 1.5], [62, 170, 2], [70, 100, 1.2], [20, 120, 1.2]]) {
      S.push({ t: 'circle', x, y, r, fill: '#E5B95C' });
    }
    S.push(...vertical('黑潮航海', '#E5B95C'));
  } else if (k === 'wave') {
    S.push({ t: 'path', d: OUTLINE, fill: '#7EC8E3' });
    for (const y of [22, 182]) {
      S.push({ t: 'path', d: `M4 ${y} Q16 ${y - 8} 27 ${y} T50 ${y} T73 ${y} T96 ${y}`, stroke: '#FFFFFF', sw: 3, fill: 'none' });
    }
    edge('#0D1F3C', 3);
    S.push(...vertical('順流而行', '#0D1F3C'));
  } else if (k === 'hoya') {
    S.push({ t: 'path', d: OUTLINE, fill: '#FFFFFF' });
    for (const x of [0, 30, 60]) S.push({ t: 'rect', x, y: 0, w: 15, h: 262, fill: '#D7261E' });
    S.push({ t: 'rect', x: 22, y: 30, w: 46, h: 150, fill: '#FFFFFF', stroke: '#D7261E', sw: 3 });
    S.push(...vertical('虎爺保庇', '#D7261E', 58, 36, 28));
  } else if (k === 'kaishin') {
    S.push({ t: 'path', d: OUTLINE, fill: PAPER });
    edge('#E11D1D', 5);
    S.push({ t: 'text', x: RW / 2, y: 22, s: '⚠', size: 16, fill: '#E11D1D', font: 'cjk' });
    S.push(...vertical('戒慎恐懼', '#E11D1D'));
  } else if (k === 'ticket') {
    // 復古車票：米黃票紙、咖啡色字、虛線撕線、紅色圓章
    S.push({ t: 'path', d: OUTLINE, fill: '#EDE3C7' });
    edge('#3B2A1A', 2);
    S.push({ t: 'line', x1: 4, y1: 44, x2: RW - 4, y2: 44, stroke: '#3B2A1A', sw: 2, dash: [5, 4] });
    S.push({ t: 'text', x: RW / 2, y: 26, s: 'No.07', size: 13, fill: '#3B2A1A', font: 'mono' });
    S.push(...vertical('登陸車票', '#3B2A1A', 70, 30, 24));
    S.push({ t: 'circle', x: 62, y: 170, r: 15, fill: 'none', stroke: '#B8322A', sw: 3 });
    S.push({ t: 'text', x: 62, y: 171, s: '準', size: 14, fill: '#B8322A', font: 'cjk' });
  } else if (k === 'stamp') {
    // 日系印章：留白、細黑線、朱紅方印
    S.push({ t: 'path', d: OUTLINE, fill: '#FAFAF6' });
    edge('#222222', 1);
    S.push({ t: 'rect', x: 20, y: 22, w: 50, h: 76, fill: '#D9452B' });
    S.push(...vertical('登陸', '#FAFAF6', 44, 32, 26));
    S.push(...vertical('一期一會', '#222222', 116, 20, 15));
  } else if (k === 'neon') {
    // 霓虹夜市：深紫底、粉紅＋青色雙框、黃色字
    S.push({ t: 'path', d: OUTLINE, fill: '#120B26' });
    edge('#FF4FD8', 3);
    S.push({ t: 'line', x1: 15, y1: 8, x2: 15, y2: 258, stroke: '#3EF2FF', sw: 2 });
    S.push({ t: 'line', x1: RW - 15, y1: 8, x2: RW - 15, y2: 258, stroke: '#3EF2FF', sw: 2 });
    S.push(...vertical('霓虹夜市', '#FFE45C'));
    for (const [x, y] of [[26, 20], [64, 20], [45, 184]]) S.push({ t: 'circle', x, y, r: 3, fill: '#FF4FD8' });
  } else {
    // 手繪航海圖：羊皮紙、褐色虛線、羅盤
    S.push({ t: 'path', d: OUTLINE, fill: '#F1E3C4' });
    edge('#5A3E1B', 2);
    S.push({ t: 'circle', x: RW / 2, y: 36, r: 18, fill: 'none', stroke: '#5A3E1B', sw: 2 });
    S.push({ t: 'path', d: `M${RW / 2} 16 L${RW / 2 + 5} 36 L${RW / 2} 56 L${RW / 2 - 5} 36 Z`, fill: '#9C3B1E' });
    S.push({ t: 'line', x1: 22, y1: 36, x2: 68, y2: 36, stroke: '#5A3E1B', sw: 1 });
    S.push(...vertical('順風航行', '#5A3E1B', 80, 30, 24));
    S.push({ t: 'path', d: 'M14 188 Q30 178 45 188 T76 188', fill: 'none', stroke: '#2E5E6E', sw: 2, dash: [4, 3] });
  }

  // 行政區名牌
  S.push({ t: 'rect', x: 14, y: 196, w: 62, h: 42, fill: PAPER, stroke: INK, sw: 2 });
  S.push({ t: 'text', x: RW / 2, y: 224, s: shortDistrict(district), size: 19, fill: INK, font: 'cjk' });
  const countColor = { kuroshio: '#E5B95C', neon: '#3EF2FF' }[k] || INK;
  S.push({ t: 'text', x: RW / 2, y: 258, s: `⚓×${count}`, size: 12, fill: countColor, font: 'mono' });
  S.push({ t: 'path', d: OUTLINE, fill: 'none', stroke: INK, sw: 2 });
  return S;
}

export function ribbonSVG(styleIndex, district, count) {
  const parts = ribbonShapes(styleIndex, district, count).map((p) => {
    const dash = p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : '';
    if (p.t === 'path') return `<path d="${p.d}" fill="${p.fill || 'none'}" ${p.stroke ? `stroke="${p.stroke}" stroke-width="${p.sw}"${dash}` : ''}/>`;
    if (p.t === 'rect') return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${p.fill}" ${p.stroke ? `stroke="${p.stroke}" stroke-width="${p.sw}"` : ''}/>`;
    if (p.t === 'line') return `<line x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}" stroke="${p.stroke}" stroke-width="${p.sw}"${dash}/>`;
    if (p.t === 'circle') return `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="${p.fill}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.sw}"` : ''}/>`;
    const cls = p.font === 'mono' ? 'rb-mono' : 'rb-cjk';
    const rot = p.rotate ? ` transform="rotate(90 ${p.x} ${p.y})"` : '';
    return `<text class="${cls}" x="${p.x}" y="${p.y}" font-size="${p.size}" fill="${p.fill}" text-anchor="middle" dominant-baseline="middle"${rot}>${esc(p.s)}</text>`;
  }).join('');
  return `<svg class="ribbon" viewBox="0 0 ${RW} ${RH}" role="img" aria-label="${esc(district)}洋流飄帶">${parts}</svg>`;
}

export const CANVAS_FONTS = {
  cjk: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif',
  mono: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
};

// 在 Canvas 上畫同一條飄帶
export function drawRibbon(ctx, styleIndex, district, count, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  for (const p of ribbonShapes(styleIndex, district, count)) {
    ctx.setLineDash(p.dash || []);
    if (p.t === 'path') {
      const path = new Path2D(p.d);
      if (p.fill && p.fill !== 'none') { ctx.fillStyle = p.fill; ctx.fill(path); }
      if (p.stroke) { ctx.strokeStyle = p.stroke; ctx.lineWidth = p.sw; ctx.stroke(path); }
    } else if (p.t === 'rect') {
      ctx.fillStyle = p.fill;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      if (p.stroke) { ctx.strokeStyle = p.stroke; ctx.lineWidth = p.sw; ctx.strokeRect(p.x, p.y, p.w, p.h); }
    } else if (p.t === 'line') {
      ctx.strokeStyle = p.stroke;
      ctx.lineWidth = p.sw;
      ctx.beginPath();
      ctx.moveTo(p.x1, p.y1);
      ctx.lineTo(p.x2, p.y2);
      ctx.stroke();
    } else if (p.t === 'circle') {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      if (p.fill && p.fill !== 'none') { ctx.fillStyle = p.fill; ctx.fill(); }
      if (p.stroke) { ctx.strokeStyle = p.stroke; ctx.lineWidth = p.sw; ctx.stroke(); }
    } else {
      ctx.save();
      ctx.fillStyle = p.fill;
      ctx.font = `${p.font === 'mono' ? 700 : 900} ${p.size}px ${CANVAS_FONTS[p.font]}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.translate(p.x, p.y);
      if (p.rotate) ctx.rotate(Math.PI / 2);
      ctx.fillText(p.s, 0, 0);
      ctx.restore();
    }
  }
  ctx.setLineDash([]);
  ctx.restore();
}

// 解鎖清單：依「第 3 間登陸的時間」排序，款式依解鎖順序輪替
export function computeUnlocks(shops, store) {
  const groups = {};
  for (const s of shops) {
    const v = store.getVisit(s.id);
    if (!v) continue;
    const key = `${s.city}|${s.district}`;
    (groups[key] ||= { city: s.city, district: s.district, times: [] }).times.push(v.ts);
  }
  const all = Object.values(groups).map((g) => {
    g.times.sort((a, b) => a - b);
    return { city: g.city, district: g.district, count: g.times.length, unlockedAt: g.times[UNLOCK_AT - 1] ?? null };
  });
  const unlocked = all.filter((g) => g.count >= UNLOCK_AT).sort((a, b) => a.unlockedAt - b.unlockedAt);
  unlocked.forEach((g, i) => { g.style = i % RIBBON_STYLES.length; });
  return { all, unlocked };
}

// ---------- 飄帶牆畫面 ----------

export function renderWall(el, ctx) {
  const { shops, store } = ctx;
  const city = ctx.city();
  const idSet = new Set(shops().map((s) => s.id));
  const landedIds = store.visitedIds().filter((id) => idSet.has(id));
  const { all, unlocked } = computeUnlocks(shops(), store);
  const stats = districtStats(shops(), store, city);
  const districts = districtList(city).length ? districtList(city) : Object.keys(stats);
  const lit = districts.filter((d) => (stats[d]?.landed || 0) > 0).length;
  const total = shops().length;
  const favCount = store.favIds().filter((id) => idSet.has(id)).length;
  const badges = ctx.badges();

  // 行政區少（例如台北 12 區）就全部列出當目標；行政區多的縣市只列出有登陸紀錄的區
  const ribbonDistricts = districts.length <= 12 ? districts : districts.filter((d) => (stats[d]?.landed || 0) > 0);
  const ribbonItems = ribbonDistricts.map((d) => {
    const u = unlocked.find((g) => g.city === city && g.district === d);
    const n = all.find((g) => g.city === city && g.district === d)?.count || 0;
    if (u) {
      return `<figure class="ribbon-item">${ribbonSVG(u.style, d, u.count)}
        <figcaption>${esc(d)}<br><span class="mono">${esc(RIBBON_STYLES[u.style].name)}</span></figcaption></figure>`;
    }
    return `<figure class="ribbon-item locked" aria-label="${esc(d)} 尚未解鎖">
      <div class="ribbon-ghost"><span>${esc(shortDistrict(d))}</span><b class="mono">${n}/${UNLOCK_AT}</b></div>
      <figcaption>${esc(d)}<br><span class="mono">再 ${UNLOCK_AT - n} 間解鎖</span></figcaption></figure>`;
  }).join('');
  const otherCity = unlocked.filter((g) => g.city !== city).map((g) => `<figure class="ribbon-item">${ribbonSVG(g.style, g.district, g.count)}
    <figcaption>${esc(g.city)}${esc(g.district)}</figcaption></figure>`).join('');

  const byId = new Map(shops().map((s) => [s.id, s]));
  const landedList = landedIds
    .map((id) => ({ s: byId.get(id), v: store.getVisit(id) }))
    .sort((a, b) => b.v.ts - a.v.ts)
    .map(({ s, v }) => `<li class="landed-row">
      <div><b>${esc(s.name)}</b><span class="mono muted"> ${esc(s.district)}・${new Date(v.ts).toLocaleDateString('zh-TW')}</span>
      ${v.memo ? `<p class="memo">📝 ${esc(v.memo)}</p>` : ''}</div>
      <button class="btn small ghost" data-act="visit" data-id="${esc(s.id)}">✏️ 備忘</button></li>`).join('');

  el.innerHTML = `
  <section class="panel">
    <h2 class="h2">我的航海紀錄</h2>
    <div class="stats">
      <div class="stat"><b class="mono">${landedIds.length}<small>/${total}</small></b><span>已登陸 ⚓️</span></div>
      <div class="stat"><b class="mono">${lit}<small>/${districts.length}</small></b><span>點亮的區</span></div>
      <div class="stat"><b class="mono">${unlocked.length}</b><span>洋流飄帶</span></div>
      <div class="stat"><b class="mono">${favCount}</b><span>收入航圖 🧭</span></div>
    </div>
    ${layoutFor(city) ? `<h3 class="h3">${esc(city)}點亮地圖</h3>
      <div class="map-box" id="wallMap">${tileMapSVG(layoutFor(city), stats, { label: `${city}點亮地圖` })}</div>` : ''}
    <h3 class="h3">全台點亮地圖・探索進度 ${conqueredCount(countyStats(shops(), store))} / ${COUNTY_LAYOUT.tiles.length} 縣市</h3>
    <div class="map-box" id="wallCounty">${tileMapSVG(COUNTY_LAYOUT, countyStats(shops(), store), { mode: 'county', label: '全台點亮地圖' })}</div>
    <p class="hint">點地圖上的方塊，直接去探索那裡的店。</p>
  </section>
  <section class="panel">
    <h2 class="h2">我的飄帶牆</h2>
    <p class="hint">同一區登陸滿 ${UNLOCK_AT} 間，就能解鎖一條專屬洋流飄帶。${ribbonDistricts.length < districts.length ? `（${esc(city)}只列出已有登陸紀錄的區）` : ''}</p>
    <div class="rope">${ribbonItems}${otherCity}</div>
    <div class="btn-row">
      <button class="btn primary" id="certBtn">🎫 匯出洋流飄帶證</button>
      <button class="btn" id="exportBtn">⬇️ 匯出紀錄</button>
      <button class="btn" id="importBtn">⬆️ 匯入紀錄</button>
      <input type="file" id="importFile" accept="application/json,.json" hidden>
    </div>
    <p class="hint">未登入時，紀錄只存在這台裝置；從頁首右上角登入後，會自動備份到雲端並跨裝置同步。</p>
  </section>
  <section class="panel">
    <h2 class="h2">探索成就勳章</h2>
    <p class="hint">已解鎖 ${badges.filter((b) => b.unlocked).length} / ${badges.length} 枚。匯出「洋流飄帶證」或打卡貼紙時，可以選擇印上。</p>
    <ul class="badge-grid">${badges.map((b) => `<li class="badge-item${b.unlocked ? ' on' : ''}" title="${esc(b.desc)}">
      <span class="badge-emoji" aria-hidden="true">${b.unlocked ? b.emoji : '🔒'}</span>
      <b>${esc(b.name)}</b>
      <small>${esc(b.desc)}</small>
      ${b.unlocked ? '<span class="mono small ok">已解鎖</span>' : `<span class="badge-bar" role="progressbar" aria-valuenow="${b.cur}" aria-valuemax="${b.target}"><i style="width:${Math.round((b.cur / b.target) * 100)}%"></i></span><span class="mono small muted">${b.cur} / ${b.target}</span>`}
    </li>`).join('')}</ul>
  </section>
  <section class="panel">
    <h2 class="h2">我的口袋名單</h2>
    <p class="hint">已收入航圖 ${favCount} 間。分享連結給朋友，他們打開就能看到清單，也能一鍵加入自己的收藏。</p>
    <div class="btn-row">
      <button class="btn" type="button" id="pocketView">🧭 看我的口袋名單</button>
      <button class="btn primary" type="button" id="pocketShare" ${favCount ? '' : 'disabled'}>🔗 分享我的口袋名單</button>
    </div>
  </section>
  <section class="panel">
    <h2 class="h2">已登陸清單</h2>
    ${landedList ? `<ul class="landed-list">${landedList}</ul>` : '<p class="empty">還沒有登陸任何店家。去「探索」或「隨機」找第一站吧！</p>'}
  </section>`;

  const mapEl = el.querySelector('#wallMap');
  if (mapEl) bindTileMap(mapEl, (d) => ctx.goExplore({ city, district: d }));
  bindTileMap(el.querySelector('#wallCounty'), (c) => ctx.goExplore({ city: c }));
  el.querySelector('#certBtn').onclick = () => ctx.exportCertificate();
  el.querySelector('#pocketView').onclick = () => ctx.goExplore({ city: '', fav: true });
  el.querySelector('#pocketShare').onclick = () => ctx.sharePocket();
  el.querySelector('#exportBtn').onclick = () => ctx.exportRecords();
  el.querySelector('#importBtn').onclick = () => el.querySelector('#importFile').click();
  el.querySelector('#importFile').onchange = (e) => ctx.importRecords(e.target.files[0]);
}
