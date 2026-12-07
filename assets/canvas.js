// Canvas 圖卡工作室：「洋流飄帶證」（直式 1080×1920）與「單店打卡貼紙」（透明 PNG）
// 產圖前可以：切換 5 種視覺主題、從口號庫挑一句或自訂短句（15 字內）、選擇印上成就勳章，並即時預覽。
// 預覽完成後，使用者再按一次「分享」才會叫出系統分享選單（iOS 需要這一下點擊）。

import { drawRibbon, computeUnlocks, CANVAS_FONTS, RW, UNLOCK_AT, ribbonTexts } from './ribbons.js';
import { layoutFor, districtList, districtStats, litLevel, TILE, STEP, PAD } from './map.js';
import { catInfo, shortDistrict, downloadBlob, toast, esc } from './util.js';

// ---------- 主題、口號 ----------

export const THEMES = [
  { id: 'zine', name: '洋流 Zine', emoji: '🌊' },
  { id: 'ticket', name: '復古車票', emoji: '🎫' },
  { id: 'stamp', name: '日系印章', emoji: '🔴' },
  { id: 'neon', name: '霓虹夜市', emoji: '🌃' },
  { id: 'chart', name: '手繪航海圖', emoji: '🧭' },
];

const PALETTES = {
  zine: { bg: '#F7F4EC', card: '#FFFDF7', ink: '#141414', muted: '#5B574E', accent: '#E84A27', accent2: '#7EC8E3', shadow: '#141414', strip: '#141414', stripText: '#F7F4EC', tile0: '#F7F4EC' },
  zineDark: { bg: '#0D1F3C', card: '#12284A', ink: '#F3EBD6', muted: '#B9C2D0', accent: '#E84A27', accent2: '#7EC8E3', shadow: '#000000', strip: '#060F1F', stripText: '#E5B95C', tile0: '#1C355C' },
  ticket: { bg: '#EDE3C7', card: '#F6EFDA', ink: '#3B2A1A', muted: '#7A6248', accent: '#B8322A', accent2: '#2F6B5E', shadow: '#3B2A1A', strip: '#3B2A1A', stripText: '#F3EBD2', tile0: '#F6EFDA' },
  stamp: { bg: '#FAFAF6', card: '#FFFFFF', ink: '#222222', muted: '#8A8A85', accent: '#D9452B', accent2: '#B9C9C2', shadow: '#DDDDD6', strip: '#222222', stripText: '#FAFAF6', tile0: '#FFFFFF' },
  neon: { bg: '#120B26', card: '#1A1035', ink: '#FDF6FF', muted: '#B9A8E0', accent: '#FF4FD8', accent2: '#3EF2FF', shadow: '#000000', strip: '#0A0618', stripText: '#FFE45C', tile0: '#231642', glow: true },
  chart: { bg: '#F1E3C4', card: '#F6EBD2', ink: '#5A3E1B', muted: '#8C6A3F', accent: '#9C3B1E', accent2: '#7FA9A4', shadow: '#5A3E1B', strip: '#5A3E1B', stripText: '#F1E3C4', tile0: '#F6EBD2' },
};
const palette = (theme, siteTheme) => (theme === 'zine' && siteTheme === 'dark' ? PALETTES.zineDark : PALETTES[theme] || PALETTES.zine);

// 依情境分類的口號（每句 15 字內）
export const SLOGANS = [
  { group: '在地力挺', items: ['支持在地好店', '好店值得被看見', '在地的味道最對味', '用消費支持在地'] },
  { group: '週末出逃', items: ['週末就是要出走', '今天也順流而行', '說走就走半日散步', '放假就往好店跑'] },
  { group: '私藏名單', items: ['私藏口袋名單公開', '這間不藏了', '朋友問就說我推的', '收進航圖的好地方'] },
  { group: '探店紀錄', items: ['又登陸一間好店', '今日探店完成', '洋流不息持續探索', '一步一步點亮台灣'] },
];
export const CUSTOM_MAX = 15;

const STRIP_TEXT = 'TÂI-UÂN • THE GREAT CURRENT • ';
const font = (weight, size, kind = 'cjk') => `${weight} ${size}px ${CANVAS_FONTS[kind]}`;
const today = () => new Date().toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });

async function ensureFonts(texts) {
  if (!document.fonts?.load) return;
  const sample = texts.join('') + ribbonTexts();
  try {
    await Promise.all([
      document.fonts.load('900 40px "Noto Sans TC"', sample),
      document.fonts.load('700 40px "Noto Sans TC"', sample),
      document.fonts.load('700 20px "JetBrains Mono"', sample),
      document.fonts.load('700 20px "Noto Serif TC"', sample),
      document.fonts.load('900 20px "Noto Serif TC"', sample),
    ]);
  } catch { /* 字型載入失敗就用系統字 */ }
}

// ---------- 繪圖小工具 ----------

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function repeatText(ctx, text, y, width, startX = 0) {
  const w = ctx.measureText(text).width || 100;
  for (let x = startX; x < width; x += w) ctx.fillText(text, x, y);
}

function glow(ctx, color, blur) {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
}
const noGlow = (ctx) => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; };

// 依背景亮度挑字色
function textOn(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#141414' : '#FDF6FF';
}

// 文字放進指定寬度：先縮字，再拆兩行
function fitLines(ctx, text, maxW, maxSize, minSize, weight = 900) {
  for (let size = maxSize; size >= minSize; size -= 4) {
    ctx.font = font(weight, size);
    if (ctx.measureText(text).width <= maxW) return { lines: [text], size };
  }
  const chars = Array.from(text);
  const mid = Math.ceil(chars.length / 2);
  const lines = [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
  for (let size = Math.round(maxSize * 0.7); size >= 28; size -= 4) {
    ctx.font = font(weight, size);
    if (lines.every((l) => ctx.measureText(l).width <= maxW)) return { lines, size };
  }
  return { lines, size: 28 };
}

function drawLines(ctx, fit, x, cy, weight = 900) {
  ctx.font = font(weight, fit.size);
  const lh = fit.size * 1.12;
  fit.lines.forEach((l, i) => ctx.fillText(l, x, cy + (i - (fit.lines.length - 1) / 2) * lh));
}

// 有固定種子的亂數（讓手繪邊框每次長得一樣）
function seeded(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function wobblyRect(ctx, x, y, w, h, amp, seed) {
  const rnd = seeded(seed);
  const pts = [];
  const step = 40;
  for (let i = 0; i <= w; i += step) pts.push([x + i, y + (rnd() - 0.5) * amp]);
  for (let i = 0; i <= h; i += step) pts.push([x + w + (rnd() - 0.5) * amp, y + i]);
  for (let i = w; i >= 0; i -= step) pts.push([x + i, y + h + (rnd() - 0.5) * amp]);
  for (let i = h; i >= 0; i -= step) pts.push([x + (rnd() - 0.5) * amp, y + i]);
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
}

function compass(ctx, cx, cy, r, ink, accent) {
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.75, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i - Math.PI / 2;
    ctx.fillStyle = i === 0 ? accent : ink;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.95, cy + Math.sin(a) * r * 0.95);
    ctx.lineTo(cx + Math.cos(a + Math.PI / 2) * r * 0.16, cy + Math.sin(a + Math.PI / 2) * r * 0.16);
    ctx.lineTo(cx + Math.cos(a - Math.PI / 2) * r * 0.16, cy + Math.sin(a - Math.PI / 2) * r * 0.16);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = ink;
  ctx.font = font(900, Math.round(r * 0.34));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N', cx, cy - r - 4);
  ctx.restore();
}

function seal(ctx, cx, cy, r, color, top, bottom, angle = -0.25) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, r - 12, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(900, Math.round(r * 0.42));
  ctx.fillText(top, 0, -r * 0.12);
  ctx.font = font(700, Math.round(r * 0.2), 'mono');
  ctx.fillText(bottom, 0, r * 0.38);
  ctx.restore();
}

const badgeText = (badges) => badges.map((b) => b.emoji).join(' ');

// ---------- 單店打卡貼紙（1100×820 透明 PNG） ----------

function drawSticker(ctx, d) {
  const T = palette(d.theme, 'light');
  const w = 920;
  const h = 600;
  const x = -w / 2;
  const y = -h / 2;
  ctx.save();
  ctx.translate(550, 410);
  ctx.rotate(((d.theme === 'stamp' ? 0 : -3.5) * Math.PI) / 180);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const slogan = d.slogan;
  const badges = badgeText(d.badges);

  if (d.theme === 'ticket') {
    const px = x + w * 0.72;
    ctx.fillStyle = T.shadow;
    rrect(ctx, x + 16, y + 16, w, h, 26); ctx.fill();
    ctx.fillStyle = T.card;
    rrect(ctx, x, y, w, h, 26); ctx.fill();
    ctx.strokeStyle = T.ink; ctx.lineWidth = 6; ctx.stroke();
    // 撕線兩端的半圓缺口
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    for (const cy of [y, y + h]) { ctx.beginPath(); ctx.arc(px, cy, 34, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    ctx.strokeStyle = T.ink; ctx.lineWidth = 6;
    for (const [cy, a0, a1] of [[y, 0, Math.PI], [y + h, Math.PI, Math.PI * 2]]) { ctx.beginPath(); ctx.arc(px, cy, 34, a0, a1); ctx.stroke(); }
    ctx.setLineDash([14, 12]); ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(px, y + 44); ctx.lineTo(px, y + h - 44); ctx.stroke();
    ctx.setLineDash([]);
    const cx = x + (px - x) / 2;
    ctx.fillStyle = T.muted; ctx.font = font(700, 26, 'mono');
    ctx.fillText('洋流號 · THE GREAT CURRENT', cx, y + 62);
    ctx.fillStyle = T.ink;
    drawLines(ctx, fitLines(ctx, d.name, px - x - 90, 104, 56), cx, y + 200);
    ctx.font = font(900, 38);
    ctx.fillText(`${d.city} ⟶ ${d.district}`, cx, y + 330);
    if (slogan) { ctx.fillStyle = T.accent; ctx.font = font(900, 38); ctx.fillText(`「${slogan}」`, cx, y + 400); }
    ctx.fillStyle = T.muted; ctx.font = font(700, 26, 'mono');
    ctx.fillText(`DATE ${d.date}   No.${d.serial}`, cx, y + h - 56);
    // 存根
    const sx = px + (x + w - px) / 2;
    ctx.save(); ctx.translate(sx, y + h / 2 - 40); ctx.rotate(Math.PI / 2);
    ctx.fillStyle = T.ink; ctx.font = font(900, 64); ctx.fillText('登陸券', 0, 0);
    ctx.font = font(700, 24, 'mono'); ctx.fillStyle = T.muted; ctx.fillText('ADMIT ONE', 0, 56);
    ctx.restore();
    if (badges) { ctx.font = font(700, 40); ctx.fillText(badges, sx, y + h - 70); }
    seal(ctx, px - 70, y + h - 130, 78, T.accent, '已登陸', d.date.replace(/\//g, '.'));
  } else if (d.theme === 'stamp') {
    ctx.fillStyle = T.card;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = T.ink; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
    ctx.lineWidth = 1; ctx.strokeRect(x + 18, y + 18, w - 36, h - 36);
    // 朱紅方印
    ctx.save(); ctx.translate(x + w - 190, y + 210); ctx.rotate(-0.05);
    ctx.fillStyle = T.accent; rrect(ctx, -125, -125, 250, 250, 18); ctx.fill();
    ctx.strokeStyle = '#FAFAF6'; ctx.lineWidth = 6; rrect(ctx, -108, -108, 216, 216, 10); ctx.stroke();
    ctx.fillStyle = '#FAFAF6';
    const top = shortDistrict(d.district).slice(0, 3);
    ctx.font = font(900, top.length >= 3 ? 62 : 80); ctx.fillText(top, 0, -44);
    ctx.font = font(900, 80); ctx.fillText('登陸', 0, 52);
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.fillStyle = T.muted; ctx.font = font(700, 26); ctx.fillText('探　店　紀　錄', x + 70, y + 86);
    ctx.fillStyle = T.ink;
    drawLines(ctx, fitLines(ctx, d.name, 520, 96, 52), x + 70, y + 220);
    ctx.font = font(700, 30); ctx.fillStyle = '#555555';
    ctx.fillText(`${d.city}${d.district} · ${d.cat}`, x + 70, y + 350);
    if (slogan) { ctx.fillStyle = T.ink; ctx.font = font(700, 34); ctx.fillText(`— ${slogan}`, x + 70, y + 420); }
    if (badges) { ctx.font = font(700, 36); ctx.fillText(badges, x + 70, y + 488); }
    ctx.fillStyle = T.muted; ctx.font = font(700, 24, 'mono');
    ctx.fillText(`${d.date}  ·  洋流航圖`, x + 70, y + h - 54);
  } else if (d.theme === 'neon') {
    ctx.fillStyle = T.bg;
    rrect(ctx, x, y, w, h, 40); ctx.fill();
    glow(ctx, T.accent, 34); ctx.strokeStyle = T.accent; ctx.lineWidth = 8; rrect(ctx, x + 6, y + 6, w - 12, h - 12, 36); ctx.stroke();
    glow(ctx, T.accent2, 24); ctx.strokeStyle = T.accent2; ctx.lineWidth = 3; rrect(ctx, x + 28, y + 28, w - 56, h - 56, 26); ctx.stroke();
    const rnd = seeded(d.name);
    glow(ctx, '#FFFFFF', 12); ctx.fillStyle = '#FFFFFF';
    for (let i = 0; i < 18; i++) { ctx.beginPath(); ctx.arc(x + 50 + rnd() * (w - 100), y + 50 + rnd() * (h - 100), 1.5 + rnd() * 2, 0, Math.PI * 2); ctx.fill(); }
    glow(ctx, T.stripText, 30); ctx.fillStyle = T.stripText; ctx.font = font(900, 58);
    ctx.fillText('已登陸 ⚓ LANDED', 0, y + 98);
    glow(ctx, T.accent, 30); ctx.fillStyle = '#FDF6FF';
    drawLines(ctx, fitLines(ctx, d.name, w - 120, 110, 56), 0, y + 260);
    if (slogan) { glow(ctx, T.accent2, 24); ctx.fillStyle = T.accent2; ctx.font = font(900, 40); ctx.fillText(slogan, 0, y + 396); }
    noGlow(ctx);
    ctx.fillStyle = T.muted; ctx.font = font(700, 30);
    ctx.fillText(`${d.district} · ${d.cat} · ${d.date}`, 0, y + h - 86);
    if (badges) { ctx.font = font(700, 38); ctx.fillText(badges, 0, y + h - 140); }
  } else if (d.theme === 'chart') {
    ctx.fillStyle = 'rgba(90,62,27,.85)';
    wobblyRect(ctx, x + 14, y + 16, w, h, 14, d.name); ctx.fill();
    ctx.fillStyle = T.bg;
    wobblyRect(ctx, x, y, w, h, 14, d.name); ctx.fill();
    ctx.strokeStyle = T.ink; ctx.lineWidth = 5; ctx.stroke();
    ctx.setLineDash([10, 8]); ctx.lineWidth = 2;
    wobblyRect(ctx, x + 24, y + 24, w - 48, h - 48, 8, `${d.name}-in`); ctx.stroke();
    ctx.setLineDash([]);
    compass(ctx, x + w - 120, y + 130, 72, T.ink, T.accent);
    // 航線與 X 記號
    ctx.strokeStyle = T.accent2; ctx.lineWidth = 4; ctx.setLineDash([12, 10]);
    ctx.beginPath(); ctx.moveTo(x + 60, y + h - 70); ctx.bezierCurveTo(x + 220, y + h - 200, x + 420, y + h - 40, x + 600, y + h - 150); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = T.accent; ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(x + 585, y + h - 165); ctx.lineTo(x + 615, y + h - 135);
    ctx.moveTo(x + 615, y + h - 165); ctx.lineTo(x + 585, y + h - 135);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = T.muted; ctx.font = font(700, 26, 'mono'); ctx.fillText('航海日誌 · SHIP LOG', x + 70, y + 80);
    ctx.fillStyle = T.ink;
    drawLines(ctx, fitLines(ctx, d.name, 600, 100, 52), x + 70, y + 200);
    ctx.fillStyle = T.accent; ctx.font = font(900, 42); ctx.fillText(`已登陸 ⚓ ${d.district}`, x + 70, y + 318);
    if (slogan) { ctx.fillStyle = T.ink; ctx.font = font(700, 34); ctx.fillText(`～${slogan}～`, x + 70, y + 382); }
    if (badges) { ctx.font = font(700, 36); ctx.fillText(badges, x + w - 330, y + 382); }
    ctx.fillStyle = T.muted; ctx.font = font(700, 24, 'mono'); ctx.textAlign = 'right';
    ctx.fillText(`25.0375°N 121.5644°E · ${d.date}`, x + w - 60, y + h - 54);
  } else {
    // 洋流 Zine（原始款式）
    ctx.fillStyle = '#141414';
    rrect(ctx, x + 20, y + 20, w, h, 30); ctx.fill();
    ctx.save();
    rrect(ctx, x, y, w, h, 30); ctx.clip();
    ctx.fillStyle = T.bg; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = T.accent; ctx.fillRect(x, y, w, 128);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x, y + 14, w, 5); ctx.fillRect(x, y + 110, w, 5);
    ctx.fillStyle = '#141414'; ctx.font = font(900, 62);
    if (badges) {
      ctx.textAlign = 'left'; ctx.fillText('已登陸 ⚓️ LANDED', x + 44, y + 66);
      ctx.textAlign = 'right'; ctx.font = font(700, 44); ctx.fillText(badges, x + w - 44, y + 66);
      ctx.textAlign = 'center';
    } else ctx.fillText('已登陸 ⚓️ LANDED', 0, y + 66);
    const bottom = y + h - 96;
    const metaY = bottom - 38;
    const sloganY = slogan ? metaY - 62 : metaY;
    ctx.fillStyle = '#141414';
    drawLines(ctx, fitLines(ctx, d.name, w - 100, 120, 64), 0, (y + 128 + sloganY - 30) / 2);
    if (slogan) { ctx.fillStyle = T.accent; ctx.font = font(900, 42); ctx.fillText(slogan, 0, sloganY); }
    ctx.fillStyle = '#5B574E'; ctx.font = font(700, 36);
    ctx.fillText(`${d.district} · ${d.cat} · ${d.date}`, 0, metaY);
    ctx.fillStyle = '#141414'; ctx.fillRect(x, bottom, w, 96);
    ctx.fillStyle = '#F7F4EC'; ctx.font = font(700, 34, 'mono'); ctx.textAlign = 'left';
    repeatText(ctx, STRIP_TEXT, bottom + 48, x + w, x - 10);
    ctx.restore();
    ctx.strokeStyle = '#141414'; ctx.lineWidth = 10;
    rrect(ctx, x, y, w, h, 30); ctx.stroke();
  }
  noGlow(ctx);
  ctx.restore();
}

// ---------- 洋流飄帶證（1080×1920） ----------

function drawTileMap(ctx, T, city, stats, cx, y, maxW, maxH) {
  const layout = layoutFor(city);
  if (!layout) return 0;
  const unitW = PAD * 2 + layout.cols * STEP;
  const unitH = PAD * 2 + layout.rows * STEP;
  const s = Math.min(maxW / unitW, maxH / unitH);
  const x = cx - (unitW * s) / 2;
  const lv = [T.tile0, T.accent2, T.accent];
  for (const { key: d, c, r } of layout.tiles) {
    const tx = x + (PAD + c * STEP) * s;
    const ty = y + (PAD + r * STEP) * s;
    const size = TILE * s;
    const st = stats[d] || { landed: 0, total: 0 };
    const fill = lv[litLevel(st.landed)];
    if (!T.glow) { ctx.fillStyle = T.shadow; rrect(ctx, tx + 6, ty + 6, size, size, 10); ctx.fill(); }
    ctx.fillStyle = fill;
    rrect(ctx, tx, ty, size, size, 10);
    ctx.fill();
    if (T.glow && st.landed) glow(ctx, fill, 18);
    ctx.strokeStyle = T.glow ? T.accent2 : T.ink;
    ctx.lineWidth = 4;
    ctx.stroke();
    noGlow(ctx);
    ctx.fillStyle = textOn(fill);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(900, Math.round((Array.from(shortDistrict(d)).length >= 3 ? 15 : 19) * s));
    ctx.fillText(shortDistrict(d), tx + size / 2, ty + size * 0.42);
    ctx.font = font(700, Math.round(12 * s), 'mono');
    ctx.fillText(`${st.landed}/${st.total}`, tx + size / 2, ty + size * 0.76);
  }
  return unitH * s;
}

function statBox(ctx, T, x, y, w, h, big, small, label) {
  if (!T.glow) { ctx.fillStyle = T.shadow; rrect(ctx, x + 10, y + 10, w, h, 16); ctx.fill(); }
  ctx.fillStyle = T.card;
  rrect(ctx, x, y, w, h, 16);
  ctx.fill();
  if (T.glow) glow(ctx, T.accent, 20);
  ctx.strokeStyle = T.glow ? T.accent : T.ink;
  ctx.lineWidth = 5;
  ctx.stroke();
  noGlow(ctx);
  ctx.textBaseline = 'alphabetic';
  ctx.font = font(700, 92, 'mono');
  const bigW = ctx.measureText(big).width;
  ctx.font = font(700, 40, 'mono');
  const smallW = small ? ctx.measureText(small).width : 0;
  const startX = x + w / 2 - (bigW + smallW) / 2;
  ctx.textAlign = 'left';
  ctx.fillStyle = T.glow ? T.accent2 : T.ink;
  ctx.font = font(700, 92, 'mono');
  ctx.fillText(big, startX, y + 118);
  if (small) { ctx.font = font(700, 40, 'mono'); ctx.fillStyle = T.muted; ctx.fillText(small, startX + bigW, y + 118); }
  ctx.textAlign = 'center';
  ctx.fillStyle = T.ink;
  ctx.font = font(900, 34);
  ctx.fillText(label, x + w / 2, y + h - 34);
}

function certHeader(ctx, T, theme, W) {
  ctx.textBaseline = 'middle';
  if (theme === 'zine') {
    const strip = (y, h) => {
      ctx.fillStyle = T.strip; ctx.fillRect(0, y, W, h);
      ctx.fillStyle = T.stripText; ctx.font = font(700, Math.round(h * 0.45), 'mono'); ctx.textAlign = 'left';
      repeatText(ctx, STRIP_TEXT, y + h / 2, W, -20);
    };
    strip(0, 64);
    // 與網頁中間洋流條一致：橘紅／白／橘紅三色帶，粗黑大字置中壓在白帶上
    const bandY = 64; const bandH = 124;
    ctx.fillStyle = '#E84A1B'; ctx.fillRect(0, bandY, W, bandH);
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, bandY + bandH * 0.27, W, bandH * 0.46);
    ctx.fillStyle = '#111111'; ctx.font = font(900, 84); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText('洋流');
    const baseY = bandY + bandH / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    repeatText(ctx, '洋流 / 台北順起來 / KEEP FLOWING / ', baseY, W, -40);
    ctx.textBaseline = 'middle';
    strip(188, 48);
  } else if (theme === 'ticket') {
    ctx.fillStyle = T.strip; ctx.fillRect(0, 0, W, 170);
    ctx.fillStyle = T.stripText; ctx.textAlign = 'left'; ctx.font = font(900, 54);
    ctx.fillText('洋流號 登陸紀錄', 60, 70);
    ctx.font = font(700, 26, 'mono'); ctx.fillText('THE GREAT CURRENT EXPRESS · ADMIT ONE', 60, 128);
    ctx.textAlign = 'right'; ctx.font = font(700, 30, 'mono'); ctx.fillText(`No.${String(Date.now() % 100000).padStart(5, '0')}`, W - 60, 70);
    ctx.strokeStyle = T.ink; ctx.lineWidth = 4; ctx.setLineDash([16, 12]);
    ctx.beginPath(); ctx.moveTo(30, 206); ctx.lineTo(W - 30, 206); ctx.stroke(); ctx.setLineDash([]);
  } else if (theme === 'stamp') {
    ctx.strokeStyle = T.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(80, 150); ctx.lineTo(W - 80, 150); ctx.moveTo(80, 160); ctx.lineTo(W - 80, 160); ctx.stroke();
    ctx.fillStyle = T.muted; ctx.textAlign = 'center'; ctx.font = font(700, 30);
    ctx.fillText('洋　流　航　圖', W / 2, 100);
  } else if (theme === 'neon') {
    glow(ctx, T.stripText, 36); ctx.fillStyle = T.stripText; ctx.textAlign = 'center'; ctx.font = font(900, 64, 'mono');
    ctx.fillText('THE GREAT CURRENT', W / 2, 110);
    glow(ctx, T.accent, 24); ctx.strokeStyle = T.accent; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(120, 180); ctx.lineTo(W - 120, 180); ctx.stroke();
    noGlow(ctx);
  } else if (theme === 'chart') {
    ctx.strokeStyle = T.accent2; ctx.lineWidth = 4;
    for (const yy of [70, 100]) {
      ctx.beginPath(); ctx.moveTo(40, yy);
      for (let xx = 40; xx < W - 40; xx += 60) ctx.quadraticCurveTo(xx + 15, yy - 14, xx + 30, yy), ctx.quadraticCurveTo(xx + 45, yy + 14, xx + 60, yy);
      ctx.stroke();
    }
    ctx.fillStyle = T.ink; ctx.textAlign = 'center'; ctx.font = font(700, 30, 'mono');
    ctx.fillText('— CHART OF THE GREAT CURRENT —', W / 2, 170);
  }
}

function certFrame(ctx, T, theme, W, H) {
  if (theme === 'chart') {
    ctx.strokeStyle = T.ink; ctx.lineWidth = 6; wobblyRect(ctx, 30, 220, W - 60, H - 300, 10, 'cert'); ctx.stroke();
    compass(ctx, W - 100, 300, 48, T.ink, T.accent);
  } else if (theme === 'neon') {
    glow(ctx, T.accent2, 26); ctx.strokeStyle = T.accent2; ctx.lineWidth = 5; rrect(ctx, 30, 230, W - 60, H - 310, 30); ctx.stroke(); noGlow(ctx);
  } else if (theme === 'stamp') {
    ctx.strokeStyle = T.ink; ctx.lineWidth = 2; ctx.strokeRect(50, 200, W - 100, H - 280);
  } else {
    ctx.strokeStyle = T.ink; ctx.lineWidth = 6; ctx.strokeRect(24, 236, W - 48, H - 236 - 64);
  }
}

function certFooter(ctx, T, theme, W, H) {
  if (theme === 'zine') {
    ctx.fillStyle = T.strip; ctx.fillRect(0, H - 64, W, 64);
    ctx.fillStyle = T.stripText; ctx.font = font(700, 29, 'mono'); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    repeatText(ctx, STRIP_TEXT, H - 32, W, -20);
  } else if (theme === 'ticket') {
    ctx.fillStyle = T.strip; ctx.fillRect(0, H - 50, W, 50);
  }
}

function drawCertificate(ctx, d) {
  const W = 1080;
  const H = 1920;
  const T = palette(d.theme, d.siteTheme);
  ctx.fillStyle = T.bg;
  ctx.fillRect(0, 0, W, H);
  if (d.theme === 'neon' || (d.theme === 'zine' && d.siteTheme === 'dark')) {
    ctx.fillStyle = d.theme === 'neon' ? 'rgba(255,255,255,.55)' : 'rgba(229,185,92,.55)';
    for (let i = 0; i < 90; i++) {
      ctx.beginPath();
      ctx.arc((i * 397) % W, 260 + ((i * 677) % (H - 400)), (i % 3) + 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  certHeader(ctx, T, d.theme, W);
  certFrame(ctx, T, d.theme, W, H);

  // 標題
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  if (T.glow) glow(ctx, T.accent, 30);
  ctx.fillStyle = T.glow ? '#FDF6FF' : T.ink;
  ctx.font = font(900, 130);
  ctx.fillText('洋流飄帶證', W / 2, 400);
  noGlow(ctx);
  if (d.theme === 'stamp') seal(ctx, W - 108, 285, 54, T.accent, '證', 'LANDED', -0.15);
  if (d.theme === 'ticket') seal(ctx, 108, 285, 54, T.accent, '登陸', d.date.replace(/\//g, '.'), -0.3);
  let yy = 448;
  ctx.font = font(700, 26, 'mono');
  ctx.fillStyle = T.muted;
  ctx.fillText('CERTIFICATE OF THE GREAT CURRENT', W / 2, yy);
  if (d.slogan) {
    yy += 62;
    if (T.glow) glow(ctx, T.accent2, 20);
    ctx.fillStyle = T.glow ? T.accent2 : T.accent;
    ctx.font = font(900, 48);
    ctx.fillText(`「${d.slogan}」`, W / 2, yy);
    noGlow(ctx);
  }

  // 數據
  const boxY = yy + 50;
  const bw = 300;
  const gap = 30;
  const bx = (W - (bw * 3 + gap * 2)) / 2;
  statBox(ctx, T, bx, boxY, bw, 210, String(d.landed), `/${d.total}`, '已登陸 ⚓️');
  statBox(ctx, T, bx + bw + gap, boxY, bw, 210, String(d.lit), `/${d.districtCount}`, '點亮的區');
  statBox(ctx, T, bx + (bw + gap) * 2, boxY, bw, 210, String(d.unlocked.length), '', '洋流飄帶');

  // 地圖
  const mapTop = boxY + 290;
  ctx.fillStyle = T.ink;
  ctx.font = font(900, 40);
  ctx.textAlign = 'center';
  ctx.fillText(`${d.city}點亮地圖`, W / 2, mapTop);
  const mapH = drawTileMap(ctx, T, d.city, d.stats, W / 2, mapTop + 30, 620, d.badges.length ? 400 : 470);

  // 飄帶
  const ry = mapTop + 30 + mapH + 60;
  ctx.strokeStyle = T.glow ? T.accent2 : T.ink;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(80, ry - 18);
  ctx.quadraticCurveTo(W / 2, ry + 10, W - 80, ry - 18);
  ctx.stroke();
  const shown = d.unlocked.slice(0, 6);
  const footerTop = H - (d.badges.length ? 320 : 190);
  if (shown.length) {
    const rg = 40;
    const maxScale = Math.max(0.6, Math.min(1.3, (footerTop - ry - 20) / 300));
    const scale = Math.min(maxScale, (900 - (shown.length - 1) * rg) / (shown.length * RW));
    const rw = RW * scale;
    const startX = (W - (shown.length * rw + (shown.length - 1) * rg)) / 2;
    shown.forEach((u, i) => drawRibbon(ctx, u.style, u.district, u.count, startX + i * (rw + rg), ry, scale));
  } else {
    ctx.fillStyle = T.ink;
    ctx.font = font(900, 44);
    ctx.textAlign = 'center';
    ctx.fillText(`再登陸 ${UNLOCK_AT - d.best} 間`, W / 2, ry + 110);
    ctx.font = font(700, 34);
    ctx.fillStyle = T.muted;
    ctx.fillText('就能解鎖第一條洋流飄帶', W / 2, ry + 165);
  }

  // 勳章
  if (d.badges.length) {
    const by = H - 262;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bw2 = 300;
    const sx = W / 2 - ((d.badges.length - 1) * bw2) / 2;
    d.badges.forEach((b, i) => {
      const cx = sx + i * bw2;
      ctx.fillStyle = T.card;
      rrect(ctx, cx - 135, by - 50, 270, 100, 50);
      ctx.fill();
      if (T.glow) glow(ctx, T.accent, 16);
      ctx.strokeStyle = T.glow ? T.accent : T.ink;
      ctx.lineWidth = 4;
      ctx.stroke();
      noGlow(ctx);
      ctx.font = font(700, 44);
      ctx.fillStyle = T.ink;
      ctx.fillText(b.emoji, cx - 88, by + 2);
      ctx.font = font(900, 30);
      ctx.textAlign = 'left';
      ctx.fillText(b.name, cx - 52, by + 2);
      ctx.textAlign = 'center';
    });
    ctx.textBaseline = 'alphabetic';
  }

  ctx.fillStyle = T.muted;
  ctx.textAlign = 'center';
  ctx.font = font(700, 26, 'mono');
  ctx.fillText(`ISSUED ${d.date} · 25.0375°N 121.5644°E`, W / 2, H - 150);
  ctx.fillText(location.host || 'yangliu', W / 2, H - 112);
  certFooter(ctx, T, d.theme, W, H);
}

// ---------- 圖卡工作室（預覽、切換、分享） ----------

const OPT_KEY = 'yangliu:studio';
function loadOpts() {
  try { return JSON.parse(localStorage.getItem(OPT_KEY) || '{}'); } catch { return {}; }
}
function saveOpts(o) {
  try { localStorage.setItem(OPT_KEY, JSON.stringify({ theme: o.theme, slogan: o.slogan, custom: o.custom })); } catch { /* ignore */ }
}

let current = null; // { blob, filename, title }

async function renderToBlob(kind, data, opts) {
  const slogan = opts.custom.trim() || (opts.slogan === '__none' ? '' : opts.slogan);
  const badges = data.badges.filter((b) => opts.badges.includes(b.id));
  const texts = [slogan, badges.map((b) => b.name + b.emoji).join(''), STRIP_TEXT, '洋流飄帶證已登陸點亮的區洋流飄帶再間就能解鎖第一條地圖登陸券探店紀錄航海日誌車票準證一期一會霓虹夜市順風航行黑潮航海順流而行虎爺保庇戒慎恐懼⚓×0123456789/'];
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  if (kind === 'sticker') {
    const s = data.shop;
    const cat = catInfo((s.categories && s.categories[0]) || s.category);
    const d = {
      theme: opts.theme, name: s.name, city: s.city, district: s.district, cat: `${cat.emoji} ${cat.label}`,
      date: today(), slogan, badges, serial: String(s.id).replace(/\D/g, '').padStart(5, '0').slice(-5),
    };
    await ensureFonts([...texts, d.name, d.city, d.district, d.cat]);
    cv.width = 1100;
    cv.height = 820;
    drawSticker(ctx, d);
  } else {
    const c = data.cert;
    await ensureFonts([...texts, c.city, c.districts.join(''), location.host]);
    cv.width = 1080;
    cv.height = 1920;
    drawCertificate(ctx, { ...c, theme: opts.theme, siteTheme: data.siteTheme, slogan, badges, date: today() });
  }
  return new Promise((r) => cv.toBlob(r, 'image/png'));
}

function studioHTML(kind, data, opts) {
  const unlocked = data.badges.filter((b) => b.unlocked);
  return `<h3>${kind === 'sticker' ? `🏷️ ${esc(data.shop.name)}・打卡貼紙` : '🎫 洋流飄帶證'}</h3>
  <div class="studio">
    <div class="img-preview${kind === 'sticker' ? ' checker' : ''}"><img alt="圖卡預覽"><span class="studio-busy mono small" hidden>繪製中…</span></div>
    <div class="studio-controls">
      <fieldset class="field">
        <legend>視覺主題</legend>
        <div class="chip-list">${THEMES.map((t) => `<label class="chip-check"><input type="radio" name="theme" value="${t.id}" ${opts.theme === t.id ? 'checked' : ''}> ${t.emoji} ${t.name}</label>`).join('')}</div>
      </fieldset>
      <div class="field">
        <label class="field-label" for="stSlogan">口號</label>
        <select id="stSlogan">
          <option value="__none" ${opts.slogan === '__none' ? 'selected' : ''}>不加口號</option>
          ${SLOGANS.map((g) => `<optgroup label="${g.group}">${g.items.map((s) => `<option ${opts.slogan === s ? 'selected' : ''}>${s}</option>`).join('')}</optgroup>`).join('')}
        </select>
      </div>
      <div class="field">
        <label class="field-label" for="stCustom">或自訂一行短句（${CUSTOM_MAX} 字內，填了就會取代口號）</label>
        <input id="stCustom" maxlength="${CUSTOM_MAX}" value="${esc(opts.custom)}" placeholder="例：今天的咖啡特別好喝" autocomplete="off">
        <small class="hint"><span id="stCount">${Array.from(opts.custom).length}</span> / ${CUSTOM_MAX} 字</small>
      </div>
      <fieldset class="field">
        <legend>印上成就勳章（最多 3 個）</legend>
        ${unlocked.length ? `<div class="chip-list">${unlocked.map((b) => `<label class="chip-check"><input type="checkbox" name="badge" value="${b.id}" ${opts.badges.includes(b.id) ? 'checked' : ''}> ${b.emoji} ${esc(b.name)}</label>`).join('')}</div>`
          : '<p class="hint">還沒有解鎖勳章，登陸第一間店就能拿到「初次登陸」。</p>'}
      </fieldset>
    </div>
  </div>
  <div class="btn-row">
    <button class="btn primary" type="button" data-img-share hidden>📤 分享</button>
    <button class="btn" type="button" data-img-dl>⬇️ 下載</button>
    <button class="btn ghost" type="button" data-img-close>關閉</button>
  </div>
  <p class="hint">iPhone：按「分享」後選「儲存影像」，就能放進限動或貼文。</p>`;
}

async function openStudio(kind, data) {
  const saved = loadOpts();
  const unlockedIds = data.badges.filter((b) => b.unlocked).map((b) => b.id);
  const opts = {
    theme: THEMES.some((t) => t.id === saved.theme) ? saved.theme : 'zine',
    slogan: saved.slogan || (kind === 'sticker' ? '又登陸一間好店' : '一步一步點亮台灣'),
    custom: String(saved.custom || '').slice(0, CUSTOM_MAX),
    badges: kind === 'certificate' ? unlockedIds.slice(-3) : [],
  };
  const dlg = document.getElementById('imgDlg');
  dlg.innerHTML = studioHTML(kind, data, opts);
  const img = dlg.querySelector('img');
  const busy = dlg.querySelector('.studio-busy');
  const filename = kind === 'sticker' ? `yangliu-sticker-${data.shop.id}.png` : `yangliu-certificate-${Date.now()}.png`;
  const title = kind === 'sticker' ? `${data.shop.name}・打卡貼紙` : '洋流飄帶證';
  let token = 0;

  const refresh = async () => {
    const my = ++token;
    busy.hidden = false;
    const blob = await renderToBlob(kind, data, opts);
    if (my !== token || !blob) return;
    busy.hidden = true;
    current = { blob, filename, title };
    if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    img.dataset.url = URL.createObjectURL(blob);
    img.src = img.dataset.url;
    const file = new File([blob], filename, { type: 'image/png' });
    dlg.querySelector('[data-img-share]').hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
  };
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(refresh, 180); };

  dlg.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'theme') opts.theme = t.value;
    else if (t.id === 'stSlogan') { opts.slogan = t.value; }
    else if (t.name === 'badge') {
      const checked = [...dlg.querySelectorAll('input[name="badge"]:checked')].map((i) => i.value);
      if (checked.length > 3) { t.checked = false; toast('勳章最多選 3 個'); return; }
      opts.badges = checked;
    }
    saveOpts(opts);
    later();
  });
  dlg.querySelector('#stCustom').addEventListener('input', (e) => {
    opts.custom = Array.from(e.target.value).slice(0, CUSTOM_MAX).join('');
    dlg.querySelector('#stCount').textContent = Array.from(opts.custom).length;
    saveOpts(opts);
    later();
  });
  dlg.querySelector('[data-img-share]').onclick = async () => {
    if (!current) return;
    const file = new File([current.blob], current.filename, { type: 'image/png' });
    try { await navigator.share({ files: [file], title: current.title }); } catch (e) { if (e.name !== 'AbortError') downloadBlob(current.blob, current.filename); }
  };
  dlg.querySelector('[data-img-dl]').onclick = () => { if (current) downloadBlob(current.blob, current.filename); };
  dlg.querySelector('[data-img-close]').onclick = () => dlg.close();
  dlg.showModal();
  await refresh();
}

// app.js 啟動時呼叫；工作室的按鈕在每次開啟時綁定
export function bindImageDialog() {}

// ---------- 對外 API ----------

export function exportSticker(shop, badges = []) {
  return openStudio('sticker', { shop, badges });
}

export function exportCertificate({ shops, store, city, theme, badges = [] }) {
  const idSet = new Set(shops.map((s) => s.id));
  const stats = districtStats(shops, store, city);
  const districts = districtList(city).length ? districtList(city) : Object.keys(stats);
  const { all, unlocked } = computeUnlocks(shops, store);
  const cert = {
    city,
    districts,
    stats,
    landed: store.visitedIds().filter((id) => idSet.has(id)).length,
    total: shops.length,
    lit: districts.filter((d) => (stats[d]?.landed || 0) > 0).length,
    districtCount: districts.length,
    unlocked: unlocked.filter((u) => u.city === city),
    best: Math.max(0, ...all.filter((g) => g.city === city).map((g) => g.count)),
  };
  return openStudio('certificate', { cert, badges, siteTheme: theme });
}

// 測試用：直接把指定主題畫到 canvas
export const _draw = { drawSticker, drawCertificate };
