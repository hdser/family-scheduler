import { cleanFixtures, fixtureLimit, gamesPage, handballFixtures, handballPage, publicUrl, readFixtureFile } from '../shared/fixture-source.js';
import { wallKey } from '../shared/schedule.js';
import { readVolleyballSource } from './volleyball-source.js';

// Read public data with no ambient account or household identifiers. Count the bytes as they arrive.
export async function readPublicFile(url, limit = 3_000_000, timeout = 14_000) {
  const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(timeout) });
  if (!response.ok) {
    if (localFixturePreview() && typeof url === 'string' && url.startsWith('/local-fixtures/handbollplay/')) {
      if (response.status === 429) throw Error('Another competition is already loading on this Mac.');
      const problem = await boundedBlob(response, 4_000).then(blob=>blob.text()).then(JSON.parse).catch(()=>null);
      if (/too large|too slow|exceed 16 MB/i.test(problem?.error || '')) throw Error('This competition is too large or slow to load in one request.');
      throw Error('The Mac preview could not retrieve the competition from Handboll Play.');
    }
    throw Error('The schedule provider did not return a file.');
  }
  return boundedBlob(response,limit);
}
export function localFixturePreview() {
  return globalThis.location?.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(location.hostname);
}
async function boundedBlob(response,limit) {
  if (!response.body) throw Error('The schedule provider returned an empty file.');
  const reader = response.body.getReader(), chunks = [];
  let length = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) { await reader.cancel(); throw Error('The source file is too large to import.'); }
    chunks.push(value);
  }
  return new Blob(chunks, { type: (response.headers.get('content-type') || '').split(';')[0] });
}
const readText = async (url, maxBytes, timeout) => (await readPublicFile(url, maxBytes, timeout)).text();

function sportsPage(text, url, timezone) {
  // Template contents remain inert, including images and frames from the provider's page.
  const template = document.createElement('template');
  template.innerHTML = text;
  const events = [];
  const walk = row => {
    if (Array.isArray(row)) { row.forEach(walk); return; }
    if (!row || typeof row !== 'object') return;
    if (row['@graph']) walk(row['@graph']);
    if (row.subEvent) walk(row.subEvent);
    if (![row['@type']].flat().some(t => typeof t === 'string' && /(?:^|\/)SportsEvent$/.test(t)) || String(row.eventStatus).includes('EventCancelled')) return;
    const wall = value => {
      if (typeof value !== 'string') return '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(value) || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return value.slice(0,16);
      if (!/(Z|[+-]\d\d:\d\d)$/i.test(value) || !Number.isFinite(Date.parse(value))) return '';
      return wallKey(Date.parse(value),timezone).slice(0,16);
    };
    const team = source => typeof source === 'string' ? source : source?.name;
    const logo = source => {
      const image = typeof source?.logo === 'object' ? source.logo.contentUrl || source.logo.url : source?.logo;
      try { return image ? publicUrl(new URL(image, url)).href : ''; } catch { return ''; }
    };
    const title = row.name, home = team(row.homeTeam), away = team(row.awayTeam), start = wall(row.startDate);
    const ident = row['@id'] || row.url || [start,home,away,title].join('|');
    events.push({ key:url.origin + ':' + ident, title, home, away, homeLogo:logo(row.homeTeam), awayLogo:logo(row.awayTeam), start,
      end:wall(row.endDate), place:typeof row.location === 'string' ? row.location : row.location?.name });
  };
  for (const script of template.content.querySelectorAll('script[type="application/ld+json"]')) {
    try { walk(JSON.parse(script.textContent)); } catch { /* An unrelated JSON-LD script can be malformed. */ }
  }
  return cleanFixtures({ fixtures:events });
}
export async function loadFixtureLink(url, timezone) {
  const league = handballPage(url);
  if (league) {
    try {
      const games = [];
      for (let page = 1; page <= fixtureLimit / 100; page++) {
        const rows = JSON.parse(await readText(gamesPage(league,page)));
        if (!Array.isArray(rows) || rows.length > 100) throw Error('Unrecognized league response.');
        games.push(...rows);
        if (rows.length < 100) break;
      }
      return cleanFixtures({ fixtures:handballFixtures(games,timezone), sport:'Handball',
        note: games.length === fixtureLimit ? 'Showing the first 1,200 fixtures.' : '' });
    } catch (error) {
      if (!localFixturePreview()) throw error;
      const pack = await readText('/local-fixtures/handbollplay/' + encodeURIComponent(league.company) + '/' + encodeURIComponent(league.event),16_000_000,75_000);
      return readFixtureFile(pack,timezone);
    }
  }
  const volley = await readVolleyballSource(url,{ timezone, readText });
  if (volley) return cleanFixtures(volley);
  const text = await readText(url.href);
  if (/^\s*</.test(text)) return sportsPage(text,url,timezone);
  return readFixtureFile(text,timezone);
}
