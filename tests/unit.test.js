import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ZipWriter, ZipReader } from '../js/zip.js';
import { autoPlace, newPage, tidy, slots } from '../js/layout.js';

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
test('配置: どんな縦横比でもマスからはみ出さない', () => {
  for (const g of [1, 2, 4, 6, 9]) for (const asp of [.2, 1, 5]) {
    const p = { ...newPage(id), grid: g, places: [{ id: 'x', item: 'y' }] }; tidy(p, g, () => asp);
    const s = slots(g)[0], w = p.places[0].w; assert.ok(w <= s.cw && w / asp / 1.5 <= s.ch);
  }
});
test('整列: 入りきらない数なら枠を増やす', () => {
  const a = album(); for (let i = 0; i < 4; i++) autoPlace(a, 0, { id: id(), aspect: 1 }, id);
  tidy(a.pages[0], 1, () => 1); assert.equal(a.pages[0].grid, 4);
});
test('オフライン用の一覧に js の入れ忘れがない', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const f of readdirSync(new URL('../js', import.meta.url))) assert.ok(sw.includes(`'js/${f}'`), f);
});
