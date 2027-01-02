// 写真の加工。rgba と型(alpha、なければ null)を受け取り、加工した rgba を返す。切り抜きの外の色は混ぜない。
export const EFFECTS = { illust: 'イラスト調', oil: '油絵調' };

export function applyEffect(name, rgba, w, h, alpha) {
  const W = new Float32Array(w * h);
  for (let i = 0; i < W.length; i++) W[i] = alpha ? alpha[i] / 255 : 1;
  const src = [0, 1, 2].map(c => Float32Array.from({ length: w * h }, (_, i) => rgba[i * 4 + c] / 255));
  const out = name === 'oil' ? oil(src, W, w, h) : illust(src, W, w, h);
  const o = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { for (let c = 0; c < 3; c++) o[i * 4 + c] = out[c][i] * 255; o[i * 4 + 3] = 255; }
  return o;
}
const lum = ([r, g, b]) => r.map((v, i) => v * .299 + g[i] * .587 + b[i] * .114);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// 半径 r の平均ぼかし
export function box(s, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const k = y * w; let sum = 0;
    for (let x = -r; x <= r; x++) sum += s[k + clamp(x, 0, w - 1)];
    for (let x = 0; x < w; x++) { t[k + x] = sum / n; sum += s[k + Math.min(w - 1, x + r + 1)] - s[k + Math.max(0, x - r)]; }
  }
  const sum = new Float64Array(w);
  for (let y = -r; y <= r; y++) { const k = clamp(y, 0, h - 1) * w; for (let x = 0; x < w; x++) sum[x] += t[k + x]; }
  for (let y = 0; y < h; y++) {
    const a = Math.min(h - 1, y + r + 1) * w, b = Math.max(0, y - r) * w, k = y * w;
    for (let x = 0; x < w; x++) { o[k + x] = sum[x] / n; sum[x] += t[a + x] - t[b + x]; }
  }
  return o;
}
const mul = (a, b) => a.map((v, i) => v * b[i]);
const blur = (s, w, h, r) => box(box(s, w, h, r), w, h, r);

// まわり8方向の小さな面のうち、色のばらつきが少ない面の色で塗る。輪郭を残したまま、筆で置いたような色の面になる。
function patches(src, W, w, h, r) {
  const b = Math.max(1, Math.round(r / 2)), L = lum(src), m = box(W, w, h, b);
  const ch = src.map(c => box(mul(c, W), w, h, b)), l1 = box(mul(L, W), w, h, b), l2 = box(mul(mul(L, L), W), w, h, b);
  const off = [...Array(8)].map((_, k) => [Math.round(Math.cos(k * Math.PI / 4) * b * 1.1), Math.round(Math.sin(k * Math.PI / 4) * b * 1.1)]);
  const out = src.map(c => new Float32Array(c));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, R = 0, G = 0, B = 0;
    for (const [dx, dy] of off) {
      const j = clamp(y + dy, 0, h - 1) * w + clamp(x + dx, 0, w - 1), q = m[j];
      if (q < .05) continue;
      const a = l1[j] / q, v = Math.max(0, l2[j] / q - a * a), t = .0004 + v;
      const k = q * q / (t * t * t * t); // ばらつきが少ない面ほど強く効く
      s += k; R += k * ch[0][j] / q; G += k * ch[1][j] / q; B += k * ch[2][j] / q;
    }
    if (s > 0) { const i = y * w + x; out[0][i] = R / s; out[1][i] = G / s; out[2][i] = B / s; }
  }
  return out;
}
function saturate(c, k) {
  const L = lum(c); return c.map(p => p.map((v, i) => clamp(L[i] + (v - L[i]) * k, 0, 1)));
}

// イラスト調: 色を面に分けて、はっきりした線をのせる
function illust(src, W, w, h) {
  const S = Math.max(w, h), r = Math.max(2, Math.round(S / 260));
  let c = patches(patches(src, W, w, h, r), W, w, h, r);
  const L = lum(c), N = 7;
  const q = L.map(v => { const t = v * N, f = Math.floor(t); return (f + smooth(.35, .65, t - f)) / N; }); // 明るさを段にする
  c = saturate(c.map(p => p.map((v, i) => clamp(v * (q[i] + .04) / (L[i] + .04), 0, 1))), 1.35);
  const e = Math.max(1, Math.round(S / 700)), n1 = blur(W, w, h, e), n2 = blur(W, w, h, e * 2), WL = mul(lum(src).map((v, i) => v * .5 + L[i] * .5), W);
  const a = blur(WL, w, h, e), b = blur(WL, w, h, e * 2);
  return c.map(p => p.map((v, i) => {
    const d = n1[i] > .01 && n2[i] > .01 ? b[i] / n2[i] - a[i] / n1[i] : 0; // 周りより暗い所が線になる
    return clamp(Math.pow(v, .92) * (1 - .85 * smooth(.012, .05, d)), 0, 1);
  }));
}

// 油絵調: 大きめの色の面に、輪郭の向きに沿った筆あとの凹凸をつける
function oil(src, W, w, h) {
  const S = Math.max(w, h), r = Math.max(3, Math.round(S / 150));
  const c = saturate(patches(patches(src, W, w, h, r), W, w, h, Math.round(r * .7)), 1.25), L = blur(mul(lum(c), W), w, h, 2);
  const xx = new Float32Array(w * h), yy = new Float32Array(w * h), xy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, gx = L[i + 1] - L[i - 1], gy = L[i + w] - L[i - w];
    xx[i] = gx * gx; yy[i] = gy * gy; xy[i] = gx * gy;
  }
  const A = blur(xx, w, h, r), B = blur(yy, w, h, r), C = blur(xy, w, h, r);
  const grain = Math.max(1, Math.round(S / 600));
  let noise = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let n = Math.imul((x / grain | 0) * 374761393 + (y / grain | 0) * 668265263, 1274126177); n ^= n >>> 15; n = Math.imul(n, 2246822519); noise[y * w + x] = ((n ^ n >>> 13) >>> 0) / 4294967296; }
  const H = new Float32Array(w * h), len = Math.max(6, Math.round(S / 70)), step = Math.max(1, S / 700), K = Math.round(len / step);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (W[i] === 0) continue;
    const t = .5 * Math.atan2(2 * C[i], A[i] - B[i] + 1e-7) + Math.PI / 2, dx = Math.cos(t) * step, dy = Math.sin(t) * step;
    let s = 0;
    for (let k = -K; k <= K; k++) s += noise[clamp(Math.round(y + dy * k), 0, h - 1) * w + clamp(Math.round(x + dx * k), 0, w - 1)];
    H[i] = s / (2 * K + 1);
  }
  const hh = box(H, w, h, 1), d = Math.max(1, Math.round(S / 900));
  return c.map(p => p.map((v, i) => {
    const x = i % w, y = i / w | 0;
    const e = x > d && y > d && x < w - d && y < h - d ? hh[i] - hh[i - d * w - d] : 0; // 左上から光を当てる
    return clamp(v * (1 + (hh[i] - .5) * .7) + e * 1.1, 0, 1);
  }));
}
