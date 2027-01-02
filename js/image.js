export const MAX = 1200;         // 保存する画像の長辺
const THUMB = 220;
export const PAD = 0.035;        // 白フチぶんの余白(長辺に対する割合)

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
export const toBlob = (c, type, q) => new Promise((ok, ng) => c.toBlob(b => b ? ok(b) : ng(new Error('画像にできなかった')), type, q));
export const free = c => { if (c) c.width = c.height = 0; };

export async function blobToCanvas(blob, max = Infinity) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image(); img.src = url;
    try { await img.decode(); } catch { throw new Error('この写真は開けなかった'); }
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = canvas(img.naturalWidth * k, img.naturalHeight * k);
    const g = c.getContext('2d', { willReadFrequently: max !== Infinity });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

// 透明な部分をもつ画像(iPhoneの写真アプリで切り抜いたものなど)なら、その透明部分をそのまま切り抜きに使う。
export function alphaMask(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  let clear = 0;
  for (let i = 3; i < d.data.length; i += 4) if (d.data[i] < 128) clear++;
  if (clear < d.data.length / 4 * 0.01) return null;
  return maskFromAlpha(d.data, c.width, c.height, 4, 3);
}
export function maskFromAlpha(a, w, h, step = 1, off = 0) {
  const m = canvas(w, h), g = m.getContext('2d', { willReadFrequently: true }), d = g.createImageData(w, h);
  d.data.fill(255);
  for (let i = 0; i < w * h; i++) d.data[i * 4 + 3] = a[i * step + off];
  g.putImageData(d, 0, 0);
  return m;
}
export function bounds(mask) {
  const { width: w, height: h } = mask, d = mask.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 40) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 - x0 < 8 || y1 - y0 < 8 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// 写真と切り抜き型から、保存用のデータを作る。写真は切り抜いた周りを少し残すので、あとで直せる。
export async function pack(photo, mask) {
  const all = { x: 0, y: 0, w: photo.width, h: photo.height };
  const box = mask ? bounds(mask) : all;
  if (!box) throw new Error('切り抜いた部分が残っていない。「戻す」でなぞるか「写真のまま」を選んでほしい');
  const m = mask ? Math.round(Math.max(box.w, box.h) * 0.08) : 0;
  const x = Math.max(0, box.x - m), y = Math.max(0, box.y - m);
  const w = Math.min(photo.width, box.x + box.w + m) - x, h = Math.min(photo.height, box.y + box.h + m) - y;
  const c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.drawImage(photo, -x, -y);
  const color = await (await toBlob(c, 'image/jpeg', 0.86)).arrayBuffer();
  let mb = null;
  if (mask) {
    const mc = canvas(w, h); mc.getContext('2d').drawImage(mask, -x, -y);
    mb = await (await toBlob(mc, 'image/png')).arrayBuffer(); free(mc);
  }
  free(c);
  return finish({ color, mask: mb, box: { x: box.x - x, y: box.y - y, w: box.w, h: box.h } });
}
// 一覧用の小さい画像と、容量・縦横比を求める
async function finish(image) {
  const { box } = image, full = await compose(image), k = Math.min(1, THUMB / Math.max(full.width, full.height));
  const t = canvas(full.width * k, full.height * k), tg = t.getContext('2d');
  tg.imageSmoothingQuality = 'high'; tg.drawImage(full, 0, 0, t.width, t.height);
  const thumb = await (await toBlob(t, 'image/png')).arrayBuffer();
  const aspect = (box.w + 2 * padOf(box)) / (box.h + 2 * padOf(box));
  free(full); free(t);
  return { image, thumb, aspect, bytes: image.color.byteLength + (image.mask?.byteLength || 0) + (image.art?.byteLength || 0) + thumb.byteLength };
}

// 加工する。元の写真(color)はそのまま残し、加工した絵(art)を別に持つ。name が null なら元の写真に戻す。
export async function withEffect({ art, ...image }, name) {
  if (name) {
    const c = await blobToCanvas(new Blob([image.color], { type: 'image/jpeg' })), { width: w, height: h } = c, g = c.getContext('2d');
    let alpha = null;
    if (image.mask) {
      const m = await blobToCanvas(new Blob([image.mask], { type: 'image/png' })), d = m.getContext('2d').getImageData(0, 0, w, h).data;
      alpha = new Uint8Array(w * h); for (let i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3];
      free(m);
    }
    const rgba = g.getImageData(0, 0, w, h).data, worker = new Worker(new URL('./effect.worker.js', import.meta.url), { type: 'module' });
    try {
      const out = await new Promise((ok, ng) => {
        worker.onmessage = ({ data }) => data.error ? ng(new Error(data.error)) : ok(data.out);
        worker.onerror = () => ng(new Error('加工できなかった'));
        worker.postMessage({ name, rgba, w, h, alpha }, [rgba.buffer]);
      });
      g.putImageData(new ImageData(out, w, h), 0, 0);
    } finally { worker.terminate(); }
    image.art = await (await toBlob(c, 'image/jpeg', 0.86)).arrayBuffer(); free(c);
  }
  return { ...await finish(image), effect: name };
}
const padOf = b => Math.max(b.w, b.h) * PAD;

// 保存したデータ → 切り抜き済みの絵
export async function compose(image, max = Infinity) {
  const { box } = image;
  const k = Math.min(1, max / Math.max(box.w, box.h));
  const c = canvas(box.w * k, box.h * k), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const put = async (buf, type) => {
    const s = await blobToCanvas(new Blob([buf], { type }));
    g.drawImage(s, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height); free(s);
  };
  await put(image.art || image.color, 'image/jpeg');
  if (image.mask) { g.globalCompositeOperation = 'destination-in'; await put(image.mask, 'image/png'); }
  return c;
}

// まわりに余白をつけ、必要ならシールのような白フチを描く
export function sticker(src, border) {
  const p = Math.round(Math.max(src.width, src.height) * PAD);
  const c = canvas(src.width + p * 2, src.height + p * 2), g = c.getContext('2d');
  if (border) {
    const r = p * 0.72;
    for (let i = 0; i < 28; i++) { const t = i / 28 * Math.PI * 2; g.drawImage(src, p + Math.cos(t) * r, p + Math.sin(t) * r); }
    g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fdfdfa'; g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-over';
  }
  g.drawImage(src, p, p);
  return c;
}
