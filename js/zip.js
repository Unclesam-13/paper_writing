// 极简 ZIP 打包（只存储，不压缩），导出稿件和 pptx 都用它
// Minimal ZIP writer (stored entries), used for manuscripts and .pptx

const TABLE = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** files: [{name, data: Uint8Array|string}] */
export function makeZip(files, type = 'application/zip') {
  const enc = new TextEncoder(); const parts = []; const dir = []; let at = 0; const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1); const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = enc.encode(f.name); const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data; const crc = crc32(data);
    const head = (sig, extra) => { const v = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0; const w16 = (x) => { v.setUint16(o, x, true); o += 2; }; const w32 = (x) => { v.setUint32(o, x, true); o += 4; };
      w32(sig); if (extra) w16(20); w16(20); w16(0x0800); w16(0); w16(time); w16(date); w32(crc); w32(data.length); w32(data.length); w16(name.length); w16(0);
      if (extra) { w16(0); w16(0); w16(0); w32(0); w32(at); } return new Uint8Array(v.buffer); };
    dir.push(head(0x02014b50, true), name);
    parts.push(head(0x04034b50, false), name, data); at += 30 + name.length + data.length;
  }
  const size = dir.reduce((a, x) => a + x.length, 0); const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type });
}
