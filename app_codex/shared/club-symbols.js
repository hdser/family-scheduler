// The v2 logo pack is also read by the original family board. Keep sport, aliases and raster bytes intact.
const maxImageLength = 180000;
export const packByteLimit = 16 * 1024 * 1024;
export const symbolLimit = 1800;
const tail =
  /^(?:\d+|[upfabc]|p\d+|f\d+|u\d+|rod|bla|gul|vit|svart|gron|orange|ljusbla|morkbla|rosa|lila|gra|turkos|dam|herr|damer|herrar)$/;
const generic = new Set(
  'hk hf if ik ifk bk bbk hbk hb vk vbk sk fk gif aif ia idrottsforening idrottsforeningen idrottsklubb idrottsklubben handboll handbollsklubb handbollsklubben handbollklubb handbollklubben handbollsforening handbollforening basket basketboll basketklubb basketklubben basketbollklubb volleyboll volleybollklubb volleybollsklubb simklubb simklubben klubb klubben forening foreningen ungdom club'.split(
    ' ',
  ),
);
export const normalizeName = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const coreName = (s) =>
  normalizeName(s)
    .split(' ')
    .filter((w) => w && !generic.has(w) && !tail.test(w))
    .join(' ');
export function isClubImage(src) {
  if (typeof src !== 'string' || src.length > maxImageLength) return false;
  const match = /^data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!match || match[2].length % 4) return false;
  const start = atob(match[2].slice(0, 20));
  if (match[1] === 'webp') return start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP';
  return match[1] === 'png' ? start.startsWith('\x89PNG\r\n\x1a\n') : start.startsWith('\xff\xd8\xff');
}
export function parseLogoPack(doc) {
  if (doc?.v !== 2 || !Array.isArray(doc.l) || !doc.l.length || doc.l.length > symbolLimit)
    throw Error('Choose a v2 logos.json file with 1–1,800 symbols.');
  let length = 0;
  return doc.l.map((row, i) => {
    if (!Array.isArray(row) || ![3, 4].includes(row.length))
      throw Error('Invalid symbol at row ' + (i + 1) + '.');
    const [sport, names, data, bytes] = row;
    const image = bytes === undefined ? data : 'data:' + data + ';base64,' + bytes;
    if (
      typeof sport !== 'string' ||
      sport.length > 100 ||
      !Array.isArray(names) ||
      !names.length ||
      names.length > 160 ||
      !names.every((n) => typeof n === 'string' && n.trim() && n.length <= 280) ||
      !isClubImage(image)
    )
      throw Error('Symbol ' + (i + 1) + ' needs a name and a valid PNG, JPEG or WebP crest.');
    length += image.length;
    if (length > packByteLimit) throw Error('A symbol library can contain up to 16 MB.');
    return { sport, names, image };
  });
}
export const logoPack = (rows) => ({ v: 2, l: rows.map((r) => [r.sport, r.names, r.image]) });
export function symbolIndex(rows) {
  const exact = new Map(),
    cores = new Map();
  function add(map, key, row) {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    if (!map.get(key).includes(row)) map.get(key).push(row);
  }
  for (const row of rows)
    for (const name of row.names) {
      add(exact, normalizeName(name), row);
      add(cores, coreName(name), row);
    }
  return (name, sport) => {
    const words = normalizeName(name).split(' ');
    let candidates = exact.get(words.join(' '));
    while (!candidates?.length && words.length > 1 && tail.test(words.at(-1))) {
      words.pop();
      candidates = exact.get(words.join(' '));
    }
    const distinctive = cores.get(coreName(name));
    const preferred = (list) => sport && list?.find((r) => normalizeName(r.sport) === normalizeName(sport));
    return preferred(candidates) || preferred(distinctive) || candidates?.[0] || distinctive?.[0];
  };
}
export function withAssignedSymbols(rows, clubs) {
  const all = rows.map((r) => ({ ...r, names: [...r.names] }));
  // Clubs may deliberately share artwork. Keep their names and aliases attached to distinct catalog entries.
  for (const club of clubs || []) {
    if (!isClubImage(club.symbol)) continue;
    const aliases = [...new Set([club.logoName, club.logo_name, club.name, club.short].filter(Boolean))];
    if (!aliases.length) continue;
    const names = new Set(aliases.map(normalizeName));
    const found = all.find(
      (row) =>
        row.image === club.symbol &&
        (!row.sport || !club.sport || normalizeName(row.sport) === normalizeName(club.sport)) &&
        row.names.some((name) => names.has(normalizeName(name))),
    );
    if (found) {
      for (const name of aliases) if (!found.names.includes(name)) found.names.push(name);
    } else all.push({ sport: club.sport || '', names: aliases, image: club.symbol });
  }
  return all;
}
