import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ZipWriter, ZipReader } from '../js/zip.js';
import { autoPlace, newPage, slots, setGrid, setFree, swapTo, slotAt, upgrade, fitWidth } from '../js/layout.js';

let n = 0; const id = () => 'i' + n++;
const album = () => ({ pages: [newPage(id)] });

test('ZIP: 書いたものがそのまま読める / 壊れていれば気づく', async () => {
  const z = new ZipWriter(), big = new Uint8Array(70000).map((_, i) => i * 7);
  z.add('album.json', new TextEncoder().encode('{"名前":"はぢ"}')); z.add('a/b.bin', big);
  const blob = z.finish(), r = await ZipReader.open(blob);
  assert.equal(new TextDecoder().decode(await r.read('album.json')), '{"名前":"はぢ"}');
  assert.deepEqual(new Uint8Array(await r.read('a/b.bin')), big);
  const u = new Uint8Array(await blob.arrayBuffer()); u[1000] ^= 1;
  await assert.rejects((await ZipReader.open(new Blob([u]))).read('a/b.bin'));
  await assert.rejects(ZipReader.open(blob.slice(0, 500)));
  await assert.rejects(ZipReader.open(new Blob(['x'])));
});
test('自動配置: 空きから順に埋まり、いっぱいならページが増える', () => {
  const a = album();
  assert.deepEqual([...Array(9)].map(() => autoPlace(a, 0, { id: id(), aspect: 1 }, id)), [0, 0, 0, 0, 1, 1, 1, 1, 2]);
  a.pages[0].places.splice(1, 1);
  assert.equal(autoPlace(a, 0, { id: id(), aspect: 1 }, id), 0);
  assert.equal(new Set(a.pages[0].places.map(p => p.x + ',' + p.y)).size, 4);
});
const one = () => 1;
const items = a => a.pages.map(p => p.places.map(x => x.item));
const filled = n => { const a = album(); for (let i = 0; i < n; i++) autoPlace(a, 0, { id: 'p' + i, aspect: 1 }, id); return a; };
test('配置: どんな縦横比でもマスからはみ出さない', () => {
  for (const g of [1, 2, 4, 6, 9]) for (const asp of [.2, 1, 5]) { const s = slots(g)[0], w = fitWidth(asp, s); assert.ok(w <= s.cw && w / asp / 1.5 <= s.ch); }
});
test('枚数を減らすと、あふれた品はすぐ後ろのページに順番どおり移る', () => {
  const a = filled(5); // 4 + 1
  assert.equal(setGrid(a, 0, 1, one, id), 3);
  assert.deepEqual(items(a), [['p0'], ['p1'], ['p2'], ['p3'], ['p4']]);
  assert.equal(setGrid(a, 0, 9, one, id), 0); assert.equal(a.pages.length, 5);
});
test('好きなだけ: 何枚でも同じページに入り、枚数を決めると上から順に並ぶ', () => {
  const a = album(); setFree(a.pages[0]);
  for (let i = 0; i < 11; i++) assert.equal(autoPlace(a, 0, { id: 'p' + i, aspect: 1 }, id), 0);
  assert.equal(new Set(a.pages[0].places.slice(0, 9).map(p => p.x + ',' + p.y)).size, 9);
  a.pages[0].places.find(p => p.item === 'p7').y = 0; a.pages[0].places.find(p => p.item === 'p7').x = 0;
  assert.equal(setGrid(a, 0, 4, one, id), 2);
  assert.equal(items(a)[0][0], 'p7'); assert.deepEqual(items(a).flat().sort(), [...Array(11)].map((_, i) => 'p' + i).sort());
});
test('いっぱいのページからあふれても「好きなだけ」のページには入れない', () => {
  const a = filled(4); a.pages.push({ ...newPage(id), mode: 'free' });
  assert.equal(autoPlace(a, 0, { id: 'x', aspect: 1 }, id), 2); assert.equal(a.pages[2].mode, 'grid');
});
test('入れ替え: 品がある所へは交換、空いた所へは移動', () => {
  const a = filled(3), p = a.pages[0], at = i => slotAt(p, p.places[i].x, p.places[i].y);
  swapTo(p, p.places[0].id, 2, one); assert.deepEqual([at(0), at(1), at(2)], [2, 1, 0]);
  swapTo(p, p.places[0].id, 3, one); assert.deepEqual([at(0), at(1), at(2)], [3, 1, 0]);
});
test('前の版のページ: 置き方を変えずに設定だけつく', () => {
  const a = filled(3), b = filled(3); b.pages[0].places[1].r = 12;
  for (const x of [a, b]) { delete x.pages[0].mode; const before = structuredClone(x.pages[0].places); upgrade(x.pages[0], one); assert.deepEqual(x.pages[0].places, before); }
  assert.equal(a.pages[0].mode, 'grid'); assert.equal(b.pages[0].mode, 'free');
});
test('オフライン用の一覧に js の入れ忘れがない', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of readdirSync(new URL('../js', import.meta.url))) assert.ok(sw.includes(`'js/${f}'`), f);
});
