// 無圧縮ZIPの読み書き。控えのファイルをPCでも普通に開けるようにするため、ZIP形式にしている。
const TABLE = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export class ZipWriter {
  parts = []; dir = []; offset = 0;
  add(name, data) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
    const nm = new TextEncoder().encode(name), crc = crc32(u8);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x800, true);
    head.setUint16(12, 0x21, true);
    head.setUint32(14, crc, true); head.setUint32(18, u8.length, true); head.setUint32(22, u8.length, true);
    head.setUint16(26, nm.length, true);
    this.parts.push(new Blob([head.buffer, nm, u8]));
    this.dir.push({ nm, crc, size: u8.length, offset: this.offset });
    this.offset += 30 + nm.length + u8.length;
    if (this.offset > 0xf0000000) throw new Error('控えが大きすぎる');
  }
  finish() {
    let size = 0; const cd = [];
    for (const e of this.dir) {
      const d = new DataView(new ArrayBuffer(46));
      d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true);
      d.setUint16(14, 0x21, true);
      d.setUint32(16, e.crc, true); d.setUint32(20, e.size, true); d.setUint32(24, e.size, true);
      d.setUint16(28, e.nm.length, true); d.setUint32(42, e.offset, true);
      cd.push(d.buffer, e.nm); size += 46 + e.nm.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, this.dir.length, true); end.setUint16(10, this.dir.length, true);
    end.setUint32(12, size, true); end.setUint32(16, this.offset, true);
    return new Blob([...this.parts, ...cd, end.buffer], { type: 'application/zip' });
  }
}

export class ZipReader {
  static async open(blob) {
    const bad = () => new Error('控えのファイルとして読めなかった');
    const tailStart = Math.max(0, blob.size - 65558);
    const tail = new DataView(await blob.slice(tailStart).arrayBuffer());
    let p = tail.byteLength - 22;
    while (p >= 0 && tail.getUint32(p, true) !== 0x06054b50) p--;
    if (p < 0) throw bad();
    const n = tail.getUint16(p + 10, true), size = tail.getUint32(p + 12, true), off = tail.getUint32(p + 16, true);
    if (off + size > blob.size) throw bad();
    const cd = new DataView(await blob.slice(off, off + size).arrayBuffer());
    const z = new ZipReader(); z.blob = blob; z.files = new Map();
    for (let i = 0, q = 0; i < n; i++) {
      if (q + 46 > size || cd.getUint32(q, true) !== 0x02014b50) throw bad();
      const nl = cd.getUint16(q + 28, true);
      const name = new TextDecoder().decode(new Uint8Array(cd.buffer, q + 46, nl));
      z.files.set(name, { method: cd.getUint16(q + 10, true), crc: cd.getUint32(q + 16, true), size: cd.getUint32(q + 20, true), offset: cd.getUint32(q + 42, true) });
      q += 46 + nl + cd.getUint16(q + 30, true) + cd.getUint16(q + 32, true);
    }
    return z;
  }
  has(name) { return this.files.has(name); }
  async read(name) {
    const f = this.files.get(name);
    if (!f) throw new Error('控えの中身が足りない');
    if (f.method !== 0) throw new Error('作り直されたZIPは読めない。書き出したままのファイルを選んでほしい');
    const h = new DataView(await this.blob.slice(f.offset, f.offset + 30).arrayBuffer());
    const start = f.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    const buf = await this.blob.slice(start, start + f.size).arrayBuffer();
    if (buf.byteLength !== f.size || crc32(new Uint8Array(buf)) !== f.crc) throw new Error('控えのファイルが壊れている');
    return buf;
  }
}
