// 极简 ZIP：打包（只存储，不压缩）给导出稿件、pptx 和备份用；读取给 Word 和恢复备份用
// Minimal ZIP: a writer (stored entries) for manuscripts, .pptx and backups; a reader for .docx and restoring

const TABLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** 一个一个往里加，不用把所有内容同时放在内存里 */
export function zipWriter() {
  const enc = new TextEncoder(); const parts = []; const dir = []; let at = 0; let count = 0; const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1); const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  return {
    /** data: Uint8Array | string */
    add(fileName, input) {
      const name = enc.encode(fileName); const data = typeof input === 'string' ? enc.encode(input) : input; const crc = crc32(data);
      const head = (sig, extra) => { const v = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0; const w16 = (x) => { v.setUint16(o, x, true); o += 2; }; const w32 = (x) => { v.setUint32(o, x, true); o += 4; };
        w32(sig); if (extra) w16(20); w16(20); w16(0x0800); w16(0); w16(time); w16(date); w32(crc); w32(data.length); w32(data.length); w16(name.length); w16(0);
        if (extra) { w16(0); w16(0); w16(0); w32(0); w32(at); } return new Uint8Array(v.buffer); };
      dir.push(head(0x02014b50, true), name);
      parts.push(head(0x04034b50, false), name, data.length > 65536 ? new Blob([data]) : data); at += 30 + name.length + data.length; count++; // 大的交给浏览器保管，它可以放到磁盘上
      if (at > 0xffffffff || count > 0xffff) throw new Error('ZIP: over 4 GB or 65535 files');
    },
    finish(type = 'application/zip') {
      const size = dir.reduce((a, x) => a + x.length, 0); const e = new DataView(new ArrayBuffer(22)); if (at + size > 0xffffffff) throw new Error('ZIP: over 4 GB or 65535 files');
      e.setUint32(0, 0x06054b50, true); e.setUint16(8, count, true); e.setUint16(10, count, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
      return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type });
    },
  };
}
/** files: [{name, data: Uint8Array|string}] */
export function makeZip(files, type) { const z = zipWriter(); for (const f of files) z.add(f.name, f.data); return z.finish(type); }

/** 只读目录，内容用到时再读。返回 Map(文件名 -> {crc, method, read()}) */
export async function openZip(blob) {
  const bytes = async (a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
  const base = Math.max(0, blob.size - 22 - 0xffff); const tail = new DataView((await bytes(base, blob.size)).buffer);
  let e = tail.byteLength - 22; while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('not a zip');
  const n = tail.getUint16(e + 10, true); const from = tail.getUint32(e + 16, true); const buf = await bytes(from, from + tail.getUint32(e + 12, true)); const v = new DataView(buf.buffer); const dec = new TextDecoder(); const out = new Map();
  for (let k = 0, p = 0; k < n; k++) {
    if (p + 46 > buf.length || v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true); const crc = v.getUint32(p + 16, true); const size = v.getUint32(p + 20, true); const nl = v.getUint16(p + 28, true); const off = v.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nl)); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    out.set(name, { crc, method, async read() {
      const h = new DataView((await bytes(off, off + 30)).buffer); const at = off + 30 + h.getUint16(26, true) + h.getUint16(28, true); const raw = blob.slice(at, at + size);
      return new Uint8Array(await (method === 8 ? new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))) : raw).arrayBuffer());
    } });
  }
  return out;
}
