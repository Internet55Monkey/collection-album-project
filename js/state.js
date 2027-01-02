import * as db from './db.js';
import { autoPlace, newPage, refit, upgrade } from './layout.js';

export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(36).padStart(2, '0')).join('');
export const S = { items: new Map(), albums: [], lastBackup: null };

export async function load() {
  const [items, albums, last, keys] = await Promise.all([db.allItems(), db.getKV('albums'), db.getKV('lastBackup'), db.imageKeys()]);
  S.items = new Map(items.sort((a, b) => a.created - b.created).map(i => [i.id, i]));
  S.albums = albums || []; for (const a of S.albums) for (const p of a.pages) upgrade(p, aspectOf);
  S.lastBackup = last || null;
  const orphans = keys.filter(k => !S.items.has(k)); // 途中で終わった復元の残り
  if (orphans.length) await db.write(t => orphans.forEach(k => t.images.delete(k)));
}
export const aspectOf = id => S.items.get(id)?.aspect || 1;
export const saveAlbums = () => db.write(t => t.kv.put(S.albums, 'albums'));

const urls = new Map();
export function thumb(id) {
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(new Blob([S.items.get(id).thumb], { type: 'image/png' })));
  return urls.get(id);
}
function dropThumb(id) { if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } }
export function resetThumbs() { for (const id of [...urls.keys()]) dropThumb(id); }

// 新しい品を保存する。target があればそのアルバムの空きにも置き、置いたページ番号を返す。
export async function addItem(packed, name, target) {
  const { image, ...rest } = packed;
  const item = { id: uid(), name: name.trim(), memo: '', created: Date.now(), ...rest };
  const album = target && structuredClone(target.album);
  const page = album ? autoPlace(album, target.page, item, uid) : -1;
  const albums = album ? S.albums.map(a => a.id === album.id ? album : a) : S.albums;
  await db.write(t => { t.items.put(item); t.images.put({ id: item.id, ...image }); t.kv.put(albums, 'albums'); });
  S.items.set(item.id, item);
  if (album) Object.assign(target.album, album);
  return page;
}
export async function recut(id, packed) {
  const { image, ...rest } = packed, old = S.items.get(id), item = { ...old, ...rest };
  const albums = structuredClone(S.albums);
  for (const a of albums) for (const p of a.pages) refit(p, id, item.aspect);
  await db.write(t => { t.items.put(item); t.images.put({ id, ...image }); t.kv.put(albums, 'albums'); });
  S.items.set(id, item); dropThumb(id);
  albums.forEach((a, i) => Object.assign(S.albums[i], a));
}
export async function editItem(id, patch) {
  const item = { ...S.items.get(id), ...patch };
  await db.write(t => t.items.put(item)); S.items.set(id, item);
}
export async function deleteItem(id) {
  const albums = structuredClone(S.albums);
  for (const a of albums) { if (a.cover === id) a.cover = null; for (const p of a.pages) p.places = p.places.filter(x => x.item !== id); }
  await db.write(t => { t.items.delete(id); t.images.delete(id); t.kv.put(albums, 'albums'); });
  S.items.delete(id); dropThumb(id);
  albums.forEach((a, i) => Object.assign(S.albums[i], a));
}
export function makeAlbum(title, cloth, wide) {
  return { id: uid(), title, cloth, cover: null, names: false, last: 0, spread: false, pages: [newPage(uid, { wide })] };
}
export const placedIds = () => new Set(S.albums.flatMap(a => a.pages.flatMap(p => p.places.map(x => x.item))));
