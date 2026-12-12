import { parseEmailEvents } from './email-events.js';
import { cleanFields, complete, Problem } from './records.js';

export function emailIdentity({ collection, fields, source, startTime, endTime }) {
  const date = collection === 'todos' ? fields.due : fields.start;
  return JSON.stringify([
    collection,
    fields.title,
    date,
    fields.end || '',
    fields.place || '',
    [...(fields.personIds || [])].sort(),
    date ? '' : [source, startTime, endTime],
  ])
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/gu, ' ');
}

export function mailChangesSchedule(text) {
  return /\b(?:cancel\w*|reschedul\w*|postpon\w*|moved|instead|correction|updated|changed|inställ\w*|ersätt\w*|ändr\w*|flytta\w*)\b/iu.test(text);
}

export function requiresMailReview(text) {
  return mailChangesSchedule(text) || /\b(?:varje|every)\b/iu.test(text);
}

const sessionTitle = /\b(?:practice|training|match|game|lesson|appointment|fixture|träning(?:en)?|matchen|lektion(?:en)?)\b/iu;
const addressedInvite = /\b(?:kallelse|kallad(?:e)? till|inbjudan|invitation|invited to|call[- ]up)\b/iu;

export function missingSessionDetails(fields, evidence = '') {
  const title = fields.title || '';
  if (!['training','match','game','lesson','appointment'].includes(fields.kind) && !sessionTitle.test(title) &&
      !addressedInvite.test(title)) return '';
  const allDay = /\b(?:all[- ]day|whole day|heldag(?:s\p{L}*)?|hela dagen)\b/iu;
  if (fields.start?.length === 10) {
    const confirmed = evidence.split(/[\n!?]+|\.\s+/u).some(line => allDay.test(line) &&
      !/\b(?:not|never|inte|ingen)\b/iu.test(line) &&
      (sessionTitle.test(line) || /^(?:(?:duration|time|tid|längd)\s*:\s*)?(?:all[- ]day|hela dagen|heldag)\.?$/iu.test(line.trim())));
    if (!confirmed) return 'Check the start time or confirm that this activity lasts all day.';
  }
  if (!fields.personIds?.length && (fields.club || addressedInvite.test(title + '\n' + evidence)) &&
      !/\b(?:whole family|entire family|all families|hela familjen|alla familjer)\b/iu.test(evidence))
    return 'Choose who the invitation is for.';
  return '';
}

export function automaticMailRows(text, context) {
  if (requiresMailReview(text)) return [];
  const rows = parseEmailEvents(text, context);
  const singleEvent = rows.filter(row => row.collection === 'events').length === 1;
  if (
    rows.some(
      (row) =>
        row.needsReview.length ||
        (row.collection === 'events' && missingSessionDetails(row.fields, singleEvent ? text : row.source)) ||
        row.relatedTitle ||
        row.fields.optional ||
        row.fields.status === 'tentative',
    )
  )
    return [];
  try {
    return rows.map(({ collection, fields }) => ({
      collection,
      fields: complete(collection, cleanFields(collection, fields, true)),
    }));
  } catch (error) {
    if (error instanceof Problem && error.status === 400) return [];
    throw error;
  }
}

export async function emailItemId(candidate) {
  const canonical = emailIdentity(candidate);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return 'email-' + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}
