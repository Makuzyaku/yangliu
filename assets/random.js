// 隨機靠岸（單抽）＋ 半日洋流散步（三站行程）

import { esc, pick, reducedMotion, shortDistrict } from './util.js';
import { districtList } from './map.js';

// 台北市 12 區相鄰表（依推薦優先順序）
const ADJ = {
  台北市: {
    北投區: ['士林區', '大同區', '中山區'],
    士林區: ['北投區', '中山區', '內湖區', '大同區'],
    內湖區: ['松山區', '南港區', '中山區', '士林區'],
    大同區: ['中山區', '中正區', '萬華區', '士林區'],
    中山區: ['大同區', '松山區', '大安區', '中正區', '內湖區', '士林區'],
    松山區: ['信義區', '中山區', '大安區', '內湖區', '南港區'],
    南港區: ['信義區', '松山區', '內湖區'],
    萬華區: ['中正區', '大同區'],
    中正區: ['大安區', '萬華區', '大同區', '中山區'],
    大安區: ['中正區', '信義區', '松山區', '中山區', '文山區'],
    信義區: ['大安區', '松山區', '南港區', '文山區'],
    文山區: ['大安區', '信義區'],
  },
};

const STATIONS = [
  { label: '第一站・吃飽再出發', cats: ['meal', 'snack', 'bistro', 'latenight'] },
  { label: '第二站・喝一杯歇歇腳', cats: ['cafe', 'dessert', 'bakery'] },
  { label: '第三站・逛逛小店', cats: ['bookstore', 'culture', 'lifestyle', 'oldhouse', 'arts'] },
];

let single = null;     // 單抽結果的店家 id
let walk = null;       // { city, district, picks: [{ id, from }] }
let avoidLanded = false;

// 從近到遠找有候選店家的區（廣度優先）
function districtOrder(city, start, allDistricts) {
  const adj = ADJ[city] || {};
  const seen = new Set([start]);
  const order = [start];
  for (let i = 0; i < order.length; i++) {
    for (const n of adj[order[i]] || []) if (!seen.has(n)) { seen.add(n); order.push(n); }
  }
  for (const d of allDistricts) if (!seen.has(d)) order.push(d);
  return order;
}

function pickStation(ctx, city, district, station, excludeId) {
  const all = ctx.shops().filter((s) => s.city === city);
  const districts = [...new Set(all.map((s) => s.district))];
  for (const d of districtOrder(city, district, districts)) {
    let cands = all.filter((s) => s.district === d && s.categories.some((c) => station.cats.includes(c)) && s.id !== excludeId);
    if (avoidLanded) {
      const fresh = cands.filter((s) => !ctx.store.isVisited(s.id));
      if (fresh.length) cands = fresh;
    }
    if (cands.length) return { id: pick(cands).id, from: d };
  }
  return null;
}

function buildWalk(ctx, city, district) {
  walk = { city, district, picks: STATIONS.map((st) => pickStation(ctx, city, district, st)) };
}

export function renderRandom(el, ctx) {
  const f = ctx.filters();
  const cityForWalk = f.city || '台北市';
  const listed = districtList(cityForWalk);
  const withShops = new Set(ctx.shops().filter((s) => s.city === cityForWalk).map((s) => s.district));
  // 只列出有店家的區；全部都沒有時才列出完整清單
  const districts = listed.filter((d) => withShops.has(d)).length ? listed.filter((d) => withShops.has(d)) : (listed.length ? listed : [...withShops]);
  const walkDistrict = (walk?.city === cityForWalk && walk.district) || (districts.includes(f.district) ? f.district : districts[0]);
  const byId = (id) => ctx.shops().find((s) => s.id === id);

  const singleShop = single ? byId(single) : null;
  const walkHtml = walk && walk.city === cityForWalk ? walk.picks.map((p, i) => {
    const s = p && byId(p.id);
    return `<li class="walk-stop">
      <div class="walk-head"><span class="walk-no mono">${i + 1}</span><b>${STATIONS[i].label}</b>
        <button class="btn small ghost" data-rand="reroll" data-i="${i}">🔄 換一間</button></div>
      ${s ? `${p.from !== walk.district ? `<p class="cross mono">⛵ 跨區航行 → ${esc(p.from)}</p>` : ''}${ctx.renderCard(s)}`
        : '<p class="empty">附近找不到這類店家，等大家投稿新航點吧！</p>'}
    </li>`;
  }).join('') : '';

  el.innerHTML = `
  <section class="panel">
    <h2 class="h2">戒慎恐懼・隨機靠岸！</h2>
    <p class="hint">依照「探索」目前的篩選條件抽一間：<b>${esc(ctx.filterSummary())}</b>（${ctx.filtered().length} 間）</p>
    <label class="check"><input type="checkbox" id="avoidLanded" ${avoidLanded ? 'checked' : ''}> 優先避開已登陸的店</label>
    <button class="btn primary huge" id="drawBtn">🎲 戒慎恐懼・隨機靠岸！</button>
    <div id="drawResult" class="draw-result" aria-live="polite">${singleShop ? ctx.renderCard(singleShop) : ''}</div>
  </section>
  <section class="panel">
    <h2 class="h2">半日洋流散步</h2>
    <p class="hint">選一個區，自動排好「吃飽 → 喝一杯 → 逛小店」三站。該區湊不齊時，會從隔壁區補上。</p>
    <div class="row">
      <select id="walkDistrict" aria-label="散步的行政區">${districts.map((d) => `<option ${d === walkDistrict ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>
      <button class="btn primary" id="walkBtn">🌊 ${walk ? '整條重抽' : '排一條散步路線'}</button>
    </div>
    ${walkHtml ? `<ol class="walk">${walkHtml}</ol>
      <button class="btn wide" id="walkFav">🧭 三站全部收入航圖</button>` : ''}
  </section>`;

  el.querySelector('#avoidLanded').onchange = (e) => { avoidLanded = e.target.checked; };

  el.querySelector('#drawBtn').onclick = () => {
    let cands = ctx.filtered();
    if (avoidLanded) {
      const fresh = cands.filter((s) => !ctx.store.isVisited(s.id));
      if (fresh.length) cands = fresh;
    }
    if (!cands.length) { ctx.toast('目前篩選沒有店家，先去「探索」放寬條件吧'); return; }
    const final = pick(cands);
    const box = el.querySelector('#drawResult');
    if (reducedMotion() || cands.length < 2) {
      single = final.id;
      box.innerHTML = ctx.renderCard(final);
      return;
    }
    const btn = el.querySelector('#drawBtn');
    btn.disabled = true;
    let n = 0;
    const timer = setInterval(() => {
      const s = pick(cands);
      box.innerHTML = `<div class="spinning"><span class="mono">${esc(shortDistrict(s.district))}</span> ${esc(s.name)}</div>`;
      if (++n >= 14) {
        clearInterval(timer);
        single = final.id;
        box.innerHTML = ctx.renderCard(final);
        box.firstElementChild?.classList.add('landed-anim');
        btn.disabled = false;
      }
    }, 65);
  };

  el.querySelector('#walkBtn').onclick = () => {
    buildWalk(ctx, cityForWalk, el.querySelector('#walkDistrict').value);
    renderRandom(el, ctx);
  };
  el.querySelector('#walkDistrict').onchange = (e) => {
    buildWalk(ctx, cityForWalk, e.target.value);
    renderRandom(el, ctx);
  };
  el.querySelectorAll('[data-rand="reroll"]').forEach((b) => {
    b.onclick = () => {
      const i = Number(b.dataset.i);
      const prev = walk.picks[i]?.id;
      walk.picks[i] = pickStation(ctx, walk.city, walk.district, STATIONS[i], prev) || walk.picks[i];
      renderRandom(el, ctx);
    };
  });
  const favBtn = el.querySelector('#walkFav');
  if (favBtn) {
    favBtn.onclick = () => {
      let added = 0;
      for (const p of walk.picks) if (p && !ctx.store.isFav(p.id)) { ctx.store.toggleFav(p.id); added++; }
      ctx.toast(added ? `已把 ${added} 間收入航圖 🧭` : '三站都已經在航圖裡了');
    };
  }
}
