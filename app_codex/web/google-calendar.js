import { addDays, agenda, calendarFeedRows, dayKey, instant } from '../shared/schedule.js';
import { loadGmailConsent } from './gmail-session.js';

const api = 'https://www.googleapis.com/calendar/v3/';
const scopes = ['calendar.calendarlist.readonly', 'calendar.events'].map(name => 'https://www.googleapis.com/auth/' + name);
export async function connectCalendars(clientId) {
  await loadGmailConsent();
  return new Promise((resolve, reject) => {
    const oauth = globalThis.google.accounts.oauth2;
    const client = oauth.initTokenClient({
      client_id: clientId, scope: scopes.join(' '), include_granted_scopes: false,
      callback(result) {
        if (!result.access_token || !oauth.hasGrantedAllScopes(result, ...scopes))
          return reject(Error('Allow calendar selection and event editing to connect Google Calendar.'));
        resolve({ token: result.access_token, expires: Date.now() + Number(result.expires_in) * 1000 - 30000 });
      },
      error_callback: () => reject(Error('The Google window closed. Tap Connect to try again.')),
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });
}

export function googleCalendarApi(token, signal, request = fetch) {
  async function send(path, { query = {}, method = 'GET', body, etag } = {}) {
    const url = new URL(path, api);
    url.search = new URLSearchParams(query);
    const response = await request(url, {
      method, signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(etag ? { 'If-Match': etag } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const messages = {401:'Reconnect Google Calendar to continue.', 403:'Google denied access. Check that you can edit this calendar and that KinDay has calendar permission.',
        412:'The Google event changed during sync. KinDay will check it again.', 429:'Google is busy. Try syncing again later.'};
      throw Object.assign(Error(messages[response.status] || 'Google Calendar could not finish this sync.'), {status:response.status});
    }
    return response.status === 204 ? null : response.json();
  }
  async function list(path, query) {
    const items = [];
    let pageToken;
    do {
      const page = await send(path, { query: {...query, ...(pageToken ? {pageToken} : {})} });
      items.push(...(page.items || []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return items;
  }
  return { send, list };
}
export async function opaqueCalendarId(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
export async function writableCalendars(api) {
  const rows = await api.list('users/me/calendarList', {minAccessRole:'writer', fields:'nextPageToken,items(id,summary,summaryOverride,accessRole)'});
  return Promise.all(rows.filter(row => row.accessRole === 'writer' || row.accessRole === 'owner').map(async row =>
    ({id:row.id, value:await opaqueCalendarId(row.id), name:row.summaryOverride || row.summary || row.id})));
}

function sameWhen(a, b) {
  return a.date ? a.date === b?.date : Date.parse(a.dateTime) === Date.parse(b?.dateTime);
}
function payload(row, people, zone, stream, item) {
  const names = row.personIds.map(id => people.get(id)).filter(Boolean);
  const when = value => row.allDay ? {date:value} : {dateTime:instant(value,zone).toISOString(), timeZone:zone};
  const description = !row.allDay && row.practical < row.start ? 'Meet ' + row.practical.slice(11,16) + ' · Starts ' + row.start.slice(11,16) : '';
  return {summary:[names.join(' & '),row.title].filter(Boolean).join(' · '), location:row.place || '', description,
    start:when(row.practical), end:when(row.end), extendedProperties:{private:{kindayStream:stream,kindayItem:item}}};
}
function matches(remote, body) {
  return remote.summary === body.summary && (remote.location || '') === body.location &&
    (remote.description || '') === body.description && sameWhen(body.start,remote.start) && sameWhen(body.end,remote.end);
}

export async function syncCalendar(api, data, {calendarId, type, personId = ''}, now = new Date()) {
  const zone = data.household.timezone;
  const from = dayKey(now,zone), to = addDays(from,29);
  const stream = await opaqueCalendarId(JSON.stringify(['KinDay calendar v1',data.household.id,type,personId]));
  const path = 'calendars/' + encodeURIComponent(calendarId) + '/events';
  const window = {timeMin:now.toISOString(),timeMax:instant(addDays(to,1),zone).toISOString()};
  const fields = 'id,etag,status,summary,location,description,start,end,extendedProperties/private';
  const [ours, board] = await Promise.all([
    api.list(path,{...window, privateExtendedProperty:'kindayStream=' + stream, fields:'nextPageToken,items(' + fields + ')'}),
    api.list(path,{...window, q:'team-sheet', fields:'nextPageToken,items(description)'}),
  ]);
  const legacyKeys = new Set(board.flatMap(row => Array.from((row.description || '').matchAll(/\[team-sheet:([^\]\r\n]+)\]/g), m => m[1])));
  const own = (row, key) => /^[0-9a-f]{64}$/.test(key) && row.extendedProperties?.private?.kindayStream === stream &&
    row.extendedProperties.private.kindayItem === key && new RegExp('^kd' + key + '(?:g[0-9]+)?$').test(row.id) && Boolean(row.etag);
  const existing = new Map(ours.filter(row => own(row,row.extendedProperties?.private?.kindayItem)).map(row => [row.extendedProperties.private.kindayItem,row]));
  const people = new Map(data.people.map(p => [p.id,p.name]));
  const stats = {added:0,updated:0,removed:0,board:0};
  async function update(row, body) {
    if (matches(row,body)) return;
    // Leave guests, colors and the Google calendar's own notification settings alone.
    const {extendedProperties, ...changes} = body;
    await api.send(path + '/' + row.id, {method:'PATCH',query:{sendUpdates:'none'},body:changes,etag:row.etag});
    stats.updated++;
  }
  // Yesterday's overnight shift can still be in progress when today's sync runs.
  for (const row of calendarFeedRows(agenda(data,addDays(from,-1),to),{type,personId})) {
    if (instant(row.end,zone) <= now) continue;
    const key = row.collection === 'events' ? 'ev:' + row.id : row.occurrenceId;
    if (legacyKeys.has(key)) { stats.board++; continue; }
    const item = await opaqueCalendarId(JSON.stringify([stream,key]));
    const body = payload(row,people,zone,stream,item);
    const prior = existing.get(item);
    if (prior) {
      await update(prior,body);
      existing.delete(item);
      continue;
    }
    // A deterministic ID also covers a lost insert response and concurrent family devices.
    // Google reserves deleted IDs, so a reinstated occurrence needs the next free ID.
    for (let n = 0; ; n++) {
      if (n > 15) throw Error('This event has too many deleted Google copies. Choose a different destination.');
      const id = 'kd' + item + (n ? 'g' + n : '');
      try {
        await api.send(path,{method:'POST',query:{sendUpdates:'none'},body:{...body,id}});
        stats.added++;
        break;
      } catch (error) {
        if (error.status !== 409) throw error;
      }
      let other;
      try { other = await api.send(path + '/' + id, {query:{fields}}); }
      catch (error) { if ([404,410].includes(error.status)) continue; throw error; }
      if (other.status === 'cancelled') continue;
      if (!own(other,item)) throw Error('An existing Google event uses this identifier. No changes were made to it.');
      await update(other,body);
      break;
    }
  }
  for (const row of existing.values()) {
    await api.send(path + '/' + row.id,{method:'DELETE',query:{sendUpdates:'none'},etag:row.etag});
    stats.removed++;
  }
  return stats;
}
