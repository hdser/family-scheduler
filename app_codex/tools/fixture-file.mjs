import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { cleanFixtures, fixtureLimit, gamesPage, handballFixtures, handballPage, publicUrl, teamMatches } from '../shared/fixture-source.js';
import { isClubImage, logoPack } from '../shared/club-symbols.js';
import { readPublicFile } from '../web/fixture-links.js';
import { readVolleyballSource } from '../web/volleyball-source.js';

const volleyballOrigin = 'https://www.lundsvk.se';
const fileLimit = 16_000_000;

function boundedReader(readFile) {
  const stop = Date.now() + 60_000;
  let requests = 0, bytes = 0;
  return async (url, limit) => {
    if (++requests > 110 || Date.now() >= stop || bytes >= 40_000_000)
      throw Error('This public schedule is too large or slow to read. Try a team page or a smaller fixture file.');
    const blob = await readFile(url, Math.min(limit, 40_000_000 - bytes));
    if (blob.size > limit) throw Error('The public file was too large.');
    bytes += blob.size;
    return blob;
  };
}

function crestMime(raw, handball) {
  if (!raw || raw.length > 2000 || !URL.canParse(raw)) return '';
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return '';
  if (handball) {
    if (!/^[a-z0-9-]+\.solidtango\.com$/i.test(url.hostname) ||
      !/^\/cache\/media_file\/resize64x64\/[a-f0-9-]+\.(?:png|jpe?g)$/i.test(url.pathname) ||
      ![...url.searchParams].every(([k, v]) => k === 'cb' && /^[a-f0-9]+$/i.test(v))) return '';
  } else if (url.origin !== volleyballOrigin || url.search ||
      !/^\/wp-content\/uploads\/[\w./%-]+\.(?:png|jpe?g)$/i.test(url.pathname) ||
      /%(?:2f|5c|2e)/i.test(url.pathname)) return '';
  return /\.png$/i.test(url.pathname) ? 'image/png' : 'image/jpeg';
}

async function crestData(raw, mime, read) {
  const blob = await read(raw, 130_000);
  if (blob.type !== mime) return '';
  const bytes = Buffer.from(await blob.arrayBuffer());
  const image = 'data:' + mime + ';base64,' + bytes.toString('base64');
  return isClubImage(image) ? image : '';
}

async function handballSource(league, read, timezone) {
  const rows = [];
  for (let page = 1; page <= fixtureLimit / 100; page++) {
    const response = await read(gamesPage(league, page), 3_000_000);
    if (response.type !== 'application/json') throw Error('Expected the league’s public fixture list.');
    const list = JSON.parse(await response.text());
    if (!Array.isArray(list) || list.length > 100) throw Error('Unexpected public fixture page.');
    const games = list.filter(row => typeof row?.ident === 'string' && /^[a-z\d_-]{1,120}$/i.test(row.ident));
    rows.push(...handballFixtures(games, timezone));
    if (list.length < 100) break;
  }
  return { sport: 'Handball', fixtures: rows };
}

async function fixturesWithCrests(rawUrl, { team = '', timezone = 'Europe/Stockholm',
  now = Date.now(), readFile = readPublicFile } = {}) {
  const url = publicUrl(rawUrl);
  if (url.href.length > 2000 || typeof team !== 'string' || team.length > 160) throw Error('Choose a shorter league link or team name.');
  new Intl.DateTimeFormat('en', { timeZone: timezone }); // Validate before reading the provider.
  const read = boundedReader(readFile), league = handballPage(url);
  let source;
  if (league) source = await handballSource(league, read, timezone);
  else {
    source = await readVolleyballSource(url, { timezone, now, readText: async (raw, maxBytes) => {
      const api = new URL(raw);
      if (api.origin !== volleyballOrigin || api.username || api.password || !api.pathname.startsWith('/wp-json/'))
        throw Error('Unexpected volleyball API URL.');
      return (await read(raw, maxBytes)).text();
    } });
  }
  if (!source) throw Error('Choose a Handboll Play competition link or a supported volleyball team, match or club page.');
  const listed = cleanFixtures(source);
  const fixtures = listed.fixtures.filter(row => teamMatches(row, team));
  if (!fixtures.length) throw Error('No fixtures match that team. Check the club name on the public schedule.');
  const urls = new Set(fixtures.flatMap(row => [row.homeLogo, row.awayLogo]).filter(Boolean));
  const images = new Map(), assets = new Map();
  let limited = false;
  for (const raw of urls) {
    const mime = crestMime(raw, Boolean(league));
    if (!mime) continue;
    // Solidtango serves the same UUID and version on several numbered edge hosts.
    const url = new URL(raw);
    const key = league ? url.pathname + '?' + (url.searchParams.get('cb') || '') : raw;
    if (!assets.has(key)) {
      if (assets.size === 64) { limited = true; continue; }
      // The club's WordPress site limits consecutive public image reads.
      if (!league && readFile === readPublicFile) await delay(800);
      let image = '';
      try { image = await crestData(raw, mime, read); }
      catch { /* A missing crest does not hide the team's matches. */ }
      assets.set(key, image);
    }
    images.set(raw, assets.get(key));
  }
  return { fixtures, images, timezone, sport:listed.sport, limited, missing:[...urls].some(raw => !images.get(raw)) };
}

/** Make an in-memory, self-contained file from a supported public provider. */
export async function createFixturePacket(rawUrl, options = {}) {
  const { fixtures, images, timezone, sport, missing, limited } = await fixturesWithCrests(rawUrl, options);
  let bytes = 0;
  const packet = { format: 'kinday-fixtures', version: 1, timezone, sport, fixtures: [] };
  for (const { homeLogo, awayLogo, ...row } of fixtures) {
    row.homeImage = images.get(homeLogo) || '';
    row.awayImage = images.get(awayLogo) || '';
    bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
    if (bytes > fileLimit - 1000) throw Error('The fixture file would exceed 16 MB. Filter by team to make a smaller file.');
    packet.fixtures.push(row);
  }
  if (limited) packet.note = 'The schedule includes the first 64 available crest assets. To include a particular team’s crests, create a file with the team filter.';
  else if (missing) packet.note = 'Some teams have no available crest image in this file.';
  return packet;
}

export async function createVolleyballLogoPack(options = {}) {
  const { fixtures, images } = await fixturesWithCrests(volleyballOrigin, options);
  const aliases = new Map();
  for (const row of fixtures) {
    for (const [image, name] of [[images.get(row.homeLogo), row.home], [images.get(row.awayLogo), row.away]]) {
      if (!name || !image) continue;
      if (!aliases.has(image)) aliases.set(image, new Set());
      aliases.get(image).add(name);
    }
  }
  if (!aliases.size) throw Error('No public volleyball crests are available. No file was written.');
  return logoPack([...aliases].map(([image, names]) => ({sport:'Volleyball', names:[...names], image})));
}

async function saveJson(file, data) {
  const path = resolve(file), temp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    await rename(temp, path);
  } finally { await rm(temp, { force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: {
    url:{type:'string'}, out:{type:'string'}, team:{type:'string'},
    timezone:{type:'string'}, 'volleyball-logos':{type:'string'},
  } });
  const { url, out, team, timezone, 'volleyball-logos': logos } = values;
  if (Boolean(url) !== Boolean(out) || (!out && !logos))
    throw Error('Choose --url <public league link> --out <file.json> or --volleyball-logos <file.json>.');
  if (out && logos && resolve(out) === resolve(logos)) throw Error('Choose different destinations for fixtures and logos.');
  if (out) {
    const packet = await createFixturePacket(url, { team, timezone });
    await saveJson(out, packet);
    console.log('Saved', packet.fixtures.length, 'fixtures to', resolve(out));
  }
  if (logos) {
    const pack = await createVolleyballLogoPack({ timezone });
    await saveJson(logos, pack);
    console.log('Saved', pack.l.length, 'volleyball crests to', resolve(logos));
  }
}
