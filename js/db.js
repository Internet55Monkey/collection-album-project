// iPhoneの中(IndexedDB)への保存。items=名前や小さい画像、images=本体の画像、kv=アルバムの並びなど。
let dbp;
const open = () => dbp ||= new Promise((ok, ng) => {
  const r = indexedDB.open('collection-album', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('items', { keyPath: 'id' });
    r.result.createObjectStore('images', { keyPath: 'id' });
    r.result.createObjectStore('kv');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { dbp = null; ng(r.error); };
});

// fn の中の書き込みは「全部成功」か「全部なかったこと」のどちらかになる。
export async function write(fn) {
  const db = await open();
  return new Promise((ok, ng) => {
    const t = db.transaction(['items', 'images', 'kv'], 'readwrite');
    t.oncomplete = () => ok();
    t.onabort = t.onerror = () => ng(t.error || new Error('保存できなかった'));
    try { fn({ items: t.objectStore('items'), images: t.objectStore('images'), kv: t.objectStore('kv') }); }
    catch (e) { t.abort(); ng(e); }
  });
}
async function read(store, fn) {
  const db = await open();
  return new Promise((ok, ng) => {
    const r = fn(db.transaction(store).objectStore(store));
    r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
  });
}
export const allItems = () => read('items', s => s.getAll());
export const imageKeys = () => read('images', s => s.getAllKeys());
export const getImage = id => read('images', s => s.get(id));
export const getKV = k => read('kv', s => s.get(k));
