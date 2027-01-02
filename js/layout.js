// ページ上の配置の計算。x,y は部品の中心(ページの幅・高さに対する割合)、w は幅(ページ幅に対する割合)。
import { DESIGNS } from './designs.js';

export const ratioOf = page => page?.wide ? 2 / 3 : 3 / 2; // 高さ / 幅(横長のアルバムは wide)
export const COUNTS = [1, 2, 4, 6, 9];
const GRIDS = { 1: [1, 1], 2: [1, 2], 4: [2, 2], 6: [2, 3], 9: [3, 3] }; // 縦長のページの 列, 行
const PAD_Y = 0.05;
const shape = (page, n = page.grid) => { const g = GRIDS[n] || GRIDS[4]; return page.wide ? [g[1], g[0]] : g; };

export function slots(page) {
  const [cols, rows] = shape(page), PAD_X = (DESIGNS[page.design] || DESIGNS.plain).side;
  const cw = (1 - PAD_X * 2) / cols, ch = (1 - PAD_Y * 2) / rows;
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    out.push({ x: PAD_X + cw * (c + 0.5), y: PAD_Y + ch * (r + 0.5), cw, ch });
  }
  return out;
}

// aspect = 幅 / 高さ
export function fitWidth(aspect, slot, ratio) {
  return Math.min(slot.cw * 0.9, slot.ch * ratio * 0.82 * aspect);
}

// ページの貼り方 mode: 'grid' = 決めた枚数(grid)のマスに1つずつ / 'free' = 好きなだけ、好きな位置と大きさで
export const isFree = page => page.mode === 'free';
const near = (a, b) => Math.abs(a - b) < 1e-3;

// その位置にいちばん近いマスの番号
export function slotAt(page, x, y) {
  const d = slots(page).map(s => ((x - s.x) / s.cw) ** 2 + ((y - s.y) / s.ch) ** 2);
  return d.indexOf(Math.min(...d));
}
function put(page, place, slot, aspect) {
  const s = slots(page)[slot];
  Object.assign(place, { x: s.x, y: s.y, r: 0, w: fitWidth(aspect, s, ratioOf(page)) });
}
function freeSlot(page) {
  const used = new Set(page.places.map(p => slotAt(page, p.x, p.y)));
  const i = slots(page).findIndex((_, n) => !used.has(n));
  return i < 0 ? null : i;
}

// 「好きなだけ」のページで、いまある品からなるべく離れた場所を探す
const room = page => page.wide ? { cw: 0.26, ch: 0.4 } : { cw: 0.36, ch: 0.26 };
function openSpot(page) {
  let best = null, far = -1;
  for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
    const x = 0.2 + c * 0.15, y = 0.15 + r * 0.7 / 6;
    const d = Math.min(9, ...page.places.map(p => Math.hypot(p.x - x, (p.y - y) * ratioOf(page))));
    if (d > far + 1e-9) { far = d; best = { x, y }; }
  }
  return best;
}

// いまのページに置く。枚数を決めたページがいっぱいなら、後ろにある枚数を決めたページの空き、それもなければ新しいページに置く。
// 置いたページ番号を返す。
export function autoPlace(album, fromPage, item, makeId) {
  const at = Math.max(0, fromPage), here = album.pages[at], place = { id: makeId(), item: item.id, r: 0, b: true };
  if (here && isFree(here)) {
    here.places.push(Object.assign(place, openSpot(here), { w: fitWidth(item.aspect, room(here), ratioOf(here)) }));
    return at;
  }
  let i = at;
  for (; i < album.pages.length; i++) if (!isFree(album.pages[i]) && freeSlot(album.pages[i]) !== null) break;
  if (i >= album.pages.length) { i = album.pages.length; album.pages.push(newPage(makeId, here)); }
  const page = album.pages[i];
  put(page, place, freeSlot(page), item.aspect); page.places.push(place);
  return i;
}

export function newPage(makeId, like) {
  return { id: makeId(), paper: like?.paper || 'sumi', mode: like?.mode || 'grid', grid: like?.grid || 4, design: like?.design || 'plain', wide: !!like?.wide, places: [], notes: [] };
}

// 枚数を決めたページで、品を別のマスへ動かす。そこに品があれば入れ替える。
export function swapTo(page, id, slot, aspectOf) {
  const p = page.places.find(x => x.id === id), from = slotAt(page, p.x, p.y);
  const other = page.places.find(x => x !== p && slotAt(page, x.x, x.y) === slot);
  put(page, p, slot, aspectOf(p.item));
  if (other) put(page, other, from, aspectOf(other.item));
}

// 品を from ページから to ページの (x, y) へ動かす(同じページでもよい)。
// 枚数を決めたページで品のあるマスに落としたら、その品と入れ替える。
export function moveTo(album, from, id, to, x, y, aspectOf) {
  const src = album.pages[from], dst = album.pages[to], p = src.places.find(q => q.id === id);
  if (src === dst) { if (isFree(src)) Object.assign(p, { x, y }); else swapTo(src, id, slotAt(src, x, y), aspectOf); return; }
  const old = { x: p.x, y: p.y, w: p.w }, oldSlot = slotAt(src, p.x, p.y);
  src.places = src.places.filter(q => q !== p);
  if (isFree(dst)) Object.assign(p, { x, y });
  else {
    const slot = slotAt(dst, x, y), other = dst.places.find(q => slotAt(dst, q.x, q.y) === slot);
    put(dst, p, slot, aspectOf(p.item));
    if (other) {
      dst.places = dst.places.filter(q => q !== other);
      if (isFree(src)) Object.assign(other, old, { r: 0 }); else put(src, other, oldSlot, aspectOf(other.item));
      src.places.push(other);
    }
  }
  dst.places.push(p);
}

export function setFree(page) { page.mode = 'free'; }

// 決めた枚数の貼り方にする。入りきらない品は消さず、すぐ後ろに同じ設定のページを足して順番どおり移す。足したページ数を返す。
export function setGrid(album, at, n, aspectOf, makeId) {
  const page = album.pages[at], rows = shape(page, isFree(page) ? n : page.grid)[1];
  const row = p => Math.min(rows - 1, Math.floor(p.y * rows));
  const all = [...page.places].sort((a, b) => row(a) - row(b) || a.x - b.x);
  page.mode = 'grid'; page.grid = n;
  let added = 0;
  for (let i = 0; i === 0 || i < all.length; i += n) {
    let pg = page;
    if (i) { pg = newPage(makeId, page); album.pages.splice(at + ++added, 0, pg); }
    pg.places = all.slice(i, i + n);
    pg.places.forEach((p, k) => put(pg, p, k, aspectOf(p.item)));
  }
  return added;
}

// ページの見た目を変える。デザインごとに余白が違うので、枚数を決めたページの品はマスに合わせ直す。
export function setDesign(page, design, aspectOf) {
  const at = isFree(page) ? [] : page.places.map(p => slotAt(page, p.x, p.y));
  page.design = design;
  at.forEach((s, i) => put(page, page.places[i], s, aspectOf(page.places[i].item)));
}

// 余白の文字を、別のページへ移す
export function moveNote(album, from, id, to, x, y) {
  const n = album.pages[from].notes.find(q => q.id === id);
  Object.assign(n, { x, y });
  if (from !== to) { album.pages[from].notes = album.pages[from].notes.filter(q => q !== n); album.pages[to].notes.push(n); }
}

// 切り抜きを直して縦横比が変わったとき、マスに合わせ直す
export function refit(page, id, aspect) {
  if (!isFree(page)) for (const p of page.places) if (p.item === id) put(page, p, slotAt(page, p.x, p.y), aspect);
}

// 貼り方の設定がなかった頃のページに設定をつける。マスにぴったり並んでいれば枚数を決めたページ、
// 動かしたり大きさを変えたりしてあれば「好きなだけ」とみなす。位置や大きさは変えない。
export function upgrade(page, aspectOf) {
  page.notes ||= [];
  if (page.mode) return;
  if (!GRIDS[page.grid]) page.grid = 4;
  const ss = slots(page), used = new Set();
  const tidy = page.places.every(p => {
    const n = slotAt(page, p.x, p.y), s = ss[n], ok = !used.has(n) && near(p.x, s.x) && near(p.y, s.y) && near(p.r, 0) && near(p.w, fitWidth(aspectOf(p.item), s, ratioOf(page)));
    used.add(n); return ok;
  });
  page.mode = tidy ? 'grid' : 'free';
}
