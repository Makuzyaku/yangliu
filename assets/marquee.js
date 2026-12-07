// 全站跑馬燈（[data-marquee]）
//
// iOS WebKit 的合成層有尺寸上限，原本「文字重複 8 次 × 兩組、整條一起位移 -50%」的寫法，
// 紅底大字那條會寬到近萬 px（3 倍螢幕上約 3 萬實體像素），捲動幾秒後就會卡死、貼圖消失變空白。
//
// 新做法：
//   1. 依容器寬度計算「剛好夠用」的重複次數：每組 .track-inner 只要不小於容器寬即可。
//   2. 等寬的 .track-inner 各自做 translate3d(0) → translate3d(-100%) 的動畫，
//      每個合成層只有一組的寬度，不再有超寬的單一層。
//      一般手機是兩組；若一組換算成實體像素會超過 iOS 的 4096px 上限
//      （例如大字、橫向的 3 倍螢幕），就改成更多組、每組更窄，一樣無縫循環。
//   3. 依實際寬度換算動畫秒數，讓不同螢幕的捲動速度一致。
//   4. 字型載入完成、螢幕寬度改變、從背景切回來時重新計算，避免卡住的動畫無法恢復。

const SPEED = { normal: 46, slow: 30 }; // 每秒移動的 CSS px
const MAX_LAYER_PX = 3600;              // 單一合成層的實體像素寬度上限（低於 iOS 的 4096，留安全餘裕）
const MAX_GROUPS = 12;

// ---------- 中間洋流條：依實際字型把字「看起來」置中在白帶上 ----------
// 不同裝置會用到不同字型（Noto Sans TC、PingFang TC…），字面在行內的高低位置都不一樣，
// 固定的位移只對某一種字型有效。這裡用 canvas 量出目前字型的實際筆畫上下緣，
// 分別替中文、英數、分隔符號算出位移量，讓三者的筆畫上下留白都對稱。
const SEP_RE = /^[\/／・•|｜]$/;
const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;
function segKind(ch) {
  if (SEP_RE.test(ch)) return 'sep';
  if (CJK_RE.test(ch)) return 'cjk';
  return /\s/.test(ch) ? 'space' : 'lat';
}
function fillSegments(span, text) {
  let cur = null;
  for (const ch of text) {
    const k = segKind(ch);
    if (k === 'space') { span.appendChild(document.createTextNode(ch)); cur = null; continue; }
    if (!cur || cur.dataset.k !== k) {
      cur = document.createElement('b');
      cur.className = `mq-seg mq-${k}`;
      cur.dataset.k = k;
      span.appendChild(cur);
    }
    cur.textContent += ch;
  }
}
let measureCtx;
function opticalShifts(sample, text) {
  const cs = getComputedStyle(sample);
  const size = parseFloat(cs.fontSize) || 40;
  const fallback = { cjk: -0.05 * size, lat: 0, sep: 0 };
  try {
    measureCtx ||= document.createElement('canvas').getContext('2d');
    const c = measureCtx;
    c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    c.textBaseline = 'alphabetic';
    const box = c.measureText('洋');
    if (!('actualBoundingBoxAscent' in box) || !('fontBoundingBoxAscent' in box)) return fallback;
    // line-height: 1 時，基線距離行頂 = (1em − 字型上緣 − 字型下緣) / 2 + 字型上緣
    const baseline = (size - box.fontBoundingBoxAscent - box.fontBoundingBoxDescent) / 2 + box.fontBoundingBoxAscent;
    const shift = (s) => {
      if (!s) return 0;
      const m = c.measureText(s);
      const inkCenter = baseline - (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
      return size / 2 - inkCenter;
    };
    const pick = (k) => Array.from(text).filter((ch) => segKind(ch) === k).join('');
    return { cjk: shift(pick('cjk')), lat: shift(pick('lat')), sep: shift(pick('sep')) };
  } catch {
    return fallback;
  }
}

function build(el) {
  const text = el.dataset.marquee || '';
  const centered = el.hasAttribute('data-marquee-center');
  const box = el.parentElement || el;
  const boxW = Math.ceil(box.getBoundingClientRect().width) || window.innerWidth || 390;

  // 先放一個單位量寬度
  el.textContent = '';
  const probe = document.createElement('div');
  probe.className = 'track-inner';
  const span = document.createElement('span');
  span.textContent = text;
  probe.appendChild(span);
  el.appendChild(probe);
  const unitW = Math.max(1, span.getBoundingClientRect().width);

  // 兩組時：每組寬度 ≥ 容器寬，移動過程中兩組就能蓋滿整條。
  // 一組太寬（超過合成層上限）時：縮小每組，改用 N 組，N 組總寬 ≥ 容器寬 + 一組寬。
  const dpr = window.devicePixelRatio || 1;
  let reps = Math.max(1, Math.ceil((boxW + 1) / unitW));
  let groups = 2;
  if (reps * unitW * dpr > MAX_LAYER_PX) {
    reps = Math.max(1, Math.floor(MAX_LAYER_PX / (unitW * dpr)));
    groups = Math.min(MAX_GROUPS, Math.ceil((boxW + 1) / (reps * unitW)) + 1);
  }
  const innerW = reps * unitW;
  const speed = el.classList.contains('slow') ? SPEED.slow : SPEED.normal;
  const dur = Math.max(4, innerW / speed);

  el.textContent = '';
  for (let k = 0; k < groups; k += 1) {
    const inner = document.createElement('div');
    inner.className = 'track-inner';
    if (k) inner.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < reps; i += 1) {
      const s = document.createElement('span');
      if (centered) fillSegments(s, text);
      else s.textContent = text;
      inner.appendChild(s);
    }
    el.appendChild(inner);
  }
  if (centered) {
    const sh = opticalShifts(el.querySelector('span'), text);
    for (const k of ['cjk', 'lat', 'sep']) el.style.setProperty(`--mq-${k}`, `${sh[k].toFixed(2)}px`);
  }
  el.style.setProperty('--marquee-dur', `${dur.toFixed(2)}s`);
  el.dataset.marqueeW = String(boxW);
  el.classList.add('marquee-ready');
}

function buildAll(force = false) {
  document.querySelectorAll('[data-marquee]').forEach((el) => {
    const boxW = Math.ceil((el.parentElement || el).getBoundingClientRect().width);
    if (force || el.dataset.marqueeW !== String(boxW)) build(el);
  });
}

// 重新掛上動畫（iOS 從背景切回、返回上一頁時，偶爾會停在原地）
function restart() {
  document.querySelectorAll('[data-marquee]').forEach((el) => {
    el.classList.remove('marquee-ready');
    void el.offsetWidth; // 強制重排，讓動畫從頭開始
    el.classList.add('marquee-ready');
  });
}

let started = false;
export function initMarquees() {
  buildAll(true);
  if (started) return;
  started = true;
  // 網路字型載入後字寬會改變，重新計算一次
  document.fonts?.ready?.then(() => buildAll(true)).catch(() => {});
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => buildAll(false), 200); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) buildAll(true); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') restart(); });
}
