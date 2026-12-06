// Canvas 圖卡：「洋流飄帶證」（直式 1080×1920）與「單店打卡貼紙」（透明 PNG）
// 產生後先顯示預覽，使用者再按一次「分享」才會叫出系統分享選單（iOS 需要這一下點擊）。

import { drawRibbon, computeUnlocks, CANVAS_FONTS, RW, UNLOCK_AT } from './ribbons.js';
import { layoutFor, districtList, districtStats, litLevel, TILE, STEP, PAD } from './map.js';
import { catInfo, shortDistrict, downloadBlob, toast } from './util.js';

const PAL = {
  light: { bg: '#F7F4EC', ink: '#141414', card: '#FFFDF7', strip: '#141414', stripText: '#F7F4EC', muted: '#5B574E', lv: ['#F7F4EC', '#7EC8E3', '#E84A27'], tileText: '#141414' },
  dark: { bg: '#0D1F3C', ink: '#F3EBD6', card: '#12284A', strip: '#060F1F', stripText: '#E5B95C', muted: '#B9C2D0', lv: ['#1C355C', '#7EC8E3', '#E84A27'], tileText: '#141414' },
};
const ACCENT = '#E84A27';
const STRIP_TEXT = 'TÂI-UÂN • THE GREAT CURRENT • ';

const font = (weight, size, kind = 'cjk') => `${weight} ${size}px ${CANVAS_FONTS[kind]}`;

async function ensureFonts(texts) {
  if (!document.fonts?.load) return;
  const sample = texts.join('');
  try {
    await Promise.all([
      document.fonts.load('900 40px "Noto Sans TC"', sample),
      document.fonts.load('700 40px "Noto Sans TC"', sample),
      document.fonts.load('700 20px "JetBrains Mono"', sample),
    ]);
  } catch { /* 字型載入失敗就用系統字 */ }
}

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function repeatText(ctx, text, y, width, startX = 0) {
  const w = ctx.measureText(text).width || 100;
  for (let x = startX; x < width; x += w) ctx.fillText(text, x, y);
}

function strip(ctx, p, y, h, W) {
  ctx.fillStyle = p.strip;
  ctx.fillRect(0, y, W, h);
  ctx.fillStyle = p.stripText;
  ctx.font = font(700, Math.round(h * 0.45), 'mono');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  repeatText(ctx, STRIP_TEXT, y + h / 2, W, -20);
}

function band(ctx, y, h, W, text, size) {
  ctx.fillStyle = ACCENT;
  ctx.fillRect(0, y, W, h);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, y + 10, W, 4);
  ctx.fillRect(0, y + h - 14, W, 4);
  ctx.fillStyle = '#141414';
  ctx.font = font(900, size);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  repeatText(ctx, text, y + h / 2 + 2, W, -40);
}

function drawTileMap(ctx, p, city, stats, cx, y, maxW, maxH) {
  const layout = layoutFor(city);
  if (!layout) return 0;
  const unitW = PAD * 2 + layout.cols * STEP;
  const unitH = PAD * 2 + layout.rows * STEP;
  const s = Math.min(maxW / unitW, maxH / unitH);
  const x = cx - (unitW * s) / 2;
  for (const { key: d, c, r } of layout.tiles) {
    const tx = x + (PAD + c * STEP) * s;
    const ty = y + (PAD + r * STEP) * s;
    const size = TILE * s;
    const st = stats[d] || { landed: 0, total: 0 };
    ctx.fillStyle = p.ink === '#141414' ? '#141414' : '#000000';
    rrect(ctx, tx + 6, ty + 6, size, size, 10);
    ctx.fill();
    ctx.fillStyle = p.lv[litLevel(st.landed)];
    rrect(ctx, tx, ty, size, size, 10);
    ctx.fill();
    ctx.strokeStyle = p.ink === '#141414' ? '#141414' : '#E5B95C';
    ctx.lineWidth = 4;
    ctx.stroke();
    const textColor = litLevel(st.landed) === 0 && p.bg !== '#F7F4EC' ? '#F3EBD6' : '#141414';
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(900, Math.round((Array.from(shortDistrict(d)).length >= 3 ? 15 : 19) * s));
    ctx.fillText(shortDistrict(d), tx + size / 2, ty + size * 0.42);
    ctx.font = font(700, Math.round(12 * s), 'mono');
    ctx.fillText(`${st.landed}/${st.total}`, tx + size / 2, ty + size * 0.76);
  }
  return unitH * s;
}

function statBox(ctx, p, x, y, w, h, big, small, label) {
  ctx.fillStyle = '#000000';
  rrect(ctx, x + 10, y + 10, w, h, 16);
  ctx.fill();
  ctx.fillStyle = p.card;
  rrect(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = p.ink;
  ctx.font = font(700, 92, 'mono');
  const bigW = ctx.measureText(big).width;
  ctx.font = font(700, 40, 'mono');
  const smallW = small ? ctx.measureText(small).width : 0;
  const startX = x + w / 2 - (bigW + smallW) / 2;
  ctx.textAlign = 'left';
  ctx.font = font(700, 92, 'mono');
  ctx.fillText(big, startX, y + 118);
  if (small) {
    ctx.font = font(700, 40, 'mono');
    ctx.fillStyle = p.muted;
    ctx.fillText(small, startX + bigW, y + 118);
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = p.ink;
  ctx.font = font(900, 34);
  ctx.fillText(label, x + w / 2, y + h - 34);
}

// ---------- 預覽與分享 ----------

let current = null;

async function showPreview(canvas, filename, title) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) { toast('產生圖片失敗'); return; }
  current = { blob, filename, title };
  const dlg = document.getElementById('imgDlg');
  const img = dlg.querySelector('img');
  if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
  img.dataset.url = URL.createObjectURL(blob);
  img.src = img.dataset.url;
  dlg.querySelector('h3').textContent = title;
  dlg.querySelector('.img-preview').classList.toggle('checker', filename.includes('sticker'));
  const file = new File([blob], filename, { type: 'image/png' });
  dlg.querySelector('[data-img-share]').hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
  dlg.showModal();
}

export function bindImageDialog() {
  const dlg = document.getElementById('imgDlg');
  dlg.querySelector('[data-img-share]').onclick = async () => {
    if (!current) return;
    const file = new File([current.blob], current.filename, { type: 'image/png' });
    try {
      await navigator.share({ files: [file], title: current.title });
    } catch (e) {
      if (e.name !== 'AbortError') downloadBlob(current.blob, current.filename);
    }
  };
  dlg.querySelector('[data-img-dl]').onclick = () => {
    if (current) downloadBlob(current.blob, current.filename);
  };
  dlg.querySelector('[data-img-close]').onclick = () => dlg.close();
}

// ---------- 洋流飄帶證 ----------

export async function exportCertificate({ shops, store, city, theme }) {
  const p = PAL[theme] || PAL.light;
  const W = 1080;
  const H = 1920;
  const idSet = new Set(shops.map((s) => s.id));
  const landed = store.visitedIds().filter((id) => idSet.has(id)).length;
  const stats = districtStats(shops, store, city);
  const districts = districtList(city).length ? districtList(city) : Object.keys(stats);
  const lit = districts.filter((d) => (stats[d]?.landed || 0) > 0).length;
  const { all, unlocked } = computeUnlocks(shops, store);
  const shownUnlocked = unlocked.filter((u) => u.city === city);
  const today = new Date().toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });
  const bandText = '洋流 / 台北順起來 / KEEP FLOWING / ';

  await ensureFonts([`洋流飄帶證已登陸點亮的區洋流飄帶再間就能解鎖第一條${city}地圖`, bandText, STRIP_TEXT, districts.join(''),
    '黑潮航海順流而行虎爺保庇戒慎恐懼⚓×0123456789/', location.host]);

  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, W, H);

  // 深色模式：星點
  if (theme === 'dark') {
    ctx.fillStyle = 'rgba(229,185,92,.55)';
    for (let i = 0; i < 90; i++) {
      const sx = (i * 397) % W;
      const sy = 260 + ((i * 677) % (H - 400));
      ctx.beginPath();
      ctx.arc(sx, sy, (i % 3) + 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  strip(ctx, p, 0, 64, W);
  band(ctx, 64, 124, W, bandText, 58);
  strip(ctx, p, 188, 48, W);

  // 外框
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 236, W - 48, H - 236 - 64);

  ctx.fillStyle = p.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = font(900, 130);
  ctx.fillText('洋流飄帶證', W / 2, 400);
  ctx.font = font(700, 26, 'mono');
  ctx.fillStyle = p.muted;
  ctx.fillText('CERTIFICATE OF THE GREAT CURRENT', W / 2, 448);

  const bw = 300;
  const gap = 30;
  const bx = (W - (bw * 3 + gap * 2)) / 2;
  statBox(ctx, p, bx, 490, bw, 210, String(landed), `/${shops.length}`, '已登陸 ⚓️');
  statBox(ctx, p, bx + bw + gap, 490, bw, 210, String(lit), `/${districts.length}`, '點亮的區');
  statBox(ctx, p, bx + (bw + gap) * 2, 490, bw, 210, String(shownUnlocked.length), '', '洋流飄帶');

  ctx.fillStyle = p.ink;
  ctx.font = font(900, 40);
  ctx.textAlign = 'center';
  ctx.fillText(`${city}點亮地圖`, W / 2, 790);
  const mapH = drawTileMap(ctx, p, city, stats, W / 2, 820, 620, 500);

  // 飄帶
  const ry = 820 + mapH + 70;
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(80, ry - 18);
  ctx.quadraticCurveTo(W / 2, ry + 10, W - 80, ry - 18);
  ctx.stroke();
  const shown = shownUnlocked.slice(0, 6);
  if (shown.length) {
    const rg = 40;
    const scale = Math.min(1.3, (900 - (shown.length - 1) * rg) / (shown.length * RW));
    const rw = RW * scale;
    const startX = (W - (shown.length * rw + (shown.length - 1) * rg)) / 2;
    shown.forEach((u, i) => drawRibbon(ctx, u.style, u.district, u.count, startX + i * (rw + rg), ry, scale));
  } else {
    const best = Math.max(0, ...all.filter((g) => g.city === city).map((g) => g.count));
    ctx.fillStyle = p.ink;
    ctx.font = font(900, 44);
    ctx.textAlign = 'center';
    ctx.fillText(`再登陸 ${UNLOCK_AT - best} 間`, W / 2, ry + 110);
    ctx.font = font(700, 34);
    ctx.fillStyle = p.muted;
    ctx.fillText('就能解鎖第一條洋流飄帶', W / 2, ry + 165);
  }

  ctx.fillStyle = p.muted;
  ctx.textAlign = 'center';
  ctx.font = font(700, 26, 'mono');
  ctx.fillText(`ISSUED ${today} · 25.0375°N 121.5644°E`, W / 2, H - 140);
  ctx.fillText(location.host || 'yangliu', W / 2, H - 100);
  strip(ctx, p, H - 64, 64, W);

  await showPreview(cv, `yangliu-certificate-${Date.now()}.png`, '洋流飄帶證');
}

// ---------- 單店打卡貼紙 ----------

function fitName(ctx, name, maxW) {
  for (let size = 120; size >= 64; size -= 4) {
    ctx.font = font(900, size);
    if (ctx.measureText(name).width <= maxW) return { lines: [name], size };
  }
  const chars = Array.from(name);
  const mid = Math.ceil(chars.length / 2);
  const lines = [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
  for (let size = 80; size >= 36; size -= 4) {
    ctx.font = font(900, size);
    if (lines.every((l) => ctx.measureText(l).width <= maxW)) return { lines, size };
  }
  return { lines, size: 36 };
}

export async function exportSticker(shop) {
  const cat = catInfo((shop.categories && shop.categories[0]) || shop.category);
  const today = new Date().toLocaleDateString('zh-TW', { timeZone: 'Asia/Taipei' });
  const meta = `${shop.district} · ${cat ? `${cat.emoji} ${cat.label}` : ''} · ${today}`;
  await ensureFonts([shop.name, meta, '已登陸⚓️LANDED', STRIP_TEXT]);

  const cv = document.createElement('canvas');
  cv.width = 1100;
  cv.height = 820;
  const ctx = cv.getContext('2d');
  ctx.translate(550, 410);
  ctx.rotate((-3.5 * Math.PI) / 180);
  const w = 920;
  const h = 600;
  const x = -w / 2;
  const y = -h / 2;

  ctx.fillStyle = '#141414';
  rrect(ctx, x + 20, y + 20, w, h, 30);
  ctx.fill();

  ctx.save();
  rrect(ctx, x, y, w, h, 30);
  ctx.clip();
  ctx.fillStyle = '#F7F4EC';
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = ACCENT;
  ctx.fillRect(x, y, w, 128);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y + 14, w, 5);
  ctx.fillRect(x, y + 110, w, 5);
  ctx.fillStyle = '#141414';
  ctx.font = font(900, 62);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('已登陸 ⚓️ LANDED', 0, y + 66);

  const { lines, size } = fitName(ctx, shop.name, w - 100);
  ctx.font = font(900, size);
  const lh = size * 1.12;
  const areaTop = y + 128;
  const areaH = h - 128 - 96 - 70;
  const cy = areaTop + areaH / 2 + 6;
  lines.forEach((l, i) => ctx.fillText(l, 0, cy + (i - (lines.length - 1) / 2) * lh));

  ctx.font = font(700, 36);
  ctx.fillStyle = '#5B574E';
  ctx.fillText(meta, 0, y + h - 96 - 40);

  ctx.fillStyle = '#141414';
  ctx.fillRect(x, y + h - 96, w, 96);
  ctx.fillStyle = '#F7F4EC';
  ctx.font = font(700, 34, 'mono');
  ctx.textAlign = 'left';
  repeatText(ctx, STRIP_TEXT, y + h - 48, x + w, x - 10);
  ctx.restore();

  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 10;
  rrect(ctx, x, y, w, h, 30);
  ctx.stroke();

  await showPreview(cv, `yangliu-sticker-${shop.id}.png`, `${shop.name}・打卡貼紙`);
}
