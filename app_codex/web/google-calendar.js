import { noticeEndTimes } from '../shared/meeting-notices.js';
import { addDays, agenda, calendarFeedRows, dayKey, instant, remindersFor } from '../shared/schedule.js';
import { loadGmailConsent } from './gmail-session.js';
import { boardPalette, familyCalendarStyle } from './google-calendar-style.js';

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
  const rows = await api.list('users/me/calendarList', {minAccessRole:'writer', fields:'nextPageToken,items(id,summary,summaryOverride,accessRole,timeZone)'});
  return Promise.all(rows.filter(row => row.accessRole === 'writer' || row.accessRole === 'owner').map(async row =>
    ({id:row.id, value:await opaqueCalendarId(row.id), name:row.summaryOverride || row.summary || row.id,...(row.timeZone ? {timezone:row.timeZone} : {})})));
}

function sameWhen(a, b) {
  return a.date ? a.date === b?.date : Date.parse(a.dateTime) === Date.parse(b?.dateTime);
}
function eventReminders(row, zone, choice, calendarZone) {
  if (choice === 'defaults') return {useDefault:true};
  if (choice !== 'kinday') return undefined;
  const start = instant(row.practical,row.allDay && calendarZone ? calendarZone : zone);
  const minutes = remindersFor(row,zone).map(time => Math.round((start - time) / 60000))
    .filter(n => n >= 0 && n <= 40320);
  return {useDefault:false,overrides:[...new Set(minutes)].map(minutes => ({method:'popup',minutes}))};
}
function sameReminders(a,b) {
  if (!b) return a.useDefault;
  if (a.useDefault !== b.useDefault) return false;
  const keys = r => (r.overrides || []).map(x => x.method + ':' + x.minutes).sort().join('|');
  return a.useDefault || keys(a) === keys(b);
}
function payload(row, style, zone, stream, item, reminders) {
  const when = value => row.allDay ? {date:value} : {dateTime:instant(value,zone).toISOString(), timeZone:zone};
  const description = !row.allDay && row.practical < row.start ? 'Meet ' + row.practical.slice(11,16) + ' · Starts ' + row.start.slice(11,16) : '';
  return {...style(row), ...(reminders ? {reminders} : {}), location:row.place || '', description:[description,noticeEndTimes(row)].filter(Boolean).join('\n'),
    start:when(row.practical), end:when(row.end), extendedProperties:{private:{kindayStream:stream,kindayItem:item}}};
}
export async function syncCalendar(api, data, {calendarId, type, personId = '', styleCache = {}, reminderChoice, calendarZone,
  stats = {added:0,updated:0,removed:0,board:0}}, now = new Date()) {
  const zone = data.household.timezone;
  const from = dayKey(now,zone), to = addDays(from,29);
  const stream = await opaqueCalendarId(JSON.stringify(['KinDay calendar v1',data.household.id,type,personId]));
  const path = 'calendars/' + encodeURIComponent(calendarId) + '/events';
  const window = {timeMin:now.toISOString(),timeMax:instant(addDays(to,1),zone).toISOString()};
  const fields = 'id,etag,status,summary,colorId,location,description,start,end,reminders,extendedProperties/private';
  const boardFields = 'nextPageToken,items(description,colorId)';
  const [ours, board] = await Promise.all([
    api.list(path,{...window, privateExtendedProperty:'kindayStream=' + stream, fields:'nextPageToken,items(' + fields + ')'}),
    api.list(path,{...window, q:'team-sheet', fields:boardFields}),
  ]);
  const legacyKeys = new Set(board.flatMap(row => Array.from((row.description || '').matchAll(/\[team-sheet:([^\]\r\n]+)\]/g), m => m[1])));
  const own = (row, key) => /^[0-9a-f]{64}$/.test(key) && row.extendedProperties?.private?.kindayStream === stream &&
    row.extendedProperties.private.kindayItem === key && new RegExp('^kd' + key + '(?:g[0-9]+)?$').test(row.id) && Boolean(row.etag);
  const existing = new Map(ours.filter(row => own(row,row.extendedProperties?.private?.kindayItem)).map(row => [row.extendedProperties.private.kindayItem,row]));
  const rows = calendarFeedRows(agenda(data,addDays(from,-1),to),{type,personId})
    .filter(row => instant(row.end,zone) > now);
  let style = row => ({summary:row.place ? 'Work · ' + row.place : 'Work'});
  if (type === 'family') {
    const upcoming = boardPalette(board,data);
    const colors = styleCache.colors ||= new Map();
    const chosen = new Set(data.people.filter(p => p.useProfileColor === true).map(p => p.id));
    const missingColor = rows.some(row => {
      const id = row.personIds.length === 1 ? row.personIds[0] : null;
      return !chosen.has(id) && !upcoming.has(id) && !colors.has(id);
    });
    if (missingColor && !styleCache.checkedHistory) {
      // Older installations did not save the board's colors. Recover them from the
      // selected calendar once per connection, including last season's practices.
      const recent = await api.list(path,{q:'team-sheet',timeMin:instant(addDays(from,-365),zone).toISOString(),
        timeMax:now.toISOString(),fields:boardFields,maxResults:'2500'});
      for (const [id,color] of boardPalette(recent,data)) if (!colors.has(id)) colors.set(id,color);
      styleCache.checkedHistory = true;
    }
    for (const [id,color] of upcoming) colors.set(id,color);
    style = familyCalendarStyle(data.people,colors);
  }
  function record(action, title) {
    stats[action]++;
    if (stats.examples && stats.examples.length < 4 && title)
      stats.examples.push(({added:'Added',updated:'Updated',removed:'Removed'})[action] + ' · ' + title.slice(0,160));
  }
  async function update(row, body) {
    // Send only changed fields. A color repair should be a color-only patch.
    const {extendedProperties, ...changes} = body;
    for (const key of Object.keys(changes)) {
      const equal = key === 'start' || key === 'end' ? sameWhen(changes[key],row[key]) : key === 'reminders' ? sameReminders(changes[key],row[key]) : changes[key] === (row[key] ?? '');
      if (equal) delete changes[key];
    }
    if (!Object.keys(changes).length) return;
    await api.send(path + '/' + row.id, {method:'PATCH',query:{sendUpdates:'none'},body:changes,etag:row.etag});
    record('updated',body.summary);
  }
  // Yesterday's overnight shift can still be in progress when today's sync runs.
  for (const row of rows) {
    const key = row.collection === 'events' ? 'ev:' + row.id : row.occurrenceId;
    const keys = row.meetingNotices ? row.meetingNotices.map(notice => 'ev:' + notice.id) : [key];
    if (keys.some(key => legacyKeys.has(key))) { stats.board++; continue; }
    const items = await Promise.all(keys.map(id => opaqueCalendarId(JSON.stringify([stream,id]))));
    const item = items.find(id => existing.has(id)) || items[0];
    const reminders = type === 'family' ? eventReminders(row,zone,reminderChoice,calendarZone) : undefined;
    const body = payload(row,style,zone,stream,item,reminders);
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
        record('added',body.summary);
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
    record('removed',row.summary);
  }
  return stats;
}
