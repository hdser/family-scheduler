import { dayKey, wallKey, addDays } from '../shared/schedule.js';

const club = 'https://www.lundsvk.se';
const api = club + '/wp-json/';
const fields = 'id,date_gmt,teams,venues';

function sourceText(value) {
  const named = { amp: '&', quot: '"', apos: "'", ndash: '–', aring: 'å', auml: 'ä', ouml: 'ö' };
  return String(value || '').replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, entity) => {
    if (!entity.startsWith('#')) return named[entity] || whole;
    const numeric = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return numeric > 0 && numeric <= 0x10ffff ? String.fromCodePoint(numeric) : '';
  }).trim();
}

// The club publishes both team schedules and individual fixtures through SportsPress.
export async function readVolleyballSource(url, { timezone, readText, now = Date.now() }) {
  if (!['www.lundsvk.se', 'lundsvk.se'].includes(url.hostname) || url.port) return null;
  const path = url.pathname.replace(/\/$/, '');
  const teamPage = /^\/team\/([a-z0-9-]+)$/i.exec(path);
  const eventPage = /^\/sport-event\/([a-z\d-]+)$/i.exec(path);
  const linkedId = url.searchParams.get('post_type') === 'sp_event' && url.searchParams.get('p');
  if (path && !teamPage && !eventPage) return null;
  const event = eventPage?.[1] || (/^\d+$/.test(linkedId || '') ? linkedId : '');
  async function get(collection, options) {
    const query = new URLSearchParams(options);
    return JSON.parse(await readText(api + collection + '?' + query.toString(), 750_000));
  }
  async function lookup(collection, ids, columns) {
    const unique = [...new Set(ids.filter(id => Number.isSafeInteger(id) && id > 0))];
    const result = new Map();
    for (let i = 0; i < unique.length; i += 75) {
      const rows = await get(collection, { include: unique.slice(i, i + 75).join(','), per_page:75, _fields:columns });
      for (const row of rows) result.set(row.id, row);
    }
    return result;
  }
  const today = dayKey(now, 'Europe/Stockholm');
  let teamId;
  if (teamPage) {
    const teams = await get('sportspress/v2/teams', { slug:teamPage[1], _fields:'id' });
    if (!teams.length) throw Error('This club page has no published team schedule. Try an individual match link or a calendar file.');
    teamId = teams[0].id;
  }
  const query = event ? (/^\d+$/.test(event) ? { include:event } : { slug:event }) :
    { after:today + 'T00:00:00', before:addDays(today, 366) + 'T00:00:00' };
  const events = [];
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const data = await get('sportspress/v2/events', { ...query, page, order:'asc', per_page:100, _fields:fields, _envelope:1 });
    if (data.status !== 200 || !Array.isArray(data.body)) throw Error('The club’s fixture list is temporarily unavailable.');
    pages = Math.min(Number(data.headers?.['X-WP-TotalPages']) || 1, 5);
    events.push(...data.body.filter(row => Array.isArray(row.teams) && row.teams.length === 2 &&
      (!teamId || row.teams.includes(teamId)) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(row.date_gmt)));
  }
  const [teams, venues] = await Promise.all([
    lookup('sportspress/v2/teams', events.flatMap(row => row.teams), 'id,title,featured_media'),
    lookup('sportspress/v2/venues', events.flatMap(row => row.venues || []), 'id,name'),
  ]);
  let media = new Map();
  try { media = await lookup('wp/v2/media', [...teams.values()].map(row => row.featured_media), 'id,source_url'); }
  catch { /* A missing public image does not prevent importing its fixture. */ }
  function logo(team) {
    const url = media.get(team?.featured_media)?.source_url;
    return typeof url === 'string' && url.startsWith(club + '/wp-content/uploads/') ? url : '';
  }
  const fixtures = [];
  for (const row of events) {
    const [first, second] = row.teams.map(id => teams.get(id));
    const home = sourceText(first?.title?.rendered), away = sourceText(second?.title?.rendered);
    const at = Date.parse(row.date_gmt + 'Z');
    if (!home || !away || !Number.isFinite(at)) continue;
    fixtures.push({ key:'lundsvk:match:' + row.id, home, away, title:home + ' – ' + away,
      start:wallKey(at, timezone).slice(0,16), place:sourceText(venues.get(row.venues?.[0])?.name),
      homeLogo:logo(first), awayLogo:logo(second) });
  }
  if (!fixtures.length) throw Error('This team has no published fixtures for this page in the search period. Use the organiser’s match list or a calendar file.');
  return { sport:'Volleyball', fixtures, note: event ? 'Published club match.' :
    'Published club fixtures for the coming year. Select the team you follow.' };
}
