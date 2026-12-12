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
const sportNames = {handboll:'handball',basket:'basketball',basketboll:'basketball',volleyboll:'volleyball',fotboll:'football',simning:'swimming'};
const sportKeyOf = sport => sportNames[normalizeName(sport)] || normalizeName(sport);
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

// Team Sheet calendar exports append timed programme rows after the free-form notes.
export function readFixtureProgramme(notes) {
  const lines = String(notes || '').split('\n');
  const games = [];
  let end = lines.length;
  while (end) {
    const fields = lines[end - 1].split(' · ');
    const pair = fields[1]?.split(' – ');
    if (fields.length > 3 || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(fields[0]) ||
        pair?.length !== 2 || !pair.every(n => n.trim() && n.length <= 180) ||
        (fields[2] || '').length > 180) break;
    games.push({time: fields[0], home: pair[0], away: pair[1], ...(fields[2] ? {place: fields[2]} : {})});
    end--;
  }
  if (games.length > 60) return { games: [], notes };
  return { games: games.reverse(), notes: lines.slice(0, end).join('\n') };
}

// Use both catalog names for an untyped calendar title. A dash also appears in school and work entries.
export function fixtureTeamNames(activity, knownTeam = () => false) {
  const teams = new Map();
  function add(name) {
    const text = String(name || '').split(',')[0].trim();
    const key = normalizeName(text);
    if (key && !teams.has(key)) teams.set(key, text);
  }
  for (const game of activity.games || []) {
    add(game.home);
    add(game.away);
  }
  if (teams.size) return [...teams.values()];
  if (activity.collection && activity.collection !== 'events') return [];
  const fixture = ['match', 'fan', 'tournament', 'cup'].includes(activity.kind);
  if (activity.kind && activity.kind !== 'other' && !fixture) return [];
  // An older import may have saved the entire exported programme as its description.
  for (const g of readFixtureProgramme(activity.notes).games) {
    if (knownTeam(g.home) && knownTeam(g.away)) {
      add(g.home);
      add(g.away);
    }
  }
  if (teams.size) return [...teams.values()];
  const title = String(activity.title || '').split(' · ')[0].trim();
  const single = /^(?:(?:match|game)\s+)?(?:vs\.?|mot)\s+(.+)$/i.exec(title);
  if (single) {
    const opponent = single[1].split(',')[0].trim();
    if (fixture || knownTeam(opponent)) add(opponent);
  } else {
    const sides = title.split(/\s+(?:–|—|-|vs\.?|mot)\s+/i).map(name => name.split(',')[0].trim());
    if (sides.length === 2) {
      // Older artifact calendars can prefix the title with the child's name.
      const bare = sides[0].split(': ').at(-1);
      if (bare !== sides[0] && knownTeam(bare)) sides[0] = bare;
      if (fixture || sides.every(name => name && knownTeam(name))) sides.forEach(add);
    } else if (sides.length === 1 && fixture && knownTeam(sides[0])) add(sides[0]);
  }
  return [...teams.values()];
}

export function symbolIndex(rows, {strict = false} = {}) {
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
    const sportKey = sportKeyOf(sport);
    const inSport = list => sportKey && list?.filter(r => sportKeyOf(r.sport) === sportKey);
    function lookup(label, requireUnique = false) {
      const words = normalizeName(label).split(' ');
      let candidates = exact.get(words.join(' '));
      while (!candidates?.length && words.length > 1 && tail.test(words.at(-1))) {
        words.pop();
        candidates = exact.get(words.join(' '));
      }
      const distinctive = cores.get(coreName(label));
      for (const list of (strict && sportKey ? [inSport(candidates), inSport(distinctive)] : [inSport(candidates), inSport(distinctive), candidates, distinctive])) {
        if (list?.length) return (!strict && !requireUnique) || list.length === 1 || (strict && list.every(r => r.image === list[0].image)) ? list[0] : undefined;
      }
    }
    const direct = lookup(name);
    if (direct) return direct;
    // Competition entries sometimes append an age group followed by a squad nickname or color.
    // Only a complete, unambiguous club alias or distinctive name can identify the parent club.
    const normalized = normalizeName(name);
    const base = normalized.split(/\s+(?:\d{1,2}\s+)?[puf]\d{1,2}(?=\s|$)/)[0];
    if (base !== normalized) return lookup(base, true);
    const country = String(name || '').match(/^(.+?)\s+\([A-Z]{2,3}\)$/);
    return country ? lookup(country[1], true) : undefined;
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
