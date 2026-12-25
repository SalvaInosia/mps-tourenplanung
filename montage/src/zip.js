// Kleines ZIP ohne Kompression (JPEGs sind schon komprimiert)
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function zip(dateien, jetzt = new Date()) {
  const teile = [], verz = []; let ort = 0;
  const zeit = jetzt.getHours() << 11 | jetzt.getMinutes() << 5 | jetzt.getSeconds() >> 1, tag = (jetzt.getFullYear() - 1980) << 9 | (jetzt.getMonth() + 1) << 5 | jetzt.getDate();
  for (const { name, daten } of dateien) {
    const n = new TextEncoder().encode(name), k = new DataView(new ArrayBuffer(30)), c = crc(daten);
    const felder = (d, o) => { d.setUint16(o, 20, true); d.setUint16(o + 2, 0x800, true); d.setUint16(o + 6, zeit, true); d.setUint16(o + 8, tag, true); d.setUint32(o + 10, c, true); d.setUint32(o + 14, daten.length, true); d.setUint32(o + 18, daten.length, true); d.setUint16(o + 22, n.length, true); };
    k.setUint32(0, 0x04034b50, true); felder(k, 4);
    const z = new DataView(new ArrayBuffer(46)); z.setUint32(0, 0x02014b50, true); z.setUint16(4, 20, true); felder(z, 6); z.setUint32(42, ort, true);
    teile.push(new Uint8Array(k.buffer), n, daten); verz.push(new Uint8Array(z.buffer), n); ort += 30 + n.length + daten.length;
  }
  const gr = verz.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, dateien.length, true); e.setUint16(10, dateien.length, true); e.setUint32(12, gr, true); e.setUint32(16, ort, true);
  return new Blob([...teile, ...verz, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
