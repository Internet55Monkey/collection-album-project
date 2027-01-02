import { $, h, phrases, show, sheet, confirmSheet, toast, fail } from './ui.js';
import { S, load, thumb, makeAlbum, saveAlbums, addItem, placedIds } from './state.js';
import { openAlbum, openDetail, albumForm, pieceButton, CLOTHS } from './album.js';
import { cutPhotos } from './cut.js';
import { makeBackup, markBackup, readBackup, restore } from './backup.js';

const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent), installed = matchMedia('(display-mode:standalone)').matches || navigator.standalone === true;
const mb = n => n < 1e6 ? `${Math.ceil(n / 1e3)}KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)}MB`;
const used = () => [...S.items.values()].reduce((a, i) => a + i.bytes, 0);
let tab = 'shelf', offline = '準備中';

export function goHome() { show('home'); drawHome(); }
function drawHome() {
  const shelf = tab === 'shelf';
  $('homeTitle').textContent = shelf ? '本棚' : '全部の品';
  $('shelf').hidden = !shelf; $('list').hidden = shelf;
  $('tabShelf').setAttribute('aria-pressed', shelf); $('tabList').setAttribute('aria-pressed', !shelf);
  const since = S.items.size - (S.lastBackup?.count || 0), nt = $('notice');
  if (iOS && !installed) nt.replaceChildren(h('b', {}, '先にホーム画面へ追加してほしい'), 'Safariの共有ボタン(□に↑)→「ホーム画面に追加」。Safariで開いたままだと、入れたアルバムが別の場所に保存され、しばらく開かないと消えることもある。');
  else if (since >= 20) nt.replaceChildren(h('b', {}, '控えを残しておこう'), `前の控えから${since}点増えた。右上の「控えと容量」から書き出せる。`);
  else nt.replaceChildren();
  if (shelf) $('shelf').replaceChildren(...S.albums.map(book), h('button', { className: 'newbook', onclick: newAlbum }, '＋ 新しいアルバム'));
  else {
    const placed = placedIds(), items = [...S.items.values()].reverse();
    $('list').replaceChildren(h('div', { className: 'lead' }, h('span', {}, items.length ? `${items.length}点` : 'まだ何も入っていない'), h('button', { className: 'main', onclick: addLoose }, '写真を追加')),
      ...items.map(i => pieceButton(i, () => openDetail(i.id, items.map(x => x.id), goHome), placed.has(i.id) ? '' : '未配置')));
  }
}
function book(a) {
  const ids = a.pages.flatMap(p => p.places.map(x => x.item)), cover = a.cover || ids[0];
  return h('button', { className: 'book', onclick: () => openAlbum(a) },
    h('span', { className: a.pages[0].wide ? 'cloth wide' : 'cloth', style: { '--c': a.cloth } }, cover && S.items.has(cover) ? h('img', { src: thumb(cover), alt: '' }) : null, h('span', { className: 'plate' }, h('span', {}, phrases(a.title)))),
    h('span', { className: 'count' }, `${ids.length}点・${a.pages.length}ページ`));
}
async function newAlbum() {
  try {
    const v = await albumForm('新しいアルバム', { title: '', cloth: CLOTHS[S.albums.length % CLOTHS.length], names: false }, false);
    if (!v) return;
    const a = makeAlbum(v.title, v.cloth, v.wide); S.albums.push(a);
    try { await saveAlbums(); } catch (e) { S.albums.pop(); throw e; }
    openAlbum(a);
  } catch (e) { fail(e); }
}
async function addLoose() {
  const blobs = await pickPhotos(); if (!blobs?.length) return;
  try { const n = await cutPhotos(blobs, (p, name) => addItem(p, name)); if (n) toast(`${n}点を入れた`); } catch (e) { fail(e); }
  goHome();
}
$('tabShelf').onclick = () => { tab = 'shelf'; drawHome(); }; $('tabList').onclick = () => { tab = 'list'; drawHome(); };

// 写真の選び方を出す。選ばれた画像の配列(やめたら null)を返す。
export async function pickPhotos() {
  let result = null;
  await sheet('写真を追加', close => {
    const f = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    f.onchange = () => { result = [...f.files]; close(); };
    return [f,
      h('button', { className: 'main', onclick: () => f.click() }, '撮る・写真から選ぶ'),
      h('button', { onclick: async () => {
        try {
          for (const c of await navigator.clipboard.read()) { const t = c.types.find(t => t.startsWith('image/')); if (t) { result = [await c.getType(t)]; return close(); } }
          toast('コピーされた画像が見つからない');
        } catch { toast('貼り付けできなかった。画像をコピーしてから押してほしい', 4000); }
      } }, 'コピーした画像を貼り付ける'),
      h('p', {}, '一度に何枚でも選べる。写真アプリで物を長押しして「コピー」したものは、切り抜かれたまま貼り付けられる。')];
  });
  return result;
}

$('menuBtn').onclick = () => {
  let file = null;
  sheet('控えと容量', close => {
    const n = S.items.size, lb = S.lastBackup, out = h('button', { className: 'main', disabled: !n && !S.albums.length }, '控えを書き出す'), st = h('p', {});
    out.onclick = async () => {
      try {
        if (!file) {
          out.disabled = true; out.textContent = '用意している…';
          file = await makeBackup((a, b) => out.textContent = `用意している… ${a} / ${b}`);
          out.disabled = false; out.textContent = `保存先を選ぶ(${mb(file.size)})`; return;
        }
        if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
        else { const u = URL.createObjectURL(file); h('a', { href: u, download: file.name }).click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
        await markBackup(); st.textContent = '書き出した。「ファイル」アプリやPCに置いておけば、iPhoneが壊れても戻せる。'; drawHome();
      } catch (e) { out.disabled = false; if (!file) out.textContent = '控えを書き出す'; if (e.name !== 'AbortError') fail(e); }
    };
    return [
      h('p', {}, n ? `${n}点で ${mb(used())}(1点あたり 約${mb(used() / n)})` : 'まだ何も入っていない'),
      h('p', {}, lb ? `最後の控え: ${new Date(lb.at).toLocaleDateString('ja-JP')}(${lb.count}点)` : '控えはまだない。ホーム画面のアイコンを消すとアルバムも消えるので、ときどき書き出してほしい。'),
      out, st,
      h('button', { onclick: () => { close(); $('restoreFile').value = ''; $('restoreFile').click(); } }, '控えから元に戻す'),
      h('p', {}, `電波なしで使う準備: ${offline}`),
      h('button', { className: 'quiet', onclick: () => close() }, '閉じる')];
  });
};
$('restoreFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const b = await readBackup(f);
    if (!await confirmSheet('この控えに戻す？', `控えの中身は ${b.j.items.length}点、アルバム${b.j.albums.length}冊。いまの ${S.items.size}点、${S.albums.length}冊と入れ替わる。`, '入れ替える')) return;
    toast('戻している…', 600000);
    await restore(b, (a, n) => toast(`戻している… ${a} / ${n}`, 600000));
    toast('控えから戻した'); goHome();
  } catch (x) { fail(x); }
};

async function prepareOffline() {
  if (!('serviceWorker' in navigator)) { offline = 'このブラウザではできない'; return; }
  try {
    if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => toast('アプリが新しくなった。一度閉じて開き直すと切り替わる', 6000), { once: true });
    await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise(ok => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
    for (const f of ['vendor/ort/ort.wasm.min.mjs', 'vendor/ort/ort-wasm-simd-threaded.mjs', 'vendor/ort/ort-wasm-simd-threaded.wasm', 'models/u2netp.onnx']) {
      const r = await fetch(f); if (!r.ok) throw new Error(f); await r.arrayBuffer();
    }
    offline = 'できている';
  } catch (e) { console.error(e); offline = 'まだできていない(電波のある所で開き直してほしい)'; }
}
try { await load(); goHome(); } catch (e) { fail(e); $('notice').textContent = '保存場所を開けなかった。プライベートブラウズでは使えない。'; }
navigator.storage?.persist?.().catch(() => {});
prepareOffline();
