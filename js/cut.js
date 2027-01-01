import { $, show, toast, fail } from './ui.js';
import { MAX, blobToCanvas, alphaMask, maskFromAlpha, pack, canvas, free } from './image.js';

// ---- 自動切り抜き(別スレッド) ----
let worker, seq = 0; const waits = new Map();
function stopWorker() { worker?.terminate(); worker = null; for (const w of waits.values()) w.ng(new Error('中断')); waits.clear(); }
function auto(photo) {
  if (!worker) {
    worker = new Worker(new URL('./segment.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const w = waits.get(data.id); waits.delete(data.id); data.error ? w?.ng(new Error(data.error)) : w?.ok(data.alpha); };
    worker.onerror = e => { e.preventDefault?.(); stopWorker(); };
  }
  const { width: w, height: h } = photo, d = photo.getContext('2d').getImageData(0, 0, w, h), id = ++seq;
  return new Promise((ok, ng) => { waits.set(id, { ok, ng }); worker.postMessage({ id, rgba: d.data, w, h }, [d.data.buffer]); })
    .then(a => maskFromAlpha(a, w, h));
}
const fullMask = p => { const m = canvas(p.width, p.height), g = m.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, m.width, m.height); return m; };
// 自動で何も見つからなければ found=false
async function prepare(blob) {
  const photo = await blobToCanvas(blob, MAX);
  const ready = alphaMask(photo);
  if (ready) return { photo, mask: ready, found: true };
  try {
    const mask = await auto(photo), d = mask.getContext('2d').getImageData(0, 0, mask.width, mask.height).data;
    let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++;
    if (n > d.length / 4 * 0.004) return { photo, mask, found: true };
  } catch (e) { console.error(e); }
  return { photo, mask: fullMask(photo), found: false };
}

// ---- 切り抜き画面 ----
const cv = $('cutCanvas'), g = cv.getContext('2d');
let cur = null, view = { z: 1, x: 0, y: 0 }, composed = null, raf = 0, brush = 'erase', answer = null;
const press = (a, b, on) => { $(a).setAttribute('aria-pressed', on); $(b).setAttribute('aria-pressed', !on); };

function setCur(c) {
  if (cur) { free(cur.photo); free(cur.mask); cur.undo.forEach(free); free(composed); composed = null; }
  cur = c && { ...c, undo: [], full: false };
  view = { z: 1, x: 0, y: 0 };
  $('cutSave').disabled = !c; $('modeCut').disabled = $('modeFull').disabled = !c;
  press('modeCut', 'modeFull', true); $('brushRow').hidden = false; $('cutUndo').disabled = true;
  draw();
}
function base() { // 写真1pxが画面の何pxか
  const r = cv.getBoundingClientRect();
  return { r, k: cur ? Math.min((r.width - 24) / cur.photo.width, (r.height - 24) / cur.photo.height) : 1 };
}
function draw() { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); }
function paint() {
  const { r, k } = base(), dpr = Math.min(3, devicePixelRatio || 1);
  if (!r.width) return;
  const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  if (!cur) return;
  const s = k * view.z;
  g.setTransform(dpr * s, 0, 0, dpr * s, dpr * (r.width / 2 + view.x), dpr * (r.height / 2 + view.y));
  const x = -cur.photo.width / 2, y = -cur.photo.height / 2;
  if (cur.full) { g.drawImage(cur.photo, x, y); return; }
  composed ||= canvas(cur.photo.width, cur.photo.height);
  const c = composed.getContext('2d');
  c.globalCompositeOperation = 'copy'; c.drawImage(cur.photo, 0, 0);
  c.globalCompositeOperation = 'destination-in'; c.drawImage(cur.mask, 0, 0);
  g.globalAlpha = .2; g.drawImage(cur.photo, x, y); g.globalAlpha = 1;
  g.drawImage(composed, x, y);
}
addEventListener('resize', () => cur && draw());

const pts = new Map(); let stroke = null, pinch = null;
const toPhoto = e => { const { r, k } = base(), s = k * view.z; return { x: (e.clientX - r.left - r.width / 2 - view.x) / s + cur.photo.width / 2, y: (e.clientY - r.top - r.height / 2 - view.y) / s + cur.photo.height / 2, s }; };
function dab(a, b) {
  const m = cur.mask.getContext('2d');
  m.globalCompositeOperation = brush === 'erase' ? 'destination-out' : 'source-over';
  m.strokeStyle = '#fff'; m.lineCap = m.lineJoin = 'round'; m.lineWidth = $('brSize').value / b.s;
  m.beginPath(); m.moveTo(a.x, a.y); m.lineTo(b.x + .01, b.y); m.stroke(); draw();
}
function undo() {
  const last = cur?.undo.pop(); if (!last) return;
  const m = cur.mask.getContext('2d'); m.globalCompositeOperation = 'copy'; m.drawImage(last, 0, 0); m.globalCompositeOperation = 'source-over';
  free(last); $('cutUndo').disabled = !cur.undo.length; draw();
}
function pinchNow() { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
const st = $('cutStage');
st.addEventListener('pointerdown', e => {
  if (!cur || !e.isPrimary && !pts.size) return;
  st.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 2) { if (stroke) { undo(); stroke = null; } pinch = { ...pinchNow(), view: { ...view } }; }
  else if (pts.size === 1 && !cur.full) {
    const c = canvas(cur.mask.width, cur.mask.height); c.getContext('2d').drawImage(cur.mask, 0, 0);
    cur.undo.push(c); if (cur.undo.length > 6) free(cur.undo.shift());
    $('cutUndo').disabled = false;
    stroke = toPhoto(e); dab(stroke, stroke);
  }
});
st.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId) || !cur) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pts.size === 2) {
    const n = pinchNow(), r = cv.getBoundingClientRect(), z = Math.min(8, Math.max(1, pinch.view.z * n.d / pinch.d)), q = z / pinch.view.z;
    const ox = pinch.x - r.left - r.width / 2, oy = pinch.y - r.top - r.height / 2;
    view = z === 1 ? { z: 1, x: 0, y: 0 } : { z, x: n.x - pinch.x + ox - (ox - pinch.view.x) * q, y: n.y - pinch.y + oy - (oy - pinch.view.y) * q };
    draw();
  } else if (stroke) { const p = toPhoto(e); dab(stroke, p); stroke = p; }
});
const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) stroke = null; };
st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);

const setMode = full => { if (!cur) return; cur.full = full; press('modeCut', 'modeFull', !full); $('brushRow').hidden = full; draw(); };
$('modeCut').onclick = () => setMode(false); $('modeFull').onclick = () => setMode(true);
const setBrush = b => { brush = b; press('brErase', 'brRestore', b === 'erase'); };
$('brErase').onclick = () => setBrush('erase'); $('brRestore').onclick = () => setBrush('restore');
$('cutUndo').onclick = undo;
for (const [id, v] of [['cutCancel', 'cancel'], ['cutSkip', 'skip'], ['cutSave', 'save'], ['cutAll', 'all']]) $(id).onclick = () => answer?.(v);
const ask = () => new Promise(ok => { answer = v => { answer = null; ok(v); }; });
const packCur = () => pack(cur.photo, cur.full ? null : cur.mask);

// 写真を順番に切り抜く。1点できるごとに save(packed, 名前) を呼ぶ。保存した数を返す。
export async function cutPhotos(blobs, save) {
  show('cut'); setBrush('erase');
  let saved = 0, missed = 0, bad = 0, autoRest = false;
  const many = blobs.length > 1;
  $('cutName').hidden = false;
  try {
    for (let i = 0; i < blobs.length; i++) {
      setCur(null);
      $('cutTitle').textContent = many ? `${i + 1} / ${blobs.length}` : '切り抜き';
      $('cutName').value = ''; $('cutSkip').hidden = !many; $('cutAll').hidden = i >= blobs.length - 1 || autoRest;
      $('cutBusy').textContent = worker ? '切り抜いている…' : '切り抜いている…(最初の1枚は少し時間がかかる)';
      // 待っている間でも「やめる」「残りも自動で」は受けつける
      let early = null; answer = v => { early = v; if (v === 'all') { autoRest = true; $('cutAll').hidden = true; } };
      let p;
      try { p = await prepare(blobs[i]); } catch (e) { bad++; if (!many) throw e; continue; }
      if (early === 'cancel') { free(p.photo); free(p.mask); break; }
      if (early === 'skip') { free(p.photo); free(p.mask); continue; }
      setCur(p); $('cutBusy').textContent = '';
      if (!p.found) { missed++; if (!autoRest) $('cutBusy').textContent = '自動では見分けられなかった。なぞって消すか「写真のまま」で'; else cur.full = true; }
      for (;;) {
        const a = autoRest ? 'save' : await ask();
        if (a === 'cancel') return saved;
        if (a === 'skip') break;
        if (a === 'all') { autoRest = true; $('cutAll').hidden = true; }
        try { $('cutSave').disabled = true; await save(await packCur(), $('cutName').value); saved++; break; }
        catch (e) { autoRest = false; $('cutSave').disabled = false; fail(e); }
      }
    }
    if (bad) toast(`${bad}枚は開けなかった`, 4000);
    else if (autoRest && missed) toast(`${missed}枚は見分けられず、写真のまま保存した`, 4000);
    return saved;
  } finally { answer = null; setCur(null); stopWorker(); }
}

// 保存してある品の切り抜きを直す。やめたら null
export async function cutAgain(image) {
  show('cut'); setBrush('erase'); setCur(null);
  $('cutTitle').textContent = '切り抜きを直す'; $('cutSkip').hidden = $('cutAll').hidden = $('cutName').hidden = true; $('cutBusy').textContent = '';
  try {
    const photo = await blobToCanvas(new Blob([image.color], { type: 'image/jpeg' }), MAX);
    let mask;
    if (image.mask) { const c = await blobToCanvas(new Blob([image.mask], { type: 'image/png' }), MAX); mask = maskFromAlpha(c.getContext('2d').getImageData(0, 0, c.width, c.height).data, c.width, c.height, 4, 3); free(c); }
    else mask = fullMask(photo);
    setCur({ photo, mask }); if (!image.mask) setMode(true);
    for (;;) {
      if (await ask() === 'cancel') return null;
      try { return await packCur(); } catch (e) { fail(e); }
    }
  } finally { answer = null; setCur(null); }
}
