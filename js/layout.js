// ページ上の配置の計算。x,y は部品の中心(ページの幅・高さに対する割合)、w は幅(ページ幅に対する割合)。
export const PAGE_RATIO = 1.5; // 高さ / 幅
export const GRIDS = { 1: [1, 1], 2: [1, 2], 4: [2, 2], 6: [2, 3], 9: [3, 3] };
const PAD_X = 0.06, PAD_Y = 0.05;

export function slots(n) {
  const [cols, rows] = GRIDS[n] || GRIDS[4];
  const cw = (1 - PAD_X * 2) / cols, ch = (1 - PAD_Y * 2) / rows;
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    out.push({ x: PAD_X + cw * (c + 0.5), y: PAD_Y + ch * (r + 0.5), cw, ch });
  }
  return out;
}

// aspect = 幅 / 高さ
export function fitWidth(aspect, slot) {
  return Math.min(slot.cw * 0.9, slot.ch * PAGE_RATIO * 0.82 * aspect);
}

const inside = (p, s) => Math.abs(p.x - s.x) < s.cw / 2 && Math.abs(p.y - s.y) < s.ch / 2;

export function freeSlot(page) {
  return slots(page.grid).find(s => !page.places.some(p => inside(p, s))) || null;
}

// いまのページの空きに置く。なければ後ろの空き、それもなければ新しいページを足す。置いたページ番号を返す。
export function autoPlace(album, fromPage, item, makeId) {
  let i = Math.max(0, fromPage);
  for (; i < album.pages.length; i++) if (freeSlot(album.pages[i])) break;
  if (i >= album.pages.length) {
    i = album.pages.length;
    const like = album.pages[Math.min(Math.max(0, fromPage), i - 1)];
    album.pages.push(newPage(makeId, like));
  }
  const s = freeSlot(album.pages[i]);
  album.pages[i].places.push({ id: makeId(), item: item.id, x: s.x, y: s.y, w: fitWidth(item.aspect, s), r: 0, b: true });
  return i;
}

export function newPage(makeId, like) {
  return { id: makeId(), paper: like?.paper || 'sumi', grid: like?.grid || 4, places: [] };
}

// 置いてあるものを、選んだ分割数のマスに順番どおり並べ直す。入りきらない分は後ろに続くマスへ重ねず、枠を増やす。
export function tidy(page, grid, aspectOf) {
  page.grid = [1, 2, 4, 6, 9].find(n => n >= grid && n >= page.places.length) || 9;
  const ss = slots(page.grid);
  page.places.forEach((p, i) => {
    const s = ss[i % ss.length];
    Object.assign(p, { x: s.x, y: s.y, r: 0, w: fitWidth(aspectOf(p.item), s) });
  });
}
