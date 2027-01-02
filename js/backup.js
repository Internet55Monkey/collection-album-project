import * as db from './db.js';
import { ZipWriter, ZipReader } from './zip.js';
import { S, uid, load, resetThumbs } from './state.js';

export async function makeBackup(progress) {
  const z = new ZipWriter(), items = [...S.items.values()], metas = [];
  let n = 0;
  for (const it of items) {
    const im = await db.getImage(it.id);
    if (!im) throw new Error('画像が見つからない品がある: ' + (it.name || it.id));
    z.add(`photos/${it.id}.jpg`, im.color);
    if (im.mask) z.add(`masks/${it.id}.png`, im.mask);
    if (im.art) z.add(`arts/${it.id}.jpg`, im.art);
    z.add(`cutouts-small/${it.id}.png`, it.thumb);
    const { thumb, ...meta } = it;
    metas.push({ ...meta, box: im.box, hasMask: !!im.mask, hasArt: !!im.art });
    progress?.(++n, items.length);
  }
  z.add('album.json', new TextEncoder().encode(JSON.stringify({ app: 'collection-album', version: 1, made: new Date().toISOString(), items: metas, albums: S.albums })));
  const d = new Date(), p = v => String(v).padStart(2, '0');
  return new File([z.finish()], `album-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`, { type: 'application/zip' });
}
export async function markBackup() {
  const v = { at: Date.now(), count: S.items.size };
  await db.write(t => t.kv.put(v, 'lastBackup')); S.lastBackup = v;
}

export async function readBackup(file) {
  const z = await ZipReader.open(file);
  let j;
  try { j = JSON.parse(new TextDecoder().decode(await z.read('album.json'))); } catch { throw new Error('このアプリの控えではないようだ'); }
  if (j.app !== 'collection-album' || j.version !== 1 || !Array.isArray(j.items) || !Array.isArray(j.albums)) throw new Error('このアプリの控えではないようだ');
  for (const i of j.items) if (!z.has(`photos/${i.id}.jpg`) || !z.has(`cutouts-small/${i.id}.png`) || (i.hasArt && !z.has(`arts/${i.id}.jpg`)) || (i.hasMask && !z.has(`masks/${i.id}.png`))) throw new Error('控えの中身が足りない');
  return { z, j };
}

// いまの中身を控えの中身に入れ替える。画像を全部読み終えてから最後に一度で切り替えるので、途中で失敗しても元のアルバムは残る。
export async function restore({ z, j }, progress) {
  const map = new Map(j.items.map(i => [i.id, uid()])), old = await db.imageKeys(), items = [];
  try {
    for (const i of j.items) {
      const { box, hasMask, hasArt, ...m } = i, id = map.get(i.id);
      const color = await z.read(`photos/${i.id}.jpg`), mask = hasMask ? await z.read(`masks/${i.id}.png`) : null, art = hasArt ? { art: await z.read(`arts/${i.id}.jpg`) } : {};
      items.push({ ...m, id, thumb: await z.read(`cutouts-small/${i.id}.png`) });
      await db.write(t => t.images.put({ id, color, mask, box, ...art }));
      progress?.(items.length, j.items.length);
    }
    const albums = structuredClone(j.albums);
    for (const a of albums) {
      a.cover = map.get(a.cover) || null;
      for (const p of a.pages) p.places = p.places.filter(x => map.has(x.item)).map(x => ({ ...x, item: map.get(x.item) }));
    }
    await db.write(t => { t.items.clear(); items.forEach(i => t.items.put(i)); t.kv.put(albums, 'albums'); old.forEach(k => t.images.delete(k)); });
  } catch (e) {
    await db.write(t => map.forEach(id => t.images.delete(id))).catch(() => {});
    throw e;
  }
  resetThumbs(); await load();
}
