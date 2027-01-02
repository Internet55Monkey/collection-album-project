// 写真の加工を画面とは別の場所で計算する(計算中も画面が固まらないように)
import { applyEffect } from './effects.js';
onmessage = ({ data: { name, rgba, w, h, alpha } }) => {
  try { const out = applyEffect(name, rgba, w, h, alpha); postMessage({ out }, [out.buffer]); }
  catch (e) { postMessage({ error: String(e?.message || e) }); }
};
