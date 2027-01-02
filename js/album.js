import { $, h, show, sheet, confirmSheet, toast, fail } from './ui.js';
import { S, uid, thumb, saveAlbums, addItem, aspectOf, editItem, deleteItem, recut, placedIds } from './state.js';
import { PAGE_RATIO, GRIDS, autoPlace, newPage, isFree, slots, slotAt, swapTo, setFree, setGrid } from './layout.js';
import { compose, sticker, free } from './image.js';
import { cutPhotos, cutAgain } from './cut.js';
import { getImage } from './db.js';
import { pickPhotos, goHome } from './app.js';

const PAPERS = { sumi: ['墨', '#262c30'], shiro: ['白', '#f5f6f2'], hogan: ['方眼', '#cfe0e6'], ai: ['藍', '#28466a'], wakakusa: ['若草', '#b5cba0'], momo: ['桃', '#ecc6c8'], kraft: ['クラフト', '#b9966b'] };
const stage = $('stage');
let A = null, at = 0, editing = false, sel = null, busy = false;
const els = new Map(); // ページ番号 → 画面上のページ
const calm = matchMedia('(prefers-reduced-motion:reduce)');

export function openAlbum(album, page = album.last) {
  A = album; at = Math.min(Math.max(0, page), A.pages.length - 1); setEdit(false); show('album'); rebuild();
}
function size() {
  const r = stage.getBoundingClientRect(), w = Math.min(r.width - 28, (r.height - 20) / PAGE_RATIO);
  stage.style.setProperty('--pw', w + 'px'); stage.style.setProperty('--ph', w * PAGE_RATIO + 'px'); return w;
}
addEventListener('resize', () => { if (A && !$('album').hidden) rebuild(); });

// ---- ページを描く ----
function clearEl(e) { e.querySelectorAll('canvas').forEach(free); e.remove(); }
function rebuild() { for (const e of els.values()) clearEl(e); els.clear(); size(); settle(); }
function settle() {
  for (const [i, e] of els) if (Math.abs(i - at) > 1 || !A.pages[i]) { clearEl(e); els.delete(i); }
  for (const i of [at, at + 1, at - 1]) if (A.pages[i] && !els.has(i)) { const e = makePage(i); els.set(i, e); stage.append(e); }
  for (const [i, e] of els) { pose(e, i < at ? 1 : 0); e.style.zIndex = 10 - i + at; e.style.visibility = i === at ? '' : 'hidden'; e.inert = i !== at; e.style.setProperty('--shade', 0); }
  const n = A.pages.length;
  $('albumTitle').textContent = A.title; $('pageNo').textContent = `${at + 1} / ${n}`;
  $('scrub').max = n; $('scrub').value = at + 1; $('scrub').disabled = n < 2;
  $('prevPage').disabled = at === 0; $('nextPage').disabled = at >= n - 1;
}
function makePage(i) {
  const p = A.pages[i], e = h('div', { className: 'page', 'data-paper': p.paper });
  if (editing && !isFree(p)) e.append(...slots(p.grid).map(s => h('div', { className: 'slot', style: { left: (s.x - s.cw / 2) * 100 + '%', top: (s.y - s.ch / 2) * 100 + '%', width: s.cw * 100 + '%', height: s.ch * 100 + '%' } })));
  else if (!p.places.length) e.append(h('div', { className: 'emptypage' }, '「写真を追加」で、ここに並んでいく'));
  for (const pl of p.places) if (S.items.has(pl.item)) e.append(makePlace(pl));
  return e;
}
function makePlace(pl) {
  const it = S.items.get(pl.item);
  const img = h('img', { src: thumb(it.id), alt: '', draggable: false });
  const e = h('div', { className: 'place', 'data-id': pl.id, tabIndex: 0, role: 'button', 'aria-label': it.name || '名前なしの品',
    onkeydown: k => { if (k.key === 'Enter') tap(pl.id); } }, img, A.names && it.name ? h('div', { className: 'cap' }, it.name) : null);
  pos(e, pl); sharp(e, pl, img); return e;
}
function pos(e, pl) {
  const it = S.items.get(pl.item);
  e.style.left = pl.x * 100 + '%'; e.style.top = pl.y * 100 + '%'; e.style.width = pl.w * 100 + '%';
  e.style.aspectRatio = it.aspect; e.style.setProperty('--r', pl.r + 'deg');
}
// 先に小さい画像を出しておき、きれいな画像ができたら差し替える
async function sharp(e, pl, old) {
  try {
    const it = S.items.get(pl.item), px = pl.w * size() * Math.min(3, devicePixelRatio || 1) / Math.min(1, it.aspect);
    const im = await getImage(pl.item); if (!im) return;
    const c = await compose(im, Math.min(1200, Math.max(200, px)));
    const s = sticker(c, pl.b); free(c);
    const host = old.parentNode;
    if (!host || !e.closest('#stage') && !e.closest('.page')) free(s); else { old.replaceWith(s); }
  } catch (x) { console.error(x); }
}
function redrawPage(i = at) { const e = els.get(i); if (e) { clearEl(e); els.delete(i); } settle(); if (sel) mark(); }

// ---- めくる ----
// t: 0=開いている 1=左へめくり終わった
function pose(e, t) { e.style.transform = calm.matches ? `translateX(${-t * 110}%)` : `rotateY(${-t * 100}deg)`; }
let t0 = 0;
function turning(dir, t) { // dir 1=次へ -1=前へ
  const top = els.get(dir > 0 ? at : at - 1), under = els.get(dir > 0 ? at + 1 : at);
  top.style.visibility = ''; if (under) { under.style.visibility = ''; under.style.setProperty('--shade', (1 - t) * .35); }
  pose(top, t); t0 = t;
}
function finish(dir, go) {
  const from = t0, to = (dir > 0) === go ? 1 : 0, ms = calm.matches ? 1 : 120 + 300 * Math.abs(to - from), s = performance.now();
  busy = true;
  const step = now => {
    const k = Math.min(1, Math.max(0, (now - s) / ms)), ez = 1 - (1 - k) ** 2;
    turning(dir, from + (to - from) * ez);
    if (k < 1) return requestAnimationFrame(step);
    busy = false; if (go) { at += dir; remember(); } settle();
  };
  requestAnimationFrame(step);
}
const can = dir => !!A.pages[at + dir];
function flip(dir) { if (busy || editing || !can(dir)) return; t0 = dir > 0 ? 0 : 1; turning(dir, t0); finish(dir, true); }
let rem; function remember() { A.last = at; clearTimeout(rem); rem = setTimeout(() => saveAlbums().catch(console.error), 600); }
$('prevPage').onclick = () => flip(-1); $('nextPage').onclick = () => flip(1);
$('scrub').oninput = e => { $('pageNo').textContent = `${e.target.value} / ${A.pages.length}`; };
$('scrub').onchange = e => { if (busy) return; at = e.target.value - 1; remember(); settle(); };
addEventListener('keydown', e => {
  if ($('album').hidden || editing || $('sheet').open || e.target.matches('input')) return;
  if (e.key === 'ArrowRight') flip(1); if (e.key === 'ArrowLeft') flip(-1);
});

// ---- 指の動き ----
const pts = new Map(); let drag = null;
const place = id => A.pages[at].places.find(p => p.id === id);
const elOf = id => els.get(at)?.querySelector(`[data-id="${id}"]`);
const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
stage.addEventListener('pointerdown', e => {
  if (busy) return;
  stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const id = e.target.closest('.place')?.dataset.id;
  if (!editing) { if (pts.size === 1) drag = { kind: 'flip', x: e.clientX, y: e.clientY, t: e.timeStamp, id, dir: 0 }; return; }
  if (pts.size === 2 && sel && isFree(A.pages[at])) {
    if (drag?.kind === 'pinch') return;
    drag = { kind: 'pinch', s: two(), o: { ...place(sel) } }; return; }
  if (pts.size > 1) return;
  if (e.target.closest('.grip')) {
    const r = elOf(sel).getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    drag = { kind: 'grip', cx, cy, d: Math.hypot(e.clientX - cx, e.clientY - cy) || 1, a: Math.atan2(e.clientY - cy, e.clientX - cx), o: { ...place(sel) } }; return;
  }
  select(id || null);
  drag = id ? { kind: isFree(A.pages[at]) ? 'move' : 'swap', pid: e.pointerId, x: e.clientX, y: e.clientY, o: { ...place(id) } } : null;
});
stage.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!drag) return;
  if (drag.pid !== undefined && drag.pid !== e.pointerId) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y, W = size();
  if (drag.kind === 'flip') {
    if (!drag.dir) { if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return; drag.dir = dx < 0 ? 1 : -1; }
    const t = clamp(-dx * drag.dir / (W * .85), 0, 1); // めくった量
    const amt = can(drag.dir) ? t : Math.min(.06, t * .15); drag.amt = t;
    if (can(drag.dir)) turning(drag.dir, drag.dir > 0 ? amt : 1 - amt);
    else pose(els.get(at), drag.dir > 0 ? amt : -amt * .3);
    return;
  }
  const p = place(sel); if (!p) return;
  if (!drag.moved && drag.kind !== 'pinch' && drag.kind !== 'grip' && Math.hypot(dx, dy) < 6) return; // 押しただけなら動かさない
  drag.moved = true;
  if (drag.kind === 'swap') {
    const x = clamp(drag.o.x + dx / W, 0, 1), y = clamp(drag.o.y + dy / (W * PAGE_RATIO), 0, 1), el = elOf(sel);
    pos(el, { ...drag.o, x, y }); el.classList.add('held'); drag.to = slotAt(A.pages[at], x, y);
    els.get(at).querySelectorAll('.slot').forEach((s, i) => s.classList.toggle('into', i === drag.to));
    return;
  }
  const turn = (a, scale) => { let r = drag.o.r + a * 180 / Math.PI; r = ((r + 180) % 360 + 360) % 360 - 180; if (Math.abs(r) < 3) r = 0; p.r = r; p.w = clamp(drag.o.w * scale, .08, 1.6); };
  if (drag.kind === 'move') { p.x = clamp(drag.o.x + dx / W, 0, 1); p.y = clamp(drag.o.y + dy / (W * PAGE_RATIO), 0, 1); }
  else if (drag.kind === 'grip') turn(Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) - drag.a, Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) / drag.d);
  else if (pts.size === 2) { const n = two(); turn(n.a - drag.s.a, n.d / drag.s.d); p.x = clamp(drag.o.x + (n.x - drag.s.x) / W, 0, 1); p.y = clamp(drag.o.y + (n.y - drag.s.y) / (W * PAGE_RATIO), 0, 1); }
  pos(elOf(sel), p);
});
function end(e) {
  if (!pts.delete(e.pointerId) || !drag) return;
  const d = drag; if (d.kind !== 'flip' && pts.size && d.kind !== 'pinch') return;
  drag = null;
  if (d.kind === 'flip') {
    if (!d.dir) { if (e.type === 'pointerup' && d.id && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10) tap(d.id); return; }
    if (!can(d.dir)) { settle(); return; }
    const fast = Math.abs(e.clientX - d.x) / Math.max(1, e.timeStamp - d.t) > .35 && d.amt > .06;
    return finish(d.dir, e.type === 'pointerup' && (d.amt > .33 || fast));
  }
  if (d.kind === 'swap') {
    if (!d.moved) return;
    if (e.type === 'pointerup') { swapTo(A.pages[at], sel, d.to, aspectOf); saveAlbums().catch(fail); }
    return redrawPage();
  }
  if (d.moved) { saveAlbums().catch(fail); if (d.kind !== 'move') resharp(); }
}
stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
function resharp() { const el = elOf(sel); sharp(el, place(sel), el.querySelector('canvas,img')); }
function tap(id) { if (editing) return select(id); const list = A.pages.flatMap(p => p.places.map(x => x.item)); openDetail(place(id).item, list, back); }
function back() { if (!S.albums.includes(A)) return goHome(); at = Math.min(at, A.pages.length - 1); show('album'); rebuild(); if (editing) mark(); }

// ---- 編集 ----
function setEdit(on) {
  editing = on; sel = null;
  $('albumEdit').textContent = on ? '完了' : '編集'; $('albumBack').hidden = on; $('viewBar').hidden = on; $('editBar').hidden = !on; $('albumTitle').style.textAlign = on ? 'left' : '';
  if (on) editBar();
}
$('albumEdit').onclick = () => { if (busy) return; setEdit(!editing); rebuild(); };
$('albumBack').onclick = () => { if (!busy) goHome(); };
function select(id) { sel = id; mark(); editBar(); }
function mark() {
  stage.querySelectorAll('.sel').forEach(e => { e.classList.remove('sel'); e.querySelector('.grip')?.remove(); });
  const e = sel && elOf(sel); if (e) { e.classList.add('sel'); if (isFree(A.pages[at])) e.append(h('div', { className: 'grip' })); }
}
const commit = async (i = at) => { await saveAlbums(); redrawPage(i); };
const B = (t, f, cls = '') => h('button', { className: cls, onclick: () => Promise.resolve(f()).catch(fail) }, t);
function editBar() {
  const pg = () => A.pages[at];
  $('editBar').replaceChildren(...(sel ? [
    ...(isFree(pg()) ? [B('小さく', () => resize(1 / 1.15)), B('大きく', () => resize(1.15))] : []),
    isFree(pg()) && B('前に出す', () => { const p = place(sel), a = pg().places; a.splice(a.indexOf(p), 1); a.push(p); return commit(); }),
    B(place(sel).b ? 'フチなし' : '白フチ', async () => { const p = place(sel); p.b = !p.b; await commit(); editBar(); }),
    B('外す', () => { pg().places = pg().places.filter(p => p.id !== sel); select(null); toast('「全部の品」には残っている'); return commit(); }, 'danger'),
  ].filter(Boolean) : [
    B('品を置く', pickPieces), B('貼り方', countSheet), B('紙', paperSheet), B('ページ', pageSheet), B('アルバム', albumSheet),
  ]));
}
async function pickPieces() {
  const placed = placedIds(), items = [...S.items.values()].sort((a, b) => placed.has(a.id) - placed.has(b.id) || b.created - a.created);
  const id = await sheet('ページに置く品', close => items.length ? h('div', { className: 'pick' }, items.map(i => pieceButton(i, () => close(i.id), placed.has(i.id) ? '' : '未配置'))) : h('p', {}, 'まだ品がない。先に「写真を追加」から入れてほしい。'));
  if (!id) return;
  const go = autoPlace(A, at, S.items.get(id), uid); await saveAlbums();
  if (go !== at) toast('いっぱいだったので、次の空きに置いた'); at = go; rebuild();
}
function resize(k) { const p = place(sel); p.w = clamp(p.w * k, .08, 1.6); pos(elOf(sel), p); resharp(); return saveAlbums(); }
async function countSheet() {
  const p = A.pages[at], free = isFree(p), n = p.places.length;
  const v = await sheet('このページの貼り方', close => [
    h('button', { className: 'pickone', 'aria-pressed': free, onclick: () => close('free') }, h('b', {}, '好きなだけ貼る'), '何枚でも、好きな位置と大きさで置ける'),
    h('p', {}, '枚数を決めて並べる(ドラッグで入れ替え)'),
    h('div', { className: 'choice' }, Object.keys(GRIDS).map(Number).map(k => h('button', { 'aria-pressed': !free && p.grid === k, onclick: () => close(k) }, `${k}枚`))),
    n > 1 && h('p', { className: 'hint' }, `いま${n}枚。入りきらない分は、すぐ後ろにページを足して移す。`),
    free && n > 0 && h('p', { className: 'hint' }, '枚数を決めると、自分で決めた位置・大きさ・傾きは元に戻せない。')]);
  if (!v || v === (free ? 'free' : p.grid)) return;
  if (v === 'free') { setFree(p); await saveAlbums(); rebuild(); return toast('自由に動かして、大きさも変えられる'); }
  const added = setGrid(A, at, v, aspectOf, uid); await saveAlbums(); rebuild();
  if (added) toast(`入りきらない${n - v}枚は、後ろに足した${added}ページに移した`, 4500);
}
async function paperSheet() {
  const v = await sheet('ページの紙', close => [
    h('div', { className: 'swatches' }, Object.entries(PAPERS).map(([k, [name, c]]) => h('button', { 'aria-label': name, title: name, 'aria-pressed': A.pages[at].paper === k, style: { '--c': c }, onclick: () => close([k]) }))),
    h('button', { onclick: () => close(['all']) }, 'いまの紙を全ページに使う')]);
  if (!v) return;
  if (v[0] === 'all') { A.pages.forEach(p => p.paper = A.pages[at].paper); await saveAlbums(); rebuild(); toast('全ページの紙をそろえた'); }
  else { A.pages[at].paper = v[0]; return commit(); }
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
  let cloth = a.cloth, names = a.names;
  return sheet(title, close => {
    const name = h('input', { type: 'text', value: a.title, maxLength: 40, id: 'albumName', placeholder: '例: 旅先のマグネット' });
    const sw = h('div', { className: 'swatches' }, CLOTHS.map((c, i) => h('button', { 'aria-label': `表紙の色 ${i + 1}`, 'aria-pressed': c === cloth, style: { '--c': c }, onclick: e => { cloth = c; sw.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === e.currentTarget)); } })));
    const nb = h('button', { 'aria-pressed': names, onclick: () => { names = !names; nb.setAttribute('aria-pressed', names); nb.textContent = label(); } });
    const label = () => names ? '品の名前をページに出す: 出す' : '品の名前をページに出す: 出さない'; nb.textContent = label();
    return [h('label', { for: 'albumName' }, 'アルバムの名前'), name, h('label', {}, '表紙の色'), sw, old && nb,
      h('button', { className: 'main', onclick: () => close({ title: name.value.trim() || 'アルバム', cloth, names }) }, old ? '保存' : '作る'),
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
const step = d => { const n = D.i + d; if (n < 0 || n >= D.list.length) return; D.i = n; drawDetail(); };
let dx0 = null;
$('detailStage').addEventListener('pointerdown', e => { dx0 = e.clientX; $('detailStage').setPointerCapture(e.pointerId); });
$('detailStage').addEventListener('pointerup', e => { if (dx0 === null) return; const d = e.clientX - dx0; dx0 = null; if (Math.abs(d) > 40) step(d < 0 ? 1 : -1); });
$('detailStage').addEventListener('pointercancel', () => dx0 = null);
addEventListener('keydown', e => { if ($('detail').hidden || $('sheet').open) return; if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); if (e.key === 'Escape') $('detailBack').click(); });
function closeDetail() { const b = D.onBack; D = null; $('detailStage').querySelectorAll('canvas').forEach(free); $('detailStage').replaceChildren(); b(); }
$('detailBack').onclick = closeDetail;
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
    if (v === 'cut') { const p = await cutAgain(await getImage(id)); if (p) await recut(id, p); show('detail'); }
    else if (v === 'del') {
      if (!await confirmSheet('この品を消す？', '画像ごと消えて、元に戻せない。', '消す')) return;
      await deleteItem(id); D.list.splice(D.i, 1); D.i = Math.min(D.i, D.list.length - 1);
      if (!D.list.length) return closeDetail();
    } else await editItem(id, v);
    await drawDetail();
  } catch (e) { fail(e); if (D) show('detail'); }
};
