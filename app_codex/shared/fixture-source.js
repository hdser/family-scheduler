import { instant, wallKey } from './schedule.js';
import { validDate } from './records.js';
import { isClubImage, normalizeName } from './club-symbols.js';
import { readCalendarSchedule } from './ical-import.js';

export const fixtureLimit = 1200;
const label = (v, max = 160) => typeof v === 'string' ? v.trim().slice(0, max) : '';

export function publicUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim().replace(/^webcal:/i, 'https:')); } catch { /* Invalid public link. */ }
  if (!u || u.protocol !== 'https:' || u.username || u.password || u.port || !u.hostname.includes('.') ||
    /(^[\d.]+$|:|\.(?:local|localhost|internal|test|invalid)$)/i.test(u.hostname)) throw Error('Enter a public HTTPS schedule link.');
  u.hash = '';
  return u;
}
function logoUrl(value) {
  try { return value && publicUrl(value).href || ''; } catch { return ''; }
}
function validWall(v) {
  return typeof v === 'string' && validDate(v.slice(0, 10)) && (v.length === 10 || /^.{10}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(v));
}
export function cleanFixtures(data) {
  if (!Array.isArray(data.fixtures) || data.fixtures.length > fixtureLimit) throw Error('Choose a smaller schedule with up to 1,200 fixtures.');
  const unique = new Map();
  for (const raw of data.fixtures) {
    if (!raw || typeof raw.key !== 'string' || !raw.key || raw.key.length > 2000 || !validWall(raw.start)) continue;
    const home = label(raw.home), away = label(raw.away), title = label(raw.title || [home, away].filter(Boolean).join(' – '));
    if (!title) continue;
    unique.set(raw.key, { key: raw.key, title, start: raw.start, home, away,
      end: validWall(raw.end) && raw.end >= raw.start ? raw.end : '', place: label(raw.place),
      homeClub: label(raw.homeClub), awayClub: label(raw.awayClub), homeLogo: logoUrl(raw.homeLogo), awayLogo: logoUrl(raw.awayLogo),
      homeImage: isClubImage(raw.homeImage) ? raw.homeImage : '', awayImage: isClubImage(raw.awayImage) ? raw.awayImage : '' });
  }
  if (!unique.size) throw Error('This source contains no dated fixtures to add. Try the team’s calendar (.ics) link or file.');
  return { sport: label(data.sport, 100), note: label(data.note, 500), fixtures: [...unique.values()].sort((a,b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title)) };
}
export function handballPage(url) {
  if (!['handbollplay.se', 'www.handbollplay.se', 'solidsport.com'].includes(url.hostname)) return null;
  const m = url.pathname.match(/^\/([a-z0-9_-]+)\/games\/event\/([a-z0-9_-]+)\/?$/i);
  return m ? { company: m[1], event: m[2] } : null;
}
export function gamesPage({ company, event }, page) {
  const u = new URL('https://solidsport.com/api/play_v1/events/event/' + encodeURIComponent(event) + '/games/upcoming');
  u.search = new URLSearchParams({ company, page, per_page: 100 });
  return u.href;
}
export function handballFixtures(rows, timezone) {
  if (!Array.isArray(rows) || rows.length > fixtureLimit) throw Error('This file does not contain a league fixture list.');
  const wall = seconds => Number.isSafeInteger(seconds) && seconds > 0 && seconds < 4102444800 ? wallKey(seconds * 1000, timezone).slice(0,16) : '';
  return rows.filter(r => r?.type === 'game' && typeof r.ident === 'string').map(r => ({
    key: 'solidsport:' + r.ident, title: r.title, start: wall(r.start_at), end: wall(r.end_at), place: r.location?.name,
    home: r.home_team?.name, homeClub: r.home_team?.club_name, homeLogo: r.home_team?.badge_image?.md,
    away: r.away_team?.name, awayClub: r.away_team?.club_name, awayLogo: r.away_team?.badge_image?.md,
  }));
}
export async function readFixtureFile(text, timezone) {
  const body = text.replace(/^\uFEFF/, '').trim();
  if (/^BEGIN:VCALENDAR\b/i.test(body)) {
    const {events,routine,importWarnings} = await readCalendarSchedule(body, {household:{timezone}});
    const fixtures = events.filter(e => e.status !== 'cancelled').map(e => {
      const teams = e.title.split(/\s+(?:–|—|-|vs\.?|mot)\s+/i);
      return { key: 'calendar:' + e.id, title: e.title, start:e.start, end:e.end, place:e.place,
        home:teams.length === 2 ? teams[0] : '', away:teams.length === 2 ? teams[1] : '' };
    });
    return cleanFixtures({ fixtures, note: routine.length || importWarnings.length ? 'Only individual fixtures are included. Recurring calendar entries were skipped.' : '' });
  }
  let data;
  try { data = JSON.parse(body); } catch { throw Error('Choose a fixture file (.ics or .json) or the public link to its calendar.'); }
  if (data?.format === 'kinday-fixtures' && data.version === 1) {
    const source = cleanFixtures(data);
    if (data.timezone && data.timezone !== timezone) {
      const shift = value => value?.length === 16 ? wallKey(instant(value,data.timezone),timezone).slice(0,16) : value;
      source.fixtures = source.fixtures.map(f => ({...f,start:shift(f.start),end:shift(f.end)}));
    }
    return source;
  }
  return cleanFixtures({ fixtures:handballFixtures(data, timezone), sport:'Handball' });
}
export function teamMatches(f, query) {
  const name = normalizeName(query);
  return !name || [f.home,f.away,f.homeClub,f.awayClub,f.title].some(t => normalizeName(t).includes(name));
}
export async function fixtureId(key) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return 'fixture-' + Array.from(new Uint8Array(hash), byte=>byte.toString(16).padStart(2,'0')).join('');
}
export function savedFixture(events, fixture, id) {
  return events.find(e => e.id === id || (fixture.home && fixture.away && e.start?.slice(0,10) === fixture.start.slice(0,10) &&
    e.games?.some(g => normalizeName(g.home) === normalizeName(fixture.home) && normalizeName(g.away) === normalizeName(fixture.away) &&
      (g.time === fixture.start.slice(11) || (!fixture.start.includes('T') && (!g.time || g.time === 'TBA'))))));
}
