import { emailDates } from './email-dates.js';
import { parseEmailEvents, schedulingText } from './email-events.js';

const invitation = /^([^\n:]{1,100}?)\s+(?:är|ar)\s+kallad(?:e)?\s+till\s*:/gimu;
const clock = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/u;
const wallTime = match => match ? match[1].padStart(2, '0') + ':' + match[2] : '';
const days = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];
const fold = value => value.trim().normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('sv').replace(/\s+/gu, ' ');

function invitedPeople(name, people) {
  const invited = fold(name);
  if (/\s(?:och|and|&)\s/u.test(invited)) return [];
  const exact = people.filter(p => fold(p.name) === invited);
  const matches = exact.length ? exact : people.filter(p => fold(p.name).split(' ')[0] === invited.split(' ')[0]);
  return matches.length === 1 ? [matches[0].id] : [];
}

function invitationRow(name, body, context) {
  const lines = body.split(/\n+/u).map(line => line.trim()).filter(Boolean);
  const reply = lines.findIndex(line => /(?:svara\s+på|kan du närvara|anmäl dig|\bosa\b)/iu.test(line));
  // Club templates separate event facts from the reply footer and mail client controls.
  const info = (reply < 0 ? lines : lines.slice(0, reply)).join('\n');
  const heading = info.split(/\b(?:samling|plats)\s*:/iu)[0].trim();
  const dates = emailDates(heading, context.today, undefined, true, context.timezone);
  const title = dates.text.split(/[\u0000,\n]/u)[0].replace(/\b(?:kl\.?|klockan)\s.*$/iu, '')
    .trim().replace(/\s+(?:mån|tis|ons|tor|fre|lör|sön)(?:dag)?\.?$/iu, '').replace(/[\s:(,-]+$/u, '').trim()
    .replace(/^traning$/iu, 'Träning');
  const personIds = invitedPeople(name, context.people);
  const time = wallTime(clock.exec(heading));
  const meet = wallTime(/\bsamling\s*:\s*(?:kl\.?\s*)?([01]?\d|2[0-3])[:.]([0-5]\d)\b/iu.exec(info));
  const endTime = wallTime(/\b\d{1,2}[:.]\d{2}\s*[-–—]\s*([01]?\d|2[0-3])[:.]([0-5]\d)\b/u.exec(heading));
  const printedPlace = info.match(/\bplats\s*:\s*([^\n]+)/iu)?.[1]?.trim() || '';
  const familiar = (context.places || []).filter(name => fold(name) === fold(printedPlace));
  const place = familiar.length === 1 ? familiar[0] : printedPlace;
  const weekday = heading.toLocaleLowerCase('sv').match(/(?:^|[\s,])(mån|tis|ons|tor|fre|lör|sön)(?:dag)?\.?\s+\d/u)?.[1];
  let date = dates.dates.length === 1 && !dates.relativeOnly ? dates.dates[0] : '';
  if (date && weekday && days[new Date(date + 'T12:00Z').getUTCDay()] !== weekday) date = '';
  const needsReview = [];
  if (!date) needsReview.push('Check the date in the invitation.');
  if (!time) needsReview.push('Check the start time in the invitation.');
  if (!personIds.length) needsReview.push('Choose the invited person.');
  const fields = { title, personIds, place, start: date && (time ? date + 'T' + time : date),
    ...(date && time && endTime && endTime > time ? { end: date + 'T' + endTime } : {}),
    ...(meet ? { meet } : {}), kind: /träning/iu.test(title) ? 'training' : /match/iu.test(title) ? 'match' : 'other' };
  const link = reply >= 0 && lines.slice(reply, reply + 3).join(' ').match(/(?:https?:\/\/|www\.)[^\s<>"()]+/iu)?.[0];
  if (link) {
    try {
      const url = new URL(link.startsWith('www.') ? 'https://' + link : link);
      if (!url.username && !url.password && url.hostname.includes('.')) fields.rsvpUrl = url.href;
    } catch { /* Leave an unreadable link for the parent to enter. */ }
  }
  return { collection: 'events', fields, needsReview, startTime: time, endTime, source: heading };
}

export function parseImageNotice(text, context) {
  const normalized = schedulingText(text, context).normalize('NFC').replace(/\r/g, '');
  const headers = [...normalized.matchAll(invitation)];
  if (!headers.length) return parseEmailEvents(normalized, context);
  return headers.map((header, i) => invitationRow(header[1],
    normalized.slice(header.index + header[0].length, headers[i + 1]?.index), context))
    .filter(row => row.fields.title);
}
