// 洋流飄帶：10 款原創設計（5 個系列各兩款）、解鎖規則、飄帶牆畫面
// 同一份「圖形規格」同時輸出成 SVG（飄帶牆）與 Canvas（飄帶證、後台背景），兩邊長得一模一樣。
// 所有圖案、文字皆為本站原創，主題是：洋流航圖、台灣在地探索、航海、好店。

import { esc, shortDistrict } from './util.js';
import { tileMapSVG, bindTileMap, districtStats, countyStats, layoutFor, districtList, COUNTY_LAYOUT, conqueredCount } from './map.js';

export const UNLOCK_AT = 3;
export const RW = 90;   // 飄帶寬（單位座標）
export const RH = 300;  // 飄帶高

const INK = '#141414';
const OUTLINE = `M0 0 H${RW} V${RH} L${RW / 2} ${RH - 30} L0 ${RH} Z`;

// 系列：1 街頭三色帶　2 深海古航海圖　3 流光海浪　4 台味貼紙拼貼　5 報紙印刷
// 順序刻意交錯，連續解鎖時款式不會太像
export const RIBBON_STYLES = [
  { key: 'tri', name: '三色帶・好店靠岸', series: 1 },
  { key: 'chart', name: '深海航海圖・黑潮', series: 2 },
  { key: 'glow', name: '流光海浪・晴空', series: 3 },
  { key: 'market', name: '貼紙市集・暖橘', series: 4 },
  { key: 'press', name: '航海日報・號外', series: 5 },
  { key: 'triTide', name: '三色帶・順流出航', series: 1 },
  { key: 'parchment', name: '羊皮紙航海圖', series: 2 },
  { key: 'dusk', name: '流光海浪・暮色', series: 3 },
  { key: 'marketGreen', name: '貼紙市集・巷仔綠', series: 4 },
  { key: 'pressInk', name: '航海日報・夜刊', series: 5 },
];

// ---------- 原創向量小圖示（24×24 座標） ----------
// 每個圖示是一組子圖形：f = 填色、s = 描邊（數字為線寬）、bg = 用底色「挖洞」
const MOTIFS = {
  cup: [
    { d: 'M5 9h11v5.5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14.5z', f: 1 },
    { d: 'M16 10.5h1.5a2.75 2.75 0 0 1 0 5.5H16v-1.8h1.5a.95.95 0 0 0 0-1.9H16z', f: 1 },
    { d: 'M8.5 3.2c1.1 1-1.1 2 0 3.6M12.2 3.2c1.1 1-1.1 2 0 3.6', s: 1.5 },
    { d: 'M3.5 20.2h15v1.5h-15z', f: 1 },
  ],
  cat: [
    { d: 'M5 8.5 6.4 3l4 3.4h3.2l4-3.4L19 8.5v6c0 3.7-3.1 6.5-7 6.5s-7-2.8-7-6.5z', f: 1 },
    { d: 'M7.9 12.6a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0zM13.6 12.6a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0zM11 15.4h2l-1 1.3z', bg: 1 },
  ],
  dog: [
    { d: 'M7.2 7h9.6a2 2 0 0 1 2 2v5.5a6.8 6.8 0 0 1-13.6 0V9a2 2 0 0 1 2-2z', f: 1 },
    { d: 'M6.6 7.2 2.8 9.4l1.4 6.2 2.6-2.3zM17.4 7.2l3.8 2.2-1.4 6.2-2.6-2.3z', f: 1 },
    { d: 'M8.6 11.8a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0-2.3 0zM13.1 11.8a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0-2.3 0zM10.4 15.2h3.2a1.6 1.2 0 0 1-3.2 0z', bg: 1 },
  ],
  lighthouse: [
    { d: 'M9.6 3.2h4.8l1.2 3.2H8.4z', f: 1 },
    { d: 'M9 7.6h6l1.6 12.6H7.4z', f: 1 },
    { d: 'M8.5 11.4h7l.2 1.8H8.3zM8 15.6h8l.2 1.8H7.8z', bg: 1 },
    { d: 'M5.2 20.2h13.6v1.6H5.2z', f: 1 },
    { d: 'M16.2 4.6 21.4 3M16.2 6 21.4 7.6', s: 1.3 },
  ],
  boat: [
    { d: 'M11.6 2.8v12.4H5z', f: 1 },
    { d: 'M13 5.4v9.8h5.8z', f: 1 },
    { d: 'M3.6 16.6h16.8l-2.6 3.6H6.2z', f: 1 },
    { d: 'M2.6 22c1.6-1 3.2-1 4.8 0s3.2 1 4.8 0 3.2-1 4.8 0 3.2 1 4.8 0', s: 1.3 },
  ],
  wave: [
    { d: 'M2.5 9.5c2.4-3.2 4.8-3.2 7.2 0s4.8 3.2 7.2 0 3.6-3.2 4.6-1.8', s: 2.4 },
    { d: 'M2.5 16c2.4-3.2 4.8-3.2 7.2 0s4.8 3.2 7.2 0 3.6-3.2 4.6-1.8', s: 2.4 },
  ],
  window: [
    { d: 'M4 4h16v16H4z', s: 1.8 },
    { d: 'M12 6.2 17.8 12 12 17.8 6.2 12z', s: 1.5 },
    { d: 'M10.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0z', f: 1 },
    { d: 'M4 12h2.2M17.8 12H20M12 4v2.2M12 17.8V20', s: 1.5 },
  ],
  shop: [
    { d: 'M3.5 9.5 5.6 4h12.8l2.1 5.5z', f: 1 },
    { d: 'M3.5 9.5a2.1 2.1 0 0 0 4.2 0a2.1 2.1 0 0 0 4.3 0a2.1 2.1 0 0 0 4.3 0a2.1 2.1 0 0 0 4.2 0', s: 1.4 },
    { d: 'M5.2 12h13.6v8.8H5.2z', s: 1.6 },
    { d: 'M10.2 14.4h3.6v6.4h-3.6z', f: 1 },
  ],
  anchor: [
    { d: 'M10.4 4.4a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0z', s: 1.5 },
    { d: 'M12 6v14.2M8.4 9.2h7.2M5 13.6a7 7 0 0 0 14 0', s: 1.9 },
    { d: 'M3.4 14.4 5 11.6l1.8 3zM20.6 14.4 19 11.6l-1.8 3z', f: 1 },
  ],
  sparkle: [{ d: 'M12 2.5 13.9 10.1 21.5 12 13.9 13.9 12 21.5 10.1 13.9 2.5 12 10.1 10.1z', f: 1 }],
};

// ---------- 小工具 ----------
const P = (S, o) => S.push({ t: 'path', ...o });
const R = (S, o) => S.push({ t: 'rect', ...o });
const C = (S, o) => S.push({ t: 'circle', ...o });
const L = (S, o) => S.push({ t: 'line', ...o });
const T = (S, o) => S.push({ t: 'text', font: 'cjk', ...o });
const lg = (x1, y1, x2, y2, stops) => ({ lg: [x1, y1, x2, y2], stops });

function vtext(S, text, { x = RW / 2, y = 40, step = 36, size = 30, fill = INK, w = 900, stroke, ssw } = {}) {
  Array.from(text).forEach((ch, i) => T(S, { x, y: y + i * step, s: ch, size, fill, w, stroke, ssw }));
}
function motif(S, name, x, y, size, color, bg) {
  for (const part of MOTIFS[name]) {
    const tf = { x, y, s: size / 24 };
    if (part.f) P(S, { d: part.d, fill: color, tf });
    else if (part.bg) P(S, { d: part.d, fill: bg, tf });
    else P(S, { d: part.d, fill: 'none', stroke: color, sw: part.s, tf, cap: 'round' });
  }
}
function sparkle(S, x, y, size, color, op = 1) { P(S, { d: MOTIFS.sparkle[0].d, fill: color, op, tf: { x, y, s: size / 24 } }); }
// 由上往下流動的波浪曲線
function waveLine(x, amp, period, phase = 0, y0 = -10, y1 = 310) {
  let d = `M${(x + amp * Math.sin(phase)).toFixed(2)} ${y0}`;
  for (let y = y0 + 6; y <= y1; y += 6) d += ` L${(x + amp * Math.sin(phase + ((y - y0) / period) * Math.PI * 2)).toFixed(2)} ${y}`;
  return d;
}
// 斜向流光色帶（填色區塊）
function flowBand(yTop, thick, amp, phase) {
  const top = []; const bot = [];
  for (let x = -6; x <= RW + 6; x += 6) {
    const k = Math.sin(phase + x / 22) * amp;
    top.push(`${x} ${(yTop + x * 0.55 + k).toFixed(2)}`);
    bot.push(`${x} ${(yTop + thick + x * 0.55 + k * 0.6).toFixed(2)}`);
  }
  return `M${top.join(' L')} L${bot.reverse().join(' L')} Z`;
}
// 名牌：每款有自己的配色，文字大小依字數調整避免裁切
function plate(S, district, count, o) {
  const name = shortDistrict(district);
  const size = name.length >= 3 ? 16 : 19;
  const { bg, fg, border = INK, y = 198, h = 38, countFill = INK, radius = 0, countBg } = o;
  R(S, { x: 13, y, w: 64, h, rx: radius, fill: bg, stroke: border, sw: 2 });
  T(S, { x: RW / 2, y: y + h / 2 + 1, s: name, size, fill: fg, w: 900 });
  if (countBg) R(S, { x: 27, y: 249, w: 36, h: 15, rx: 7.5, fill: countBg });
  T(S, { x: RW / 2, y: 257, s: `⚓×${count}`, size: 11, fill: countFill, font: 'mono', w: 700 });
}

// ---------- 各款設計 ----------
const DESIGNS = {
  // 1-A 街頭三色帶：橘紅／白／橘紅直條，兩側重複的座標小黑標，中間極粗黑字
  tri(S, district, count) {
    const O = '#E84A1B';
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: '#FFFFFF' });
    R(S, { x: 0, y: 0, w: 22, h: RH, fill: O });
    R(S, { x: 68, y: 0, w: 22, h: RH, fill: O });
    const tags = ['N23°58′', 'E120°58′'];
    for (let i = 0; i < 9; i += 1) {
      const y = 6 + i * 33;
      for (const [x, k] of [[3, i], [71, i + 1]]) {
        R(S, { x, y, w: 16, h: 30, fill: INK });
        T(S, { x: x + 8, y: y + 15, s: tags[k % 2], size: 6.2, fill: '#FFFFFF', font: 'mono', w: 700, rot: 90 });
      }
    }
    vtext(S, '好店靠岸', { y: 34, step: 40, size: 36 });
    L(S, { x1: 26, y1: 186, x2: 64, y2: 186, stroke: O, sw: 3 });
    plate(S, district, count, { bg: INK, fg: '#FFFFFF', border: INK, countBg: '#FFFFFF' });
  },
  // 1-B 三色帶變奏：深海藍／米白／深海藍，白色細字邊標，藍字壓紅線
  triTide(S, district, count) {
    const N = '#0D1F3C';
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: '#FBF6EA' });
    R(S, { x: 0, y: 0, w: 22, h: RH, fill: N });
    R(S, { x: 68, y: 0, w: 22, h: RH, fill: N });
    for (let i = 0; i < 9; i += 1) {
      const y = 6 + i * 33;
      T(S, { x: 11, y: y + 15, s: i % 2 ? '黑潮' : 'FLOW', size: i % 2 ? 9 : 7, fill: '#FBF6EA', font: i % 2 ? 'cjk' : 'mono', w: 700, rot: 90 });
      T(S, { x: 79, y: y + 15, s: i % 2 ? 'FLOW' : '黑潮', size: i % 2 ? 7 : 9, fill: '#FBF6EA', font: i % 2 ? 'mono' : 'cjk', w: 700, rot: 90 });
      L(S, { x1: 3, y1: y + 31, x2: 19, y2: y + 31, stroke: '#E84A1B', sw: 1.2 });
      L(S, { x1: 71, y1: y + 31, x2: 87, y2: y + 31, stroke: '#E84A1B', sw: 1.2 });
    }
    R(S, { x: 22, y: 0, w: 46, h: RH, fill: lg(0, 0, 0, RH, [[0, '#FBF6EA'], [1, '#F1E6CF']]) });
    for (let i = 0; i < 4; i += 1) R(S, { x: 27, y: 50 + i * 40, w: 36, h: 5, fill: '#E84A1B', op: 0.85 });
    vtext(S, '順流出航', { y: 34, step: 40, size: 34, fill: N });
    plate(S, district, count, { bg: '#FBF6EA', fg: N, border: N, radius: 4 });
  },
  // 2-A 深海古航海圖：靛藍漸層、流動細浪、金色羅盤、星芒、雙金框、緯度刻度
  chart(S, district, count) {
    const G = '#E5B95C';
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: lg(0, 0, 0, RH, [[0, '#0A1736'], [0.55, '#12306A'], [1, '#0B1A3C']]) });
    for (let i = 0; i < 7; i += 1) P(S, { d: waveLine(8 + i * 12.5, 3 + (i % 3), 70 + i * 6, i * 1.3), fill: 'none', stroke: i % 2 ? '#7EC8E3' : '#3E79B8', sw: 0.8, op: 0.55 });
    for (const [x, y, r] of [[16, 88, 1.1], [74, 96, 0.9], [22, 150, 0.8], [70, 160, 1.2], [44, 182, 0.8], [62, 128, 0.7], [28, 116, 0.7], [78, 60, 0.8], [12, 30, 0.9]]) C(S, { x, y, r, fill: '#FFF4D6' });
    sparkle(S, 72, 112, 8, G); sparkle(S, 18, 172, 6, G);
    R(S, { x: 4, y: 4, w: RW - 8, h: RH - 8, fill: 'none', stroke: G, sw: 1.4 });
    R(S, { x: 8, y: 8, w: RW - 16, h: RH - 16, fill: 'none', stroke: G, sw: 0.6 });
    for (let y = 16; y < 190; y += 8) L(S, { x1: 8, y1: y, x2: y % 40 === 16 ? 13 : 11, y2: y, stroke: G, sw: 0.6 });
    [['25°', 24], ['24°', 64], ['23°', 104], ['22°', 144]].forEach(([s, y]) => T(S, { x: 16.5, y, s, size: 4.6, fill: G, font: 'mono', w: 700 }));
    // 羅盤
    const cx = 47; const cy = 40;
    C(S, { x: cx, y: cy, r: 21, fill: 'none', stroke: G, sw: 1.2 });
    C(S, { x: cx, y: cy, r: 17, fill: 'none', stroke: G, sw: 0.5, dash: [1.2, 1.6] });
    P(S, { d: `M${cx} ${cy - 19} L${cx + 3.4} ${cy} L${cx} ${cy + 19} L${cx - 3.4} ${cy} Z`, fill: G });
    P(S, { d: `M${cx - 19} ${cy} L${cx} ${cy - 3.4} L${cx + 19} ${cy} L${cx} ${cy + 3.4} Z`, fill: G, op: 0.75 });
    P(S, { d: `M${cx - 11} ${cy - 11} L${cx + 1.6} ${cy - 1.6} L${cx + 11} ${cy + 11} L${cx - 1.6} ${cy + 1.6} Z M${cx + 11} ${cy - 11} L${cx + 1.6} ${cy + 1.6} L${cx - 11} ${cy + 11} L${cx - 1.6} ${cy - 1.6} Z`, fill: G, op: 0.45 });
    C(S, { x: cx, y: cy, r: 2.6, fill: '#0A1736', stroke: G, sw: 1 });
    T(S, { x: cx, y: cy - 26.5, s: 'N', size: 6.5, fill: G, font: 'mono', w: 700 });
    vtext(S, '洋流航圖', { x: 47, y: 84, step: 25, size: 20, fill: G });
    motif(S, 'boat', 70, 176, 14, '#FFF4D6', '#12306A');
    plate(S, district, count, { bg: '#0A1736', fg: G, border: G, countFill: G });
  },
  // 2-B 羊皮紙航海圖：米褐紙、褐色等高線、紅色虛線航線、手繪羅盤
  parchment(S, district, count) {
    const B = '#5A3E1B';
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: lg(0, 0, RW, RH, [[0, '#F4E6C6'], [1, '#E6CFA0']]) });
    for (let i = 0; i < 5; i += 1) P(S, { d: waveLine(14 + i * 15, 4, 90, i), fill: 'none', stroke: '#B89A64', sw: 0.6, op: 0.7 });
    P(S, { d: 'M20 110 C 34 96, 30 84, 44 78 S 70 62, 62 48 S 40 26, 54 14', fill: 'none', stroke: '#B8322A', sw: 1.6, dash: [3.5, 2.6], cap: 'round' });
    C(S, { x: 20, y: 110, r: 2.6, fill: '#B8322A' });
    T(S, { x: 60, y: 22, s: '✕', size: 8, fill: '#B8322A', font: 'mono', w: 700 });
    // 島嶼輪廓（原創抽象形）
    P(S, { d: 'M58 128 q8 -6 12 2 q6 8 -2 16 q-2 12 -10 8 q-6 -4 -4 -12 q-4 -8 4 -14z', fill: '#C9AE78', stroke: B, sw: 0.8 });
    C(S, { x: 28, y: 154, r: 12, fill: 'none', stroke: B, sw: 1 });
    P(S, { d: 'M28 141 l2.6 13 -2.6 13 -2.6 -13z', fill: '#9C3B1E' });
    L(S, { x1: 15, y1: 154, x2: 41, y2: 154, stroke: B, sw: 0.8 });
    R(S, { x: 4, y: 4, w: RW - 8, h: RH - 8, fill: 'none', stroke: B, sw: 1 });
    vtext(S, '順風航行', { x: 30, y: 30, step: 26, size: 21, fill: B });
    motif(S, 'anchor', 68, 92, 16, B);
    plate(S, district, count, { bg: '#F4E6C6', fg: B, border: B, countFill: B });
  },
  // 3-A 流光海浪・晴空：水藍→珊瑚漸層，半透明多層波浪、虛線航線、星光、圓形尾端徽章
  glow(S, district, count) {
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: lg(0, 0, 0, RH, [[0, '#D7F5F2'], [0.6, '#FFF1E6'], [1, '#FFD9C7']]) });
    const bands = [['#5CC6E8', 0.42, -40, 46, 9, 0], ['#7DDCC4', 0.5, 10, 40, 7, 1.3], ['#FF8A80', 0.42, 60, 44, 8, 2.1], ['#FFB25B', 0.5, 110, 38, 9, 0.6], ['#5CC6E8', 0.32, 150, 50, 6, 2.6]];
    for (const [c, op, y, th, a, ph] of bands) P(S, { d: flowBand(y, th, a, ph), fill: c, op });
    P(S, { d: waveLine(46, 18, 120, 0.8, 4, 190), fill: 'none', stroke: '#FFFFFF', sw: 1.4, dash: [3, 3], cap: 'round' });
    for (const [x, y, z, c] of [[18, 54, 9, '#FFFFFF'], [72, 96, 7, '#FFF4B8'], [24, 140, 6, '#FFFFFF'], [70, 170, 8, '#FFFFFF'], [50, 120, 5, '#FFF4B8']]) sparkle(S, x, y, z, c);
    C(S, { x: 45, y: 32, r: 18, fill: '#FFFFFF', stroke: '#FF8A80', sw: 2.4 });
    C(S, { x: 45, y: 32, r: 14, fill: 'none', stroke: '#5CC6E8', sw: 1, dash: [1.4, 1.8] });
    T(S, { x: 45, y: 33, s: '洋', size: 17, fill: '#23415A', w: 900 });
    vtext(S, '浪花漫遊', { y: 74, step: 28, size: 22, fill: '#23415A', stroke: '#FFFFFF', ssw: 3 });
    plate(S, district, count, { bg: '#FFFFFF', fg: '#23415A', border: '#23415A', radius: 19, countFill: '#23415A' });
  },
  // 3-B 流光海浪・暮色：深藍→日落橘，金粉波浪、星點
  dusk(S, district, count) {
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: lg(0, 0, 0, RH, [[0, '#1C2B5A'], [0.55, '#7A3D6E'], [1, '#F26B5B']]) });
    const bands = [['#E5B95C', 0.35, 20, 30, 8, 0.4], ['#5CC6E8', 0.28, 64, 44, 6, 1.6], ['#FF8A80', 0.38, 120, 36, 9, 2.4], ['#FFD27A', 0.3, 168, 40, 7, 0.9]];
    for (const [c, op, y, th, a, ph] of bands) P(S, { d: flowBand(y, th, a, ph), fill: c, op });
    for (let i = 0; i < 14; i += 1) C(S, { x: (i * 37) % 84 + 3, y: (i * 53) % 180 + 6, r: (i % 3) * 0.35 + 0.5, fill: '#FFF4D6', op: 0.9 });
    sparkle(S, 70, 30, 10, '#FFE7A3'); sparkle(S, 20, 112, 7, '#FFE7A3');
    P(S, { d: waveLine(30, 10, 140, 2.2, 40, 190), fill: 'none', stroke: '#FFE7A3', sw: 1.1, dash: [2.4, 2.8], cap: 'round' });
    vtext(S, '星光航線', { y: 44, step: 34, size: 27, fill: '#FFF4D6' });
    C(S, { x: 45, y: 182, r: 9, fill: '#FFF4D6' });
    C(S, { x: 49, y: 179, r: 8, fill: '#7A3D6E', op: 0.9 });
    plate(S, district, count, { bg: '#1C2B5A', fg: '#FFE7A3', border: '#FFE7A3', radius: 19, countFill: '#FFF4D6' });
  },
  // 4-A 貼紙市集・暖橘：高飽和撞色、重複節奏的原創小徽章、兩側鋸齒滾邊
  market(S, district, count) {
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: '#F28C28' });
    const zig = (x, dir) => { let d = `M${x} -4`; for (let y = 0; y <= RH; y += 8) d += ` L${x + dir * 4} ${y} L${x} ${y + 4}`; return d; };
    P(S, { d: zig(4, 1), fill: 'none', stroke: '#FBF1DC', sw: 1.6 });
    P(S, { d: zig(86, -1), fill: 'none', stroke: '#FBF1DC', sw: 1.6 });
    const seq = [['cup', 'circle', '#FBF1DC', '#1F5E3B'], ['cat', 'square', '#1F5E3B', '#FBF1DC'], ['lighthouse', 'circle', '#F7D15B', '#C2381E'], ['dog', 'square', '#FBF1DC', '#1F5E3B'], ['boat', 'circle', '#1F5E3B', '#F7D15B'], ['window', 'square', '#F7D15B', '#C2381E']];
    seq.forEach(([m, shape, bg, fg], i) => {
      const y = 20 + i * 30.5; const x = i % 2 ? 52 : 38;
      if (shape === 'circle') C(S, { x, y, r: 14, fill: bg, stroke: INK, sw: 1.6 });
      else R(S, { x: x - 13, y: y - 13, w: 26, h: 26, rx: 6, fill: bg, stroke: INK, sw: 1.6 });
      motif(S, m, x, y, 18, fg, bg);
      T(S, { x: i % 2 ? 22 : 70, y, s: ['咖', '貓', '燈', '狗', '帆', '窗'][i], size: 11, fill: INK, w: 900 });
    });
    plate(S, district, count, { bg: '#FBF1DC', fg: INK, border: INK, radius: 6 });
  },
  // 4-B 貼紙市集・巷仔綠：深綠底、復古黃格紋邊、朱紅印章與小徽章
  marketGreen(S, district, count) {
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: '#1F5E3B' });
    for (let y = 0; y < RH; y += 10) {
      R(S, { x: 0, y, w: 6, h: 5, fill: '#F7D15B' }); R(S, { x: 0, y: y + 5, w: 6, h: 5, fill: '#FBF1DC' });
      R(S, { x: 84, y, w: 6, h: 5, fill: '#FBF1DC' }); R(S, { x: 84, y: y + 5, w: 6, h: 5, fill: '#F7D15B' });
    }
    R(S, { x: 20, y: 12, w: 50, h: 50, rx: 4, fill: '#C2381E' });
    R(S, { x: 23, y: 15, w: 44, h: 44, rx: 2, fill: 'none', stroke: '#FBF1DC', sw: 1.2 });
    T(S, { x: 45, y: 28, s: '巷仔', size: 15, fill: '#FBF1DC', w: 900 });
    T(S, { x: 45, y: 47, s: '好店', size: 15, fill: '#FBF1DC', w: 900 });
    const seq = [['shop', '#F7D15B'], ['wave', '#FBF1DC'], ['anchor', '#F7D15B'], ['cup', '#FBF1DC']];
    seq.forEach(([m, c], i) => {
      const y = 86 + i * 30; const x = 45;
      C(S, { x, y, r: 13, fill: 'none', stroke: c, sw: 1.4, dash: [2, 1.6] });
      motif(S, m, x, y, 17, c, '#1F5E3B');
      sparkle(S, i % 2 ? 20 : 70, y, 6, '#F7D15B');
    });
    plate(S, district, count, { bg: '#F7D15B', fg: INK, border: INK, radius: 6, countFill: '#FBF1DC' });
  },
  // 5-A 航海日報：米黃新聞紙、斜紋與網點、豎排大字＋橫排小字欄、票券撕線、紅色登陸章
  press(S, district, count) {
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: '#F2EBDD' });
    R(S, { x: 0, y: 0, w: RW, h: 22, fill: INK });
    T(S, { x: 45, y: 11.5, s: 'THE CURRENT DAILY', size: 6.4, fill: '#F2EBDD', font: 'mono', w: 700 });
    for (let x = -30; x < RW; x += 5) L(S, { x1: x, y1: 22, x2: x + 12, y2: 34, stroke: INK, sw: 1.1 });
    L(S, { x1: 0, y1: 34, x2: RW, y2: 34, stroke: INK, sw: 1.4 });
    vtext(S, '航海日報', { x: 26, y: 52, step: 34, size: 30 });
    L(S, { x1: 46, y1: 40, x2: 46, y2: 182, stroke: INK, sw: 0.8 });
    for (let i = 0; i < 17; i += 1) R(S, { x: 51, y: 42 + i * 6.6, w: i % 5 === 4 ? 16 : 31, h: 2.6, fill: INK, op: 0.75 });
    for (let r = 0; r < 6; r += 1) for (let c = 0; c < 6; c += 1) C(S, { x: 53 + c * 5.2, y: 160 + r * 4.6, r: 0.55 + (r + c) * 0.17, fill: '#C2381E' });
    L(S, { x1: 3, y1: 190, x2: RW - 3, y2: 190, stroke: INK, sw: 1, dash: [3, 2.4] });
    C(S, { x: 70, y: 74, r: 12, fill: 'none', stroke: '#C2381E', sw: 1.8, op: 0.9 });
    T(S, { x: 70, y: 74.5, s: '登陸', size: 8.6, fill: '#C2381E', w: 900, rot: -18, op: 0.9 });
    T(S, { x: 70, y: 252, s: `No.${String(count).padStart(3, '0')}`, size: 6, fill: INK, font: 'mono', w: 700 });
    plate(S, district, count, { bg: '#F2EBDD', fg: INK, border: INK });
  },
  // 5-B 航海日報・夜刊：墨黑底、米白反白字、橘色網點、跑馬細字欄
  pressInk(S, district, count) {
    R(S, { x: 0, y: 0, w: RW, h: RH, fill: '#151515' });
    for (let r = 0; r < 12; r += 1) for (let c = 0; c < 9; c += 1) C(S, { x: 5 + c * 10, y: 6 + r * 10 + (c % 2) * 5, r: Math.max(0.3, 2.2 - r * 0.17), fill: '#E84A1B', op: 0.85 });
    R(S, { x: 14, y: 28, w: 40, h: 150, fill: '#151515' });
    vtext(S, '今日靠岸', { x: 34, y: 48, step: 36, size: 31, fill: '#F2EBDD' });
    R(S, { x: 62, y: 28, w: 16, h: 150, fill: '#F2EBDD' });
    T(S, { x: 70, y: 103, s: 'SHOP · SEA · SHOP · SEA', size: 6.4, fill: '#151515', font: 'mono', w: 700, rot: 90 });
    L(S, { x1: 8, y1: 186, x2: RW - 8, y2: 186, stroke: '#F2EBDD', sw: 1 });
    L(S, { x1: 8, y1: 189, x2: RW - 8, y2: 189, stroke: '#F2EBDD', sw: 0.5 });
    plate(S, district, count, { bg: '#F2EBDD', fg: '#151515', border: '#F2EBDD', countFill: '#F2EBDD' });
  },
};

// 回傳一組基本圖形（座標以 90×300 為基準）
export function ribbonShapes(styleIndex, district, count) {
  const k = RIBBON_STYLES[((styleIndex % RIBBON_STYLES.length) + RIBBON_STYLES.length) % RIBBON_STYLES.length].key;
  const S = [];
  DESIGNS[k](S, district, count);
  return S;
}

// ---------- SVG 輸出 ----------
let uid = 0;
const num = (n) => (Number.isInteger(n) ? n : Number(n.toFixed(2)));
function svgPaint(p, defs, id) {
  if (!p || typeof p === 'string') return p || 'none';
  const gid = `${id}g${defs.length}`;
  const [x1, y1, x2, y2] = p.lg;
  defs.push(`<linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${p.stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`);
  return `url(#${gid})`;
}
export function ribbonSVG(styleIndex, district, count, { label = true } = {}) {
  const id = `rb${(uid += 1)}`;
  const defs = [];
  const parts = ribbonShapes(styleIndex, district, count).map((p) => {
    const op = p.op !== undefined && p.op < 1 ? ` opacity="${p.op}"` : '';
    const stroke = p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.sw}"${p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : ''}${p.cap ? ` stroke-linecap="${p.cap}" stroke-linejoin="round"` : ''}` : '';
    if (p.t === 'path') {
      const tf = p.tf ? ` transform="translate(${num(p.tf.x)} ${num(p.tf.y)}) scale(${num(p.tf.s)}) translate(-12 -12)"` : '';
      return `<path d="${p.d}" fill="${svgPaint(p.fill, defs, id)}"${stroke}${op}${tf}/>`;
    }
    if (p.t === 'rect') return `<rect x="${num(p.x)}" y="${num(p.y)}" width="${num(p.w)}" height="${num(p.h)}"${p.rx ? ` rx="${p.rx}"` : ''} fill="${svgPaint(p.fill, defs, id)}"${stroke}${op}/>`;
    if (p.t === 'line') return `<line x1="${num(p.x1)}" y1="${num(p.y1)}" x2="${num(p.x2)}" y2="${num(p.y2)}"${stroke}${op}/>`;
    if (p.t === 'circle') return `<circle cx="${num(p.x)}" cy="${num(p.y)}" r="${num(p.r)}" fill="${svgPaint(p.fill, defs, id)}"${stroke}${op}/>`;
    const cls = p.font === 'mono' ? 'rb-mono' : 'rb-cjk';
    const rot = p.rot ? ` transform="rotate(${p.rot} ${num(p.x)} ${num(p.y)})"` : '';
    const outline = p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.ssw || 2}" paint-order="stroke" stroke-linejoin="round"` : '';
    return `<text class="${cls}" x="${num(p.x)}" y="${num(p.y)}" font-size="${p.size}" font-weight="${p.w || 900}" fill="${p.fill}" text-anchor="middle" dominant-baseline="central"${outline}${op}${rot}>${esc(p.s)}</text>`;
  }).join('');
  const aria = label ? ` role="img" aria-label="${esc(district)}洋流飄帶"` : ' aria-hidden="true"';
  return `<svg class="ribbon" viewBox="0 0 ${RW} ${RH}"${aria}><defs><clipPath id="${id}c"><path d="${OUTLINE}"/></clipPath>${defs.join('')}</defs><g clip-path="url(#${id}c)">${parts}</g><path d="${OUTLINE}" fill="none" stroke="${INK}" stroke-width="2"/></svg>`;
}

export const CANVAS_FONTS = {
  cjk: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif',
  mono: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
};

// ---------- Canvas 輸出（與 SVG 同一份規格） ----------
function canvasPaint(ctx, p) {
  if (!p || typeof p === 'string') return p;
  const [x1, y1, x2, y2] = p.lg;
  const g = ctx.createLinearGradient(x1, y1, x2, y2);
  for (const [o, c] of p.stops) g.addColorStop(o, c);
  return g;
}
export function drawRibbon(ctx, styleIndex, district, count, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const outline = new Path2D(OUTLINE);
  ctx.save();
  ctx.clip(outline);
  for (const p of ribbonShapes(styleIndex, district, count)) {
    ctx.save();
    ctx.globalAlpha = p.op ?? 1;
    ctx.setLineDash(p.dash || []);
    ctx.lineCap = p.cap || 'butt';
    ctx.lineJoin = p.cap ? 'round' : 'miter';
    const fill = p.fill && p.fill !== 'none' ? canvasPaint(ctx, p.fill) : null;
    if (p.stroke) { ctx.strokeStyle = p.stroke; ctx.lineWidth = p.sw; }
    if (p.t === 'path') {
      if (p.tf) { ctx.translate(p.tf.x, p.tf.y); ctx.scale(p.tf.s, p.tf.s); ctx.translate(-12, -12); if (p.stroke) ctx.lineWidth = p.sw; }
      const path = new Path2D(p.d);
      if (fill) { ctx.fillStyle = fill; ctx.fill(path); }
      if (p.stroke) ctx.stroke(path);
    } else if (p.t === 'rect') {
      ctx.beginPath();
      if (p.rx && ctx.roundRect) ctx.roundRect(p.x, p.y, p.w, p.h, p.rx);
      else ctx.rect(p.x, p.y, p.w, p.h);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (p.stroke) ctx.stroke();
    } else if (p.t === 'line') {
      ctx.beginPath();
      ctx.moveTo(p.x1, p.y1);
      ctx.lineTo(p.x2, p.y2);
      ctx.stroke();
    } else if (p.t === 'circle') {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (p.stroke) ctx.stroke();
    } else {
      ctx.font = `${p.w || 900} ${p.size}px ${CANVAS_FONTS[p.font === 'mono' ? 'mono' : 'cjk']}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.translate(p.x, p.y);
      if (p.rot) ctx.rotate((p.rot * Math.PI) / 180);
      if (p.stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = p.ssw || 2; ctx.strokeStyle = p.stroke; ctx.strokeText(p.s, 0, 0); }
      ctx.fillStyle = p.fill;
      ctx.fillText(p.s, 0, 0);
    }
    ctx.restore();
  }
  ctx.restore();
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  ctx.setLineDash([]);
  ctx.stroke(outline);
  ctx.restore();
}

// 把飄帶畫成圖片（後台背景牆、圖鑑用）；回傳 data URL
export function ribbonImage(styleIndex, district, count, width = 90, dpr = 2) {
  const c = document.createElement('canvas');
  const s = width / RW;
  c.width = Math.round(RW * s * dpr);
  c.height = Math.round(RH * s * dpr);
  const g = c.getContext('2d');
  drawRibbon(g, styleIndex, district, count, 0, 0, s * dpr);
  return c.toDataURL('image/png');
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
  const owned = new Set(unlocked.map((g) => g.style));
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
    <h3 class="h3">飄帶圖鑑・${RIBBON_STYLES.length} 款原創設計</h3>
    <p class="hint">解鎖的順序決定款式，依序輪流出現。已收藏 ${owned.size} / ${RIBBON_STYLES.length} 款。</p>
    <div class="ribbon-catalog">${RIBBON_STYLES.map((st, i) => `<figure class="catalog-item${owned.has(i) ? ' owned' : ''}">
      ${ribbonSVG(i, '洋流', UNLOCK_AT, { label: false })}
      <figcaption>${esc(st.name)}${owned.has(i) ? '<br><span class="mono ok">已收藏</span>' : ''}</figcaption></figure>`).join('')}</div>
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
