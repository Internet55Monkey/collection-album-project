// 自動切り抜き。写真はiPhoneの外に送らず、この中だけで計算する。
import * as ort from '../vendor/ort/ort.wasm.min.mjs';
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
const N = 320;
let session;
const load = () => session ||= ort.InferenceSession.create(new URL('../models/u2netp.onnx', import.meta.url).href, { executionProviders: ['wasm'] })
  .catch(e => { session = null; throw e; });

onmessage = async ({ data: { id, rgba, w, h } }) => {
  try {
    const s = await load();
    const out = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input(rgba, w, h), [1, 3, N, N]) }))[s.outputNames[0]].data;
    const alpha = refine(out, rgba, w, h);
    postMessage({ id, alpha }, [alpha.buffer]);
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};

function input(px, w, h) {
  // 面積平均で 320x320 に縮める
  const sum = new Float32Array(N * N * 3), x = new Float32Array(N * N * 3);
  let max = 1;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = Math.floor(i * w / N), x1 = Math.max(x0 + 1, Math.floor((i + 1) * w / N));
    const y0 = Math.floor(j * h / N), y1 = Math.max(y0 + 1, Math.floor((j + 1) * h / N));
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let q = x0; q < x1; q++) { const k = (y * w + q) * 4; r += px[k]; g += px[k + 1]; b += px[k + 2]; n++; }
    const o = (j * N + i) * 3; sum[o] = r / n; sum[o + 1] = g / n; sum[o + 2] = b / n;
    max = Math.max(max, sum[o], sum[o + 1], sum[o + 2]);
  }
  const M = [0.485, 0.456, 0.406], S = [0.229, 0.224, 0.225];
  for (let c = 0; c < 3; c++) for (let k = 0; k < N * N; k++) x[c * N * N + k] = (sum[k * 3 + c] / max - M[c]) / S[c];
  return x;
}

// 粗い型を写真の輪郭に沿わせる(ガイデッドフィルタ)
function refine(m, px, w, h) {
  let lo = Infinity, hi = -Infinity;
  for (const v of m.subarray(0, N * N)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const n = w * h, I = new Float32Array(n), P = new Float32Array(n), d = hi - lo || 1;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(N - 1, Math.max(0, (y + .5) * N / h - .5)), y0 = fy | 0, y1 = Math.min(N - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(N - 1, Math.max(0, (x + .5) * N / w - .5)), x0 = fx | 0, x1 = Math.min(N - 1, x0 + 1), tx = fx - x0, k = y * w + x;
      const a = m[y0 * N + x0] * (1 - tx) + m[y0 * N + x1] * tx, b = m[y1 * N + x0] * (1 - tx) + m[y1 * N + x1] * tx;
      P[k] = (a * (1 - ty) + b * ty - lo) / d;
      I[k] = (px[k * 4] * .299 + px[k * 4 + 1] * .587 + px[k * 4 + 2] * .114) / 255;
    }
  }
  const r = Math.max(2, Math.round(Math.max(w, h) / 200)), eps = 1e-3;
  const mul = (a, b) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o; };
  const mI = box(I, w, h, r), mP = box(P, w, h, r), II = box(mul(I, I), w, h, r), IP = box(mul(I, P), w, h, r);
  for (let i = 0; i < n; i++) { const a = (IP[i] - mI[i] * mP[i]) / (II[i] - mI[i] * mI[i] + eps); II[i] = a; IP[i] = mP[i] - a * mI[i]; }
  const A = box(II, w, h, r), B = box(IP, w, h, r), out = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) out[i] = ((A[i] * I[i] + B[i]) - .25) / .5 * 255;
  return out;
}
function box(s, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let sum = 0, c = 0; const k = y * w;
    for (let x = 0; x < Math.min(r, w); x++) { sum += s[k + x]; c++; }
    for (let x = 0; x < w; x++) {
      if (x + r < w) { sum += s[k + x + r]; c++; }
      if (x - r - 1 >= 0) { sum -= s[k + x - r - 1]; c--; }
      t[k + x] = sum / c;
    }
  }
  const sum = new Float64Array(w); let c = 0;
  for (let y = 0; y < Math.min(r, h); y++) { for (let x = 0; x < w; x++) sum[x] += t[y * w + x]; c++; }
  for (let y = 0; y < h; y++) {
    if (y + r < h) { for (let x = 0; x < w; x++) sum[x] += t[(y + r) * w + x]; c++; }
    if (y - r - 1 >= 0) { for (let x = 0; x < w; x++) sum[x] -= t[(y - r - 1) * w + x]; c--; }
    for (let x = 0; x < w; x++) o[y * w + x] = sum[x] / c;
  }
  return o;
}
