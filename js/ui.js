export const $ = id => document.getElementById(id);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b);
    else if (k.includes('-') || k === 'for') e.setAttribute(k, v);
    else e[k] = v;
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
export function show(id) { for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== id; }
let tt;
export function toast(msg, ms = 2600) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms);
}
export const fail = e => { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'iPhoneの空き容量が足りず、保存できなかった' : (e?.message || 'うまくいかなかった'), 5000); };

// 下から出る小さな画面。ボタンは close(値) で閉じる。外側を押すか Esc で閉じると undefined。
export function sheet(title, build) {
  const d = $('sheet');
  if (d.open) d.close();
  return new Promise(ok => {
    let val;
    const close = v => { val = v; d.close(); };
    d.replaceChildren(h('h3', {}, title), h('div', { className: 'stack' }, build(close)));
    d.onclick = e => { if (e.target === d && e.offsetY < 0) close(); };
    d.addEventListener('close', () => ok(val), { once: true });
    d.showModal();
  });
}
export const confirmSheet = (title, text, yes) => sheet(title, close => [
  h('p', {}, text), h('button', { className: 'danger', onclick: () => close(true) }, yes), h('button', { onclick: () => close(false) }, 'やめる')]);
