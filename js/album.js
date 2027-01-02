import { $, h, phrases, show, sheet, confirmSheet, toast, fail } from './ui.js';
import { S, uid, thumb, saveAlbums, addItem, aspectOf, editItem, deleteItem, recut, placedIds } from './state.js';
import { ratioOf, COUNTS, autoPlace, newPage, isFree, slots, slotAt, moveTo, moveNote, setFree, setGrid, setDesign } from './layout.js';
import { DESIGNS, PAPERS, INKS } from './designs.js';
import { compose, sticker, free, withEffect } from './image.js';
import { EFFECTS } from './effects.js';
import { cutPhotos, cutAgain } from './cut.js';
import { getImage } from './db.js';
import { pickPhotos, goHome } from './app.js';

const stage = $('stage');
let A = null, at = 0, editing = false, sel = null, busy = false;
const els = new Map(); // ページ番号 → 画面上のページ
const calm = matchMedia('(prefers-reduced-motion:reduce)');

export function openAlbum(album, page = album.last) {
  A = album; at = Math.min(Math.max(0, page), A.pages.length - 1); setEdit(false); setBare(false); show('album'); rebuild();
}
// 画面に出すページの大きさと並べ方。two=2ページ表示、stack=上下に並べる(横長のアルバムを縦持ちで見るときなど、大きく見える方を選ぶ)
let geo = { w: 0, h: 0, two: false, stack: false };
function size() {
  const r = stage.getBoundingClientRect(), q = ratioOf(A.pages[0]), two = !!A.spread && !editing;
  let w = Math.min(r.width - 28, (r.height - 20) / q), stack = false;
  if (two) {
    const side = Math.min((r.width - 16) / 2, (r.height - 20) / q), pile = Math.min(r.width - 28, (r.height - 16) / 2 / q);
    stack = pile > side; w = Math.max(side, pile);
  }
  geo = { w, h: w * q, two, stack };
  stage.style.setProperty('--pw', w + 'px'); stage.style.setProperty('--ph', w * q + 'px');
}
const unit = () => geo.two ? 2 : 1;                      // 一度にめくるページ数
const shown = () => geo.two ? [at, at + 1] : [at];       // いま見えているページ
addEventListener('resize', () => { if (A && !$('album').hidden) rebuild(); });

// ---- ページを描く ----
function clearEl(e) { e.querySelectorAll('canvas').forEach(free); e.remove(); }
function rebuild() { for (const e of els.values()) clearEl(e); els.clear(); size(); settle(); }
function settle() {
  const u = unit(); at -= at % u;
  for (const [i, e] of els) if (i < at - u || i >= at + 2 * u || !A.pages[i]) { clearEl(e); els.delete(i); }
  for (let i = at - u; i < at + 2 * u; i++) if (A.pages[i] && !els.has(i)) { const e = makePage(i); els.set(i, e); stage.append(e); }
  for (const [i, e] of els) {
    const on = shown().includes(i);
    e.style.transform = geo.two || calm.matches || i >= at ? '' : 'rotateY(-100deg)';
    e.style.zIndex = 10 - Math.abs(i - at); e.style.visibility = on ? '' : 'hidden'; e.inert = !on; e.style.opacity = ''; e.style.setProperty('--shade', 0);
  }
  const n = A.pages.length;
  $('albumTitle').textContent = A.title; $('pageNo').textContent = pageText(at);
  $('scrub').max = n; $('scrub').value = at + 1; $('scrub').disabled = n <= u;
  $('spreadBtn').textContent = A.spread ? '1ページ' : '2ページ'; $('spreadBtn').setAttribute('aria-label', A.spread ? '1ページずつ見る' : '2ページ並べて見る');
}
const pageText = i => { const n = A.pages.length; i -= i % unit(); return geo.two && i + 1 < n ? `${i + 1}–${i + 2} / ${n}` : `${i + 1} / ${n}`; };
$('spreadBtn').onclick = () => { if (busy) return; A.spread = !A.spread; saveAlbums().catch(fail); rebuild(); };
// 眺めている間に紙の余白を押すと、上下のボタンを消したり出したりする
function setBare(on) { $('album').classList.toggle('bare', on); }
function makePage(i) {
  const p = A.pages[i], left = geo.two && !geo.stack && i % 2 === 0;
  const e = h('div', { className: 'page', 'data-paper': p.paper, 'data-design': p.design || 'plain', 'data-bind': left ? 'right' : 'left' });
  if (geo.two) { // 2ページ表示の位置と、めくるときの軸(合わせ目)
    const d = i % 2 ? .5 : -.5;
    e.style.setProperty(geo.stack ? '--oy' : '--ox', d * (geo.stack ? geo.h : geo.w) + 'px');
    e.style.transformOrigin = geo.stack ? (i % 2 ? '50% 0' : '50% 100%') : (i % 2 ? '0 50%' : '100% 50%');
  }
  if (editing && !isFree(p)) e.append(...slots(p).map(s => h('div', { className: 'slot', style: { left: (s.x - s.cw / 2) * 100 + '%', top: (s.y - s.ch / 2) * 100 + '%', width: s.cw * 100 + '%', height: s.ch * 100 + '%' } })));
  else if (!p.places.length && !p.notes.length) e.append(h('div', { className: 'emptypage' }, '「写真を追加」で、ここに並んでいく'));
  for (const pl of p.places) if (S.items.has(pl.item) && pl.id !== lifted?.id) e.append(makePlace(pl));
  for (const n of p.notes) if (n.id !== lifted?.id) e.append(makeNote(n));
  return e;
}
// 余白に書いた文字
function makeNote(n) {
  const e = h('div', { className: n.l ? 'note label' : 'note', 'data-id': n.id }, n.t);
  posNote(e, n); return e;
}
function posNote(e, n) {
  e.style.left = n.x * 100 + '%'; e.style.top = n.y * 100 + '%'; e.style.fontSize = n.s * 100 + 'cqw';
  e.style.setProperty('--r', n.r + 'deg'); e.style.setProperty('--ink', (INKS[n.c] || INKS.auto)[1]);
}
const posAny = (e, q) => q.item ? pos(e, q) : posNote(e, q);
function makePlace(pl) {
  const it = S.items.get(pl.item);
  const img = h('img', { src: thumb(it.id), alt: '', draggable: false });
  const e = h('div', { className: 'place', 'data-id': pl.id, tabIndex: 0, role: 'button', 'aria-label': it.name || '名前なしの品',
    onkeydown: k => { if (k.key === 'Enter') tap(pl.id); } }, img, A.names && it.name ? h('div', { className: 'cap' }, phrases(it.name)) : null);
  pos(e, pl); sharp(e, pl, img); return e;
}
function pos(e, pl) {
  const it = S.items.get(pl.item); if (!it) return;
  e.style.left = pl.x * 100 + '%'; e.style.top = pl.y * 100 + '%'; e.style.width = pl.w * 100 + '%';
  e.style.aspectRatio = it.aspect; e.style.setProperty('--r', pl.r + 'deg');
}
// 先に小さい画像を出しておき、きれいな画像ができたら差し替える
async function sharp(e, pl, old) {
  try {
    const it = S.items.get(pl.item), px = pl.w * geo.w * Math.min(3, devicePixelRatio || 1) / Math.min(1, it.aspect);
    const im = await getImage(pl.item); if (!im) return;
    const c = await compose(im, Math.min(1200, Math.max(200, px)));
    const s = sticker(c, pl.b); free(c);
    const host = old.parentNode;
    if (!host || !e.closest('#stage') && !e.closest('.page')) free(s); else { old.replaceWith(s); }
  } catch (x) { console.error(x); }
}
function redrawPage(i = at) { const e = els.get(i); if (e) { clearEl(e); els.delete(i); } settle(); if (sel) mark(); }

// ---- めくる ----
// t: 0=めくる前 1=めくり終わり。dir 1=次へ -1=前へ(前へは t が 1→0 に動く)
let t0 = 0;
function turning(dir, t) {
  t0 = t;
  const show = (e, shade) => { if (e) { e.style.visibility = ''; e.style.setProperty('--shade', shade); } };
  if (!geo.two) {
    const top = els.get(dir > 0 ? at : at - 1), under = els.get(dir > 0 ? at + 1 : at);
    show(top, 0); show(under, (1 - t) * .35); top.style.zIndex = 20;
    top.style.transform = calm.matches ? `translateX(${-t * 110}%)` : `rotateY(${-t * 100}deg)`; return;
  }
  // 1枚の紙の表(右)と裏(左)が、合わせ目を軸にまわる
  const b = dir > 0 ? at : at - 2, front = els.get(b + 1), back = els.get(b + 2);
  show(els.get(b), t * .3); show(els.get(b + 3), (1 - t) * .3); show(front, 0); show(back, 0);
  for (const e of [front, back]) if (e) e.style.zIndex = 20;
  if (calm.matches) { if (front) front.style.opacity = t < .5 ? 1 : 0; if (back) back.style.opacity = t < .5 ? 0 : 1; return; }
  const rot = geo.stack ? a => `rotateX(${-a}deg)` : a => `rotateY(${a}deg)`;
  if (front) front.style.transform = rot(-180 * t);
  if (back) back.style.transform = rot(180 * (1 - t));
}
function finish(dir, go, after) {
  const from = t0, to = (dir > 0) === go ? 1 : 0, ms = calm.matches ? 1 : 120 + 300 * Math.abs(to - from), s = performance.now();
  busy = true;
  const step = now => {
    const k = Math.min(1, Math.max(0, (now - s) / ms)), ez = 1 - (1 - k) ** 2;
    turning(dir, from + (to - from) * ez);
    if (k < 1) return requestAnimationFrame(step);
    busy = false; if (go) { at += dir * unit(); if (!after) remember(); } settle(); after?.();
  };
  requestAnimationFrame(step);
}
const can = dir => !!A.pages[at + dir * unit()];
function flip(dir) { if (busy || editing || !can(dir)) return; t0 = dir > 0 ? 0 : 1; turning(dir, t0); finish(dir, true); }
let rem; function remember() { A.last = at; clearTimeout(rem); rem = setTimeout(() => saveAlbums().catch(console.error), 600); }
$('scrub').oninput = e => { $('pageNo').textContent = pageText(e.target.value - 1); };
$('scrub').onchange = e => { if (busy) return; at = e.target.value - 1; remember(); settle(); };
addEventListener('keydown', e => {
  if ($('album').hidden || editing || $('sheet').open || e.target.matches('input')) return;
  if (e.key === 'ArrowRight') flip(1); if (e.key === 'ArrowLeft') flip(-1);
});

// ---- 指の動き ----
const pts = new Map(); let drag = null;
const find = id => { for (const i of shown()) { const p = A.pages[i], q = p && (p.places.find(x => x.id === id) || p.notes.find(x => x.id === id)); if (q) return q; } };
const elOf = id => els.get(at)?.querySelector(`[data-id="${id}"]`);
const loose = q => !q.item || isFree(A.pages[at]); // 文字と「好きなだけ」のページの品は、自由に動かして大きさも変えられる
const pair = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
stage.addEventListener('pointerdown', e => {
  if (busy) return;
  stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const hit = e.target.closest(editing ? '.place,.note' : '.place'), id = hit?.dataset.id;
  if (!editing) { if (pts.size === 1) drag = { kind: 'flip', x: e.clientX, y: e.clientY, t: e.timeStamp, id, dir: 0 }; return; }
  if (pts.size === 2 && sel && !lifted && loose(find(sel))) {
    if (drag?.kind === 'pinch') return;
    drag = { kind: 'pinch', s: pair(), o: { ...find(sel) } }; return; }
  if (pts.size > 1) return;
  if (e.target.closest('.grip')) {
    const r = elOf(sel).getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    drag = { kind: 'grip', cx, cy, d: Math.hypot(e.clientX - cx, e.clientY - cy) || 1, a: Math.atan2(e.clientY - cy, e.clientX - cx), o: { ...find(sel) } }; return;
  }
  select(id || null);
  drag = id ? { kind: 'move', pid: e.pointerId, x: e.clientX, y: e.clientY, o: { ...find(id) } }
    : { kind: 'flip', pid: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, dir: 0 }; // 何もない所を払うと、編集中でもめくれる
});
stage.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!drag) return;
  if (drag.pid !== undefined && drag.pid !== e.pointerId) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y, W = geo.w;
  if (drag.kind === 'flip') {
    if (!drag.dir) {
      const up = geo.two && geo.stack && Math.abs(dy) > Math.abs(dx), m = up ? dy : dx; // 上下に並べているときは、上下にもめくれる
      if (Math.abs(m) < 8 || !up && Math.abs(dx) < Math.abs(dy)) return;
      Object.assign(drag, { up, dir: m < 0 ? 1 : -1 });
    }
    const far = (drag.up ? geo.h : W) * (geo.two && geo.stack === !!drag.up ? 1.6 : .85);
    const t = clamp(-(drag.up ? dy : dx) * drag.dir / far, 0, 1); // めくった量
    drag.amt = t;
    if (can(drag.dir)) turning(drag.dir, drag.dir > 0 ? t : 1 - t);
    else if (!geo.two && !calm.matches) els.get(at).style.transform = `rotateY(${-100 * drag.dir * Math.min(.06, t * .15) * (drag.dir > 0 ? 1 : .3)}deg)`;
    return;
  }
  const p = drag.el ? null : find(sel); if (!p && !drag.el) return; // 運んでいる間は、別のページが開いていることがある
  if (!drag.moved && drag.kind !== 'pinch' && drag.kind !== 'grip' && Math.hypot(dx, dy) < 6) return; // 押しただけなら動かさない
  drag.moved = true;
  if (drag.kind === 'move') {
    if (!drag.el) lift();
    const x = clamp(drag.o.x + dx / W, 0, 1), y = clamp(drag.o.y + dy / geo.h, 0, 1);
    Object.assign(drag, { nx: x, ny: y, cx: e.clientX }); posAny(drag.el, { ...drag.o, x, y });
    if (!busy) { slotHint(drag); edgeWatch(drag); }
    return;
  }
  const turn = (a, scale) => { let r = drag.o.r + a * 180 / Math.PI; r = ((r + 180) % 360 + 360) % 360 - 180; if (Math.abs(r) < 3) r = 0; p.r = r; grow(p, drag.o, scale); };
  if (drag.kind === 'grip') turn(Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) - drag.a, Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) / drag.d);
  else if (pts.size === 2) { const n = pair(); turn(n.a - drag.s.a, n.d / drag.s.d); p.x = clamp(drag.o.x + (n.x - drag.s.x) / W, 0, 1); p.y = clamp(drag.o.y + (n.y - drag.s.y) / geo.h, 0, 1); }
  posAny(elOf(sel), p);
});
const grow = (q, o, k) => { if (q.item) q.w = clamp(o.w * k, .08, 1.6); else q.s = clamp(o.s * k, .02, .25); };
function end(e) {
  if (!pts.delete(e.pointerId) || !drag) return;
  const d = drag; if (d.kind !== 'flip' && pts.size && d.kind !== 'pinch') return;
  drag = null;
  if (d.kind === 'flip') {
    if (!d.dir) { if (e.type === 'pointerup' && d.id && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10) tap(d.id); else if (e.type === 'pointerup' && !editing) setBare(!$('album').classList.contains('bare')); return; }
    if (!can(d.dir)) { settle(); return; }
    const fast = Math.abs(d.up ? e.clientY - d.y : e.clientX - d.x) / Math.max(1, e.timeStamp - d.t) > .35 && d.amt > .06;
    return finish(d.dir, e.type === 'pointerup' && (d.amt > .33 || fast));
  }
  if (d.kind === 'move') {
    if (!d.el) return;
    clearTimeout(d.timer); d.done = e.type === 'pointerup' ? 'drop' : 'cancel';
    if (!busy) drop(d); // ページがめくれている最中なら、めくり終わってから置く
    return;
  }
  if (d.moved) { saveAlbums().catch(fail); if (find(sel)?.item) resharp(); }
}
stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
// ---- 品を持ち上げて運ぶ(ページもまたげる) ----
let lifted = null;
function lift() {
  const d = lifted = drag; d.id = sel; d.from = at; d.el = elOf(sel);
  d.carry = h('div', { className: 'carry' }, d.el); stage.append(d.carry); $('editBar').inert = true;
}
function slotHint(d) {
  const to = !d.o.item || isFree(A.pages[at]) ? -1 : slotAt(A.pages[at], d.nx, d.ny);
  els.get(at).querySelectorAll('.slot').forEach((s, i) => s.classList.toggle('into', i === to));
}
// 指がページの際にしばらくあれば、その向きのページへめくる
function edgeOf(cx) {
  const r = stage.getBoundingClientRect(), mid = r.left + r.width / 2, W = geo.w;
  return cx > mid + W / 2 - 30 ? 1 : cx < mid - W / 2 + 30 ? -1 : 0;
}
function edgeWatch(d) {
  const dir = edgeOf(d.cx);
  if (dir === d.edge) return;
  d.edge = dir; waitEdge(d);
}
function waitEdge(d, ms = 650) {
  clearTimeout(d.timer); d.cue?.remove(); d.cue = null;
  const dir = d.edge; if (!dir) return;
  // 最後のページの右へは、新しいページを1枚だけ足せる
  const fresh = dir > 0 && !can(1); if (dir < 0 && !can(-1) || fresh && (d.made || ![...A.pages[at].places, ...A.pages[at].notes].some(p => p.id !== d.id))) return;
  d.cue = h('div', { className: 'edge ' + (dir > 0 ? 'next' : 'prev') }, fresh ? '新しいページへ' : dir > 0 ? '次のページへ' : '前のページへ'); stage.append(d.cue);
  d.timer = setTimeout(() => {
    if (fresh) { A.pages.push(newPage(uid, A.pages[at])); d.made = true; settle(); }
    d.cue?.remove(); d.cue = null;
    t0 = dir > 0 ? 0 : 1; turning(dir, t0);
    finish(dir, true, () => { if (d.done) return drop(d); slotHint(d); d.edge = edgeOf(d.cx); waitEdge(d, 1000); });
  }, ms);
}
function drop(d) {
  clearTimeout(d.timer); d.cue?.remove(); d.carry.querySelectorAll('canvas').forEach(free); d.carry.remove();
  lifted = null; $('editBar').inert = false;
  if (d.done !== 'drop') at = d.from;
  else if (d.o.item) moveTo(A, d.from, d.id, at, d.nx, d.ny, aspectOf); else moveNote(A, d.from, d.id, at, d.nx, d.ny);
  if (d.made && !A.pages.at(-1).places.length && !A.pages.at(-1).notes.length) { A.pages.pop(); at = Math.min(at, A.pages.length - 1); }
  A.last = at; for (const i of [d.from, at]) if (els.has(i)) { clearEl(els.get(i)); els.delete(i); }
  settle(); mark(); editBar(); saveAlbums().catch(fail);
}
function resharp() { const el = elOf(sel); sharp(el, find(sel), el.querySelector('canvas,img')); }
function tap(id) { if (editing) return select(id); const list = A.pages.flatMap(p => p.places.map(x => x.item)); openDetail(find(id).item, list, back); }
function back() { if (!S.albums.includes(A)) return goHome(); at = Math.min(at, A.pages.length - 1); show('album'); rebuild(); if (editing) mark(); }

// ---- 編集 ----
function setEdit(on) {
  editing = on; sel = null;
  $('album').classList.toggle('editing', on); setBare(false);
  $('albumEdit').textContent = on ? '完了' : '編集'; $('albumBack').hidden = on; $('viewBar').hidden = on; $('editBar').hidden = !on; 
  if (on) editBar();
}
$('albumEdit').onclick = () => { if (busy || lifted) return; setEdit(!editing); rebuild(); };
$('albumBack').onclick = () => { if (!busy) goHome(); };
function select(id) { sel = id; mark(); editBar(); }
function mark() {
  stage.querySelectorAll('.sel').forEach(e => { e.classList.remove('sel'); e.querySelector('.grip')?.remove(); });
  const e = sel && elOf(sel); if (e) { e.classList.add('sel'); if (loose(find(sel))) e.append(h('div', { className: 'grip' })); }
}
const commit = async (i = at) => { await saveAlbums(); redrawPage(i); };
const B = (t, f, cls = '') => h('button', { className: cls, onclick: () => Promise.resolve(f()).catch(fail) }, t);
function editBar() {
  const pg = () => A.pages[at];
  const q = sel && find(sel);
  $('editBar').replaceChildren(...(!q ? [
    B('品を置く', pickPieces), B('文字', addNote), B('貼り方', countSheet), B('紙', paperSheet), B('ページ', pageSheet), B('設定', albumSheet),
  ] : !q.item ? [
    B('書き直す', () => editNote(q)), B('小さく', () => resize(1 / 1.15)), B('大きく', () => resize(1.15)), B('消す', () => { pg().notes = pg().notes.filter(x => x !== q); select(null); return commit(); }, 'danger'),
  ] : [
    ...(isFree(pg()) ? [B('小さく', () => resize(1 / 1.15)), B('大きく', () => resize(1.15)),
      B('前へ', () => { const a = pg().places; a.splice(a.indexOf(q), 1); a.push(q); return commit(); })] : []),
    B(q.b ? 'フチなし' : '白フチ', async () => { q.b = !q.b; await commit(); editBar(); }),
    B('外す', () => { pg().places = pg().places.filter(p => p !== q); select(null); toast('「全部の品」には残っている'); return commit(); }, 'danger'),
  ]));
}
// ---- 余白の文字 ----
function noteSheet(title, n) {
  let c = n.c, l = n.l;
  return sheet(title, close => {
    const t = h('textarea', { id: 'noteText', rows: 3, maxLength: 300, value: n.t, placeholder: '例: 2024年の夏、港の朝市で' });
    const sw = h('div', { className: 'swatches' }, Object.entries(INKS).map(([k, [name, v]]) => h('button', { 'aria-label': name, title: name, 'aria-pressed': k === c, className: k === 'auto' ? 'autoink' : '', style: { '--c': k === 'auto' ? '#f6f8f7' : v }, onclick: e => { c = k; sw.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === e.currentTarget)); } }, k === 'auto' ? '自動' : '')));
    const lb = h('div', { className: 'choice' }, [[false, '紙に直接'], [true, '白いラベル']].map(([v, name]) => h('button', { 'aria-pressed': l === v, onclick: e => { l = v; lb.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === e.currentTarget)); } }, name)));
    setTimeout(() => t.focus());
    return [h('label', { for: 'noteText' }, '文字(改行もできる)'), t, h('label', {}, '色'), sw, h('label', {}, '書き方'), lb,
      h('button', { className: 'main', onclick: () => close({ t: t.value.trim(), c, l }) }, '決める')];
  });
}
async function addNote() {
  const v = await noteSheet('ページに文字を書く', { t: '', c: 'auto', l: false });
  if (!v?.t) return;
  const p = A.pages[at], ys = [.95, .05, .5, .9, .1].filter(y => !p.notes.some(n => Math.abs(n.y - y) < .04));
  const n = { id: uid(), ...v, x: .5, y: ys[0] ?? .5, s: p.wide ? .032 : .045, r: 0 };
  p.notes.push(n); sel = n.id; await commit(); editBar(); toast('ドラッグで好きな余白へ動かせる');
}
async function editNote(n) {
  const v = await noteSheet('文字を書き直す', n); if (!v) return;
  if (!v.t) return toast('消すときは「消す」を押してほしい');
  Object.assign(n, v); return commit();
}
async function pickPieces() {
  const placed = placedIds(), items = [...S.items.values()].sort((a, b) => placed.has(a.id) - placed.has(b.id) || b.created - a.created);
  const id = await sheet('ページに置く品', close => items.length ? h('div', { className: 'pick' }, items.map(i => pieceButton(i, () => close(i.id), placed.has(i.id) ? '' : '未配置'))) : h('p', {}, 'まだ品がない。先に「写真を追加」から入れてほしい。'));
  if (!id) return;
  const go = autoPlace(A, at, S.items.get(id), uid); await saveAlbums();
  if (go !== at) toast('いっぱいだったので、次の空きに置いた'); at = go; rebuild();
}
function resize(k) { const p = find(sel); grow(p, p, k); posAny(elOf(sel), p); if (p.item) resharp(); return saveAlbums(); }
async function countSheet() {
  const p = A.pages[at], free = isFree(p), n = p.places.length;
  const v = await sheet('このページの貼り方', close => [
    h('button', { className: 'pickone', 'aria-pressed': free, onclick: () => close('free') }, h('b', {}, '好きなだけ貼る'), '何枚でも、好きな位置と大きさで置ける'),
    h('p', {}, '枚数を決めて並べる(ドラッグで入れ替え)'),
    h('div', { className: 'choice' }, COUNTS.map(k => h('button', { 'aria-pressed': !free && p.grid === k, onclick: () => close(k) }, `${k}枚`))),
    n > 1 && h('p', { className: 'hint' }, `いま${n}枚。入りきらない分は、すぐ後ろにページを足して移す。`),
    free && n > 0 && h('p', { className: 'hint' }, '枚数を決めると、自分で決めた位置・大きさ・傾きは元に戻せない。')]);
  if (!v || v === (free ? 'free' : p.grid)) return;
  if (v === 'free') { setFree(p); await saveAlbums(); rebuild(); return toast('自由に動かして、大きさも変えられる'); }
  const added = setGrid(A, at, v, aspectOf, uid); await saveAlbums(); rebuild();
  if (added) toast(`入りきらない${n - v}枚は、後ろに足した${added}ページに移した`, 4500);
}
async function paperSheet() {
  const p = A.pages[at], now = p.design || 'plain';
  const v = await sheet('ページの紙', close => [
    h('label', {}, 'デザイン'),
    h('div', { className: 'choice' }, Object.entries(DESIGNS).map(([k, d]) => h('button', { 'aria-pressed': now === k, onclick: () => close({ design: k }) }, d.name))),
    h('label', {}, '紙の色'),
    h('div', { className: 'swatches' }, Object.entries(PAPERS).map(([k, [name, c]]) => h('button', { 'aria-label': name, title: name, 'aria-pressed': p.paper === k, style: { '--c': c }, onclick: () => close({ paper: k }) }))),
    A.pages.length > 1 && h('button', { onclick: () => close({ all: true }) }, 'このデザインと色を全ページに使う')]);
  if (!v) return;
  if (v.all) { for (const q of A.pages) { q.paper = p.paper; setDesign(q, now, aspectOf); } toast('全ページの紙をそろえた'); }
  if (v.design) setDesign(p, v.design, aspectOf);
  if (v.paper) p.paper = v.paper;
  await saveAlbums(); rebuild();
}
async function pageSheet() {
  const v = await sheet(`${at + 1}ページ目`, close => [
    h('button', { onclick: () => close('add') }, '次に白紙のページを足す'),
    at > 0 && h('button', { onclick: () => close('prev') }, '1つ前のページと入れ替える'),
    A.pages[at + 1] && h('button', { onclick: () => close('next') }, '1つ後ろのページと入れ替える'),
    at > 0 && h('button', { onclick: () => close('goprev') }, '前のページを編集する'),
    A.pages[at + 1] && h('button', { onclick: () => close('gonext') }, '次のページを編集する'),
    A.pages.length > 1 && h('button', { className: 'danger', onclick: () => close('del') }, 'このページを消す(品は残る)')]);
  if (!v) return;
  if (v === 'del' && A.pages[at].notes.length && !await confirmSheet('このページを消す？', '品は「全部の品」に残るけど、書いた文字は消えて元に戻せない。', 'ページを消す')) return;
  const ps = A.pages, swap = d => { [ps[at], ps[at + d]] = [ps[at + d], ps[at]]; at += d; };
  if (v === 'add') ps.splice(++at, 0, newPage(uid, ps[at - 1]));
  if (v === 'prev') swap(-1); if (v === 'next') swap(1);
  if (v === 'goprev') at--; if (v === 'gonext') at++;
  if (v === 'del') { ps.splice(at, 1); at = Math.min(at, ps.length - 1); }
  await saveAlbums(); rebuild();
}
async function albumSheet() {
  const v = await albumForm('アルバムの設定', A, true);
  if (v === 'delete') {
    if (!await confirmSheet('アルバムを消す？', `「${A.title}」の並びは元に戻せない。中の品は「全部の品」に残る。`, 'アルバムを消す')) return;
    S.albums.splice(S.albums.indexOf(A), 1); await saveAlbums(); setEdit(false); return goHome();
  }
  if (v) { Object.assign(A, v); await saveAlbums(); rebuild(); }
}
export const CLOTHS = ['#28466a', '#7a2e2e', '#33594a', '#3a3f45', '#8a6a2f', '#6b4a72'];
export function albumForm(title, a, old) {
  let cloth = a.cloth, names = a.names, wide = false;
  return sheet(title, close => {
    const name = h('input', { type: 'text', value: a.title, maxLength: 40, id: 'albumName', placeholder: '例: 旅先のマグネット' });
    const sw = h('div', { className: 'swatches' }, CLOTHS.map((c, i) => h('button', { 'aria-label': `表紙の色 ${i + 1}`, 'aria-pressed': c === cloth, style: { '--c': c }, onclick: e => { cloth = c; sw.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === e.currentTarget)); } })));
    const nb = h('button', { 'aria-pressed': names, onclick: () => { names = !names; nb.setAttribute('aria-pressed', names); nb.textContent = label(); } });
    const label = () => names ? '品の名前をページに出す: 出す' : '品の名前をページに出す: 出さない'; nb.textContent = label();
    const pick = h('div', { className: 'choice' }, [[false, '縦長'], [true, '横長']].map(([v, t]) => h('button', { className: 'shape', 'aria-pressed': v === wide, onclick: e => { wide = v; pick.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === e.currentTarget)); } }, h('i', { className: v ? 'wide' : '' }), t)));
    return [h('label', { for: 'albumName' }, 'アルバムの名前'), name, !old && h('label', {}, '形(あとから変えられない)'), !old && pick, h('label', {}, '表紙の色'), sw, old && nb,
      h('button', { className: 'main', onclick: () => close({ title: name.value.trim() || 'アルバム', cloth, names, ...(old ? {} : { wide }) }) }, old ? '保存' : '作る'),
      old && h('button', { className: 'danger', onclick: () => close('delete') }, 'このアルバムを消す')];
  });
}
$('albumAdd').onclick = async () => {
  if (busy) return;
  const blobs = await pickPhotos(); if (!blobs?.length) return;
  let first = -1;
  try { const n = await cutPhotos(blobs, async (p, name) => { const g = await addItem(p, name, { album: A, page: at }); if (first < 0) first = g; }); if (n) toast(`${n}点を入れた`); }
  catch (e) { fail(e); }
  if (first >= 0) { at = first; remember(); } back();
};
export const pieceButton = (i, onclick, note) => h('button', { className: 'piece', onclick }, h('img', { src: thumb(i.id), alt: i.name || '名前なしの品', loading: 'lazy' }), i.name ? h('span', {}, i.name) : null, note ? h('i', {}, note) : null);

// ---- 一点を大きく眺める ----
let D = null;
export async function openDetail(id, list, onBack) { D = { list: [...new Set(list)], i: 0, onBack }; D.i = Math.max(0, D.list.indexOf(id)); show('detail'); await drawDetail(); }
async function drawDetail() {
  const me = D, id = D.list[D.i], it = S.items.get(id);
  $('detailName').textContent = it.name || ''; $('detailMemo').textContent = it.memo || ''; $('detailNo').textContent = `${D.i + 1} / ${D.list.length}`;
  const box = $('detailStage');
  try {
    const im = await getImage(id); if (!im) throw new Error('画像が見つからない');
    const c = await compose(im); if (D !== me || me.list[me.i] !== id) return free(c);
    c.setAttribute('role', 'img'); c.setAttribute('aria-label', it.name || '名前なしの品');
    box.querySelectorAll('canvas').forEach(free); box.replaceChildren(c);
  } catch (e) { fail(e); }
}
const step = d => { if (fx) return; const n = D.i + d; if (n < 0 || n >= D.list.length) return; D.i = n; drawDetail(); };
let dx0 = null;
$('detailStage').addEventListener('pointerdown', e => { dx0 = e.clientX; $('detailStage').setPointerCapture(e.pointerId); });
$('detailStage').addEventListener('pointerup', e => { if (dx0 === null) return; const d = e.clientX - dx0; dx0 = null; if (Math.abs(d) > 40) step(d < 0 ? 1 : -1); });
$('detailStage').addEventListener('pointercancel', () => dx0 = null);
addEventListener('keydown', e => { if ($('detail').hidden || $('sheet').open) return; if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); if (e.key === 'Escape') $(fx ? 'fxCancel' : 'detailBack').click(); });
function closeDetail() { const b = D.onBack; D = null; $('detailStage').querySelectorAll('canvas').forEach(free); $('detailStage').replaceChildren(); b(); }
$('detailBack').onclick = closeDetail;

// ---- 加工 ----
let fx = null;
function fxMode(on) { $('fxBar').hidden = !on; $('detailText').hidden = on; for (const b of ['detailBack', 'detailFx', 'detailMore']) $(b).style.visibility = on ? 'hidden' : ''; $('fxBusy').textContent = ''; }
$('detailFx').onclick = async () => {
  const id = D.list[D.i];
  try {
    const image = await getImage(id); if (!image) throw new Error('画像が見つからない');
    fx = { id, image, made: new Map(), now: undefined }; fxMode(true); await pickFx(S.items.get(id).effect || null);
  } catch (e) { fx = null; fxMode(false); fail(e); }
};
async function pickFx(name) {
  const f = fx; if (f.now === name) return;
  const prev = f.now; f.now = name; $('fxSave').disabled = true;
  const paint = () => $('fxChoice').replaceChildren(...[[null, '元の写真'], ...Object.entries(EFFECTS)].map(([k, t]) => h('button', { 'aria-pressed': f.now === k, onclick: () => pickFx(k) }, t)));
  paint();
  try {
    if (!f.made.has(name)) { $('fxBusy').textContent = name ? '加工している…' : ''; f.made.set(name, withEffect(f.image, name)); }
    const p = await f.made.get(name), c = await compose(p.image);
    if (fx !== f || f.now !== name) return free(c);
    const box = $('detailStage'); box.querySelectorAll('canvas').forEach(free); box.replaceChildren(c);
    $('fxBusy').textContent = ''; $('fxSave').disabled = false;
  } catch (e) { f.made.delete(name); if (fx === f && f.now === name) { $('fxBusy').textContent = ''; f.now = prev; paint(); $('fxSave').disabled = prev === undefined; } fail(e); }
}
const endFx = () => { fx = null; fxMode(false); return drawDetail(); };
$('fxCancel').onclick = endFx;
$('fxSave').onclick = async () => {
  const f = fx; $('fxSave').disabled = true;
  try { await recut(f.id, await f.made.get(f.now)); await endFx(); toast(f.now ? `${EFFECTS[f.now]}にした。元の写真にはいつでも戻せる` : '元の写真に戻した'); }
  catch (e) { $('fxSave').disabled = false; fail(e); }
};
$('detailMore').onclick = async () => {
  const id = D.list[D.i], it = S.items.get(id);
  try {
    const v = await sheet('この品を直す', close => {
      const name = h('input', { type: 'text', id: 'dName', value: it.name, maxLength: 60 }), memo = h('textarea', { id: 'dMemo', rows: 3, value: it.memo, maxLength: 2000 });
      return [h('label', { for: 'dName' }, '名前'), name, h('label', { for: 'dMemo' }, 'メモ'), memo,
        h('button', { className: 'main', onclick: () => close({ name: name.value.trim(), memo: memo.value.trim() }) }, '保存'),
        h('button', { onclick: () => close('cut') }, '切り抜きを直す'), h('button', { className: 'danger', onclick: () => close('del') }, 'この品を消す')];
    });
    if (!v) return;
    if (v === 'cut') { const p = await cutAgain(await getImage(id)); if (p) { if (it.effect) toast('加工し直している…'); await recut(id, it.effect ? await withEffect(p.image, it.effect) : p); } show('detail'); }
    else if (v === 'del') {
      if (!await confirmSheet('この品を消す？', '画像ごと消えて、元に戻せない。', '消す')) return;
      await deleteItem(id); D.list.splice(D.i, 1); D.i = Math.min(D.i, D.list.length - 1);
      if (!D.list.length) return closeDetail();
    } else await editItem(id, v);
    await drawDetail();
  } catch (e) { fail(e); if (D) show('detail'); }
};
