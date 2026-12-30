// Small ZIP writer. Files are stored without compression: images and fonts are compressed already.
const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [], d = new Date();
  const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
  const date = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
  let offset = 0, count = 0;
  for (const [path, data] of files) {
    const body = typeof data === 'string' ? enc.encode(data) : data, name = enc.encode(path), crc = crc32(body);
    const common = v => { v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint16(6, time, true); v.setUint16(8, date, true);
      v.setUint32(10, crc, true); v.setUint32(14, body.length, true); v.setUint32(18, body.length, true); v.setUint16(22, name.length, true); };
    const local = new Uint8Array(30), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); common(new DataView(local.buffer, 4));
    const cen = new Uint8Array(46), cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(new DataView(cen.buffer, 6)); cv.setUint32(42, offset, true);
    parts.push(local, name, body); central.push(cen, name);
    offset += 30 + name.length + body.length; count++;
  }
  const size = central.reduce((n, x) => n + x.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, count, true); ev.setUint16(10, count, true); ev.setUint32(12, size, true); ev.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
