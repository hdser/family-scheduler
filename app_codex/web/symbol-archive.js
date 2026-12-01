import { logoPack, normalizeName } from '../shared/club-symbols.js';

// Raster images are already compressed. A stored ZIP keeps the original bytes and has no compression dependency.
const utf8 = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function checksum(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function rasterFile(row) {
  const [header, data] = row.image.split(',');
  const type = header.slice(5, -7);
  const stem = normalizeName(row.names[0]).replaceAll(' ', '-').slice(0, 90) || 'club';
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return { name: stem + '.' + (type === 'image/jpeg' ? 'jpg' : type.slice(6)), bytes, type };
}
export function symbolArchive(rows) {
  const files = [{ name: 'logos.json', bytes: utf8.encode(JSON.stringify(logoPack(rows))) }];
  for (const [i, row] of rows.entries()) {
    const image = rasterFile(row);
    files.push({ name: 'icons/' + String(i + 1).padStart(3, '0') + '-' + image.name, bytes: image.bytes });
  }
  const content = [],
    directory = [];
  let offset = 0,
    directorySize = 0;
  for (const file of files) {
    const name = utf8.encode(file.name),
      length = file.bytes.length,
      crc = checksum(file.bytes);
    const header = new Uint8Array(30),
      central = new Uint8Array(46);
    const h = new DataView(header.buffer),
      c = new DataView(central.buffer);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x800, true);
    h.setUint16(12, 33, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, length, true);
    h.setUint32(22, length, true);
    h.setUint16(26, name.length, true);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    central.set(header.slice(4, 28), 6);
    c.setUint32(42, offset, true);
    content.push(header, name, file.bytes);
    directory.push(central, name);
    offset += header.length + name.length + length;
    directorySize += central.length + name.length;
  }
  const end = new Uint8Array(22),
    v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, files.length, true);
  v.setUint16(10, files.length, true);
  v.setUint32(12, directorySize, true);
  v.setUint32(16, offset, true);
  return new Blob([...content, ...directory, end], { type: 'application/zip' });
}
