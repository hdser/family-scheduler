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

export function automaticMailRows(text, context) {
  // Free-text changes and recurrences require a parent to identify the existing occurrence.
  if (
    /\b(?:cancel\w*|reschedul\w*|postpon\w*|moved|instead|correction|updated|changed|inställ\w*|ersätt\w*|ändr\w*|flytta\w*|varje|every)\b/iu.test(
      text,
    )
  )
    return [];
  const rows = parseEmailEvents(text, context);
  if (
    rows.some(
      (row) =>
        row.needsReview.length ||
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
