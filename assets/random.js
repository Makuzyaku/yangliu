// 條件式隨機抽店盲盒 ＋ 半日洋流散步（三站行程）

import { esc, pick, reducedMotion, shortDistrict, CATEGORIES, CAT, catInfo, TAGS, TAG_EMOJI } from './util.js';
import { districtList } from './map.js';
import { TW_REGIONS } from './taiwan-districts.js';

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

let single = null;     // 盲盒抽中的店家 id
let box = null;        // 盲盒條件 { city, district, cat, tag }；第一次打開時沿用「探索」的篩選
let relaxedNote = '';  // 放寬了哪些條件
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

// 盲盒候選：符合縣市／行政區／類型／特色標籤
function boxCandidates(ctx, c) {
  return ctx.shops().filter((s) => (!c.city || s.city === c.city)
    && (!c.district || s.district === c.district)
    && (!c.cat || s.categories.includes(c.cat))
    && (!c.tag || s.tags.includes(c.tag)));
}

// 放寬順序：特色標籤 → 類型 → 行政區 → 縣市
const RELAX = [
  ['tag', '特色標籤'],
  ['cat', '類型'],
  ['district', '行政區'],
  ['city', '縣市'],
];

export function renderRandom(el, ctx) {
  const f = ctx.filters();
  if (!box) box = { city: f.city || '', district: f.district || '', cat: f.cat || '', tag: f.tag || '' };
  const cityForWalk = f.city || '台北市';
  const listed = districtList(cityForWalk);
  const withShops = new Set(ctx.shops().filter((s) => s.city === cityForWalk).map((s) => s.district));
  // 只列出有店家的區；全部都沒有時才列出完整清單
  const districts = listed.filter((d) => withShops.has(d)).length ? listed.filter((d) => withShops.has(d)) : (listed.length ? listed : [...withShops]);
  const walkDistrict = (walk?.city === cityForWalk && walk.district) || (districts.includes(f.district) ? f.district : districts[0]);
  const byId = (id) => ctx.shops().find((s) => s.id === id);

  // 盲盒條件選單
  const counts = ctx.shops().reduce((m, s) => m.set(s.city, (m.get(s.city) || 0) + 1), new Map());
  const boxDistricts = box.city ? districtList(box.city).filter((d) => ctx.shops().some((s) => s.city === box.city && s.district === d)) : [];
  const usedCats = [...new Set(ctx.shops().flatMap((s) => s.categories))].filter((c) => c !== 'other');
  const catIds = [...CATEGORIES.map((c) => c.id).filter((id) => usedCats.includes(id)), ...usedCats.filter((c) => !CAT[c])];
  const usedTags = [...new Set(ctx.shops().flatMap((s) => s.tags))];
  const tagIds = [...TAGS.map((t) => t.id).filter((t) => usedTags.includes(t)), ...usedTags.filter((t) => !TAG_EMOJI[t])];
  const n = boxCandidates(ctx, box).length;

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
    <h2 class="h2">🎁 戒慎恐懼・隨機靠岸！</h2>
    <p class="hint">先設定條件，再從符合的店家裡抽一間。</p>
    <div class="box-filters">
      <div class="field">
        <label class="field-label" for="bxCity">縣市</label>
        <select id="bxCity"><option value="">全台</option>${TW_REGIONS.map((g) => `<optgroup label="${g.region}">${g.cities.map(({ city }) => `<option value="${esc(city)}" ${box.city === city ? 'selected' : ''} ${counts.get(city) ? '' : 'disabled'}>${esc(city)}（${counts.get(city) || 0}）</option>`).join('')}</optgroup>`).join('')}</select>
      </div>
      <div class="field">
        <label class="field-label" for="bxDistrict">行政區</label>
        <select id="bxDistrict" ${box.city ? '' : 'disabled'}><option value="">${box.city ? '不限' : '先選縣市'}</option>${boxDistricts.map((d) => `<option ${box.district === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>
      </div>
      <div class="field">
        <label class="field-label" for="bxCat">類型</label>
        <select id="bxCat"><option value="">不限</option>${catIds.map((id) => { const ci = catInfo(id); return `<option value="${esc(id)}" ${box.cat === id ? 'selected' : ''}>${ci.emoji} ${esc(ci.label)}</option>`; }).join('')}</select>
      </div>
      <div class="field">
        <label class="field-label" for="bxTag">特色標籤</label>
        <select id="bxTag"><option value="">不限</option>${tagIds.map((t) => `<option value="${esc(t)}" ${box.tag === t ? 'selected' : ''}>${TAG_EMOJI[t] || '#'} ${esc(t)}</option>`).join('')}</select>
      </div>
    </div>
    <p class="box-count mono small">符合條件：<b>${n}</b> 間</p>
    <label class="check"><input type="checkbox" id="avoidLanded" ${avoidLanded ? 'checked' : ''}> 優先避開已登陸的店</label>
    <button class="btn primary huge" id="drawBtn">🎁 打開盲盒・隨機靠岸！</button>
    <div id="drawResult" class="draw-result" aria-live="polite">${relaxedNote ? `<p class="cross mono">${esc(relaxedNote)}</p>` : ''}${singleShop ? ctx.renderCard(singleShop) : ''}</div>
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
  const setBox = (patch) => { Object.assign(box, patch); single = null; relaxedNote = ''; renderRandom(el, ctx); };
  el.querySelector('#bxCity').onchange = (e) => setBox({ city: e.target.value, district: '' });
  el.querySelector('#bxDistrict').onchange = (e) => setBox({ district: e.target.value });
  el.querySelector('#bxCat').onchange = (e) => setBox({ cat: e.target.value });
  el.querySelector('#bxTag').onchange = (e) => setBox({ tag: e.target.value });

  const drawFrom = (cands) => {
    if (avoidLanded) {
      const fresh = cands.filter((s) => !ctx.store.isVisited(s.id));
      if (fresh.length) cands = fresh;
    }
    const final = pick(cands);
    const out = el.querySelector('#drawResult');
    const note = relaxedNote ? `<p class="cross mono">${esc(relaxedNote)}</p>` : '';
    if (reducedMotion() || cands.length < 2) {
      single = final.id;
      out.innerHTML = note + ctx.renderCard(final);
      return;
    }
    const btn = el.querySelector('#drawBtn');
    btn.disabled = true;
    let k = 0;
    const timer = setInterval(() => {
      const s = pick(cands);
      out.innerHTML = `<div class="spinning"><span class="gift" aria-hidden="true">🎁</span><span class="mono">${esc(shortDistrict(s.district))}</span> ${esc(s.name)}</div>`;
      if (++k >= 14) {
        clearInterval(timer);
        single = final.id;
        out.innerHTML = note + ctx.renderCard(final);
        out.querySelector('.card')?.classList.add('landed-anim');
        btn.disabled = false;
      }
    }, 65);
  };

  el.querySelector('#drawBtn').onclick = () => {
    relaxedNote = '';
    const cands = boxCandidates(ctx, box);
    if (cands.length) { drawFrom(cands); return; }
    // 沒有符合的店家：友善提示＋放寬條件
    const next = RELAX.find(([k]) => box[k]);
    const out = el.querySelector('#drawResult');
    out.innerHTML = `<div class="empty-box">
      <p>🌊 這組條件下還沒有店家。</p>
      ${next ? `<button class="btn primary" type="button" id="relaxBtn">放寬條件再抽一次（拿掉「${next[1]}」）</button>` : '<p class="hint">目前網站上還沒有店家。</p>'}
    </div>`;
    out.querySelector('#relaxBtn')?.addEventListener('click', () => {
      const tmp = { ...box };
      const dropped = [];
      for (const [k, label] of RELAX) {
        if (!tmp[k]) continue;
        tmp[k] = '';
        if (k === 'city') tmp.district = '';
        dropped.push(label);
        if (boxCandidates(ctx, tmp).length) break;
      }
      const cands2 = boxCandidates(ctx, tmp);
      if (!cands2.length) { ctx.toast('放寬後還是沒有店家，等大家投稿新航點吧！'); return; }
      Object.assign(box, tmp);
      relaxedNote = `已放寬條件：拿掉${dropped.map((d) => `「${d}」`).join('、')}`;
      renderRandom(el, ctx);
      drawFrom(cands2);
    });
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
