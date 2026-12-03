import { isClubImage } from '../shared/club-symbols.js';
import { firstWeeklyDate } from '../shared/schedule.js';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireThat(test, status, message) {
  if (!test) throw new Problem(status, message);
}
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const opaque = (size = 32) => randomBytes(size).toString('base64url');
export const nowISO = () => new Date().toISOString();
export function id(value) {
  requireThat(
    typeof value === 'string' &&
      /^[A-Za-z0-9_-]{1,140}$/.test(value) &&
      !['__proto__', 'constructor', 'prototype'].includes(value),
    400,
    'Invalid record ID.',
  );
  return value;
}
export function email(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  requireThat(
    normalized.length < 255 && /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(normalized),
    400,
    'Enter a valid email address.',
  );
  return normalized;
}
export function label(value, max = 160) {
  requireThat(
    typeof value === 'string' && value.trim() && value.length <= max,
    400,
    'A name or label is missing or too long.',
  );
  return value.trim();
}
export function zone(value) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: label(value, 80) });
  } catch {
    throw new Problem(400, 'Choose a valid time zone.');
  }
  return value;
}
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T12:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const time = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function wall(value) {
  return (
    validDate(value) ||
    (typeof value === 'string' && validDate(value.slice(0, 10)) && value[10] === 'T' && time(value.slice(11)))
  );
}
export const collections = ['people', 'events', 'routine', 'todos', 'timetable', 'clubs', 'breaks'];
const fieldLists = {
  people: 'name kind color colour initial',
  events:
    'title short personIds kid club kind start end meet place notes optional status team series games rsvpBy rsvpUrl infoUrl infoLabel attend attendBy attendAt hidden hiddenAt cancelReason statusByHand cancelsRoutine overrideRoutine',
  routine: 'kid personIds club kind label day start end place note yieldsTo from to',
  todos: 'title kid personIds club priority due dueLabel detail url linkLabel eventId done doneAt',
  timetable: 'person personId personIds club kind label day date start end place note from to',
  clubs: 'name short sport team kids personIds system contact web fees notes order symbol logoName',
  breaks: 'label from to who personIds note',
};
const humanOnly = new Set(
  'attend attendBy attendAt statusByHand hidden hiddenAt cancelReason yieldsTo done doneAt cancelsRoutine overrideRoutine'.split(
    ' ',
  ),
);
const dateFields = new Set(['from', 'to', 'date', 'due', 'rsvpBy']);
const urlFields = new Set(['web', 'rsvpUrl', 'infoUrl', 'url']);
export function cleanFields(collection, fields, imported = false) {
  requireThat(
    collections.includes(collection) && fields && typeof fields === 'object' && !Array.isArray(fields),
    400,
    'Invalid record.',
  );
  const allowed = fieldLists[collection].split(' ');
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!imported && k === 'source' && v === 'manual') continue;
    if (imported && (!allowed.includes(k) || humanOnly.has(k))) continue;
    requireThat(allowed.includes(k), 400, 'Unsupported field: ' + k);
    if (v !== null) {
      if (k === 'symbol')
        requireThat(!imported && (v === '' || isClubImage(v)), 400, 'Choose a valid club image.');
      else if (['who', 'personIds', 'kids'].includes(k))
        requireThat(Array.isArray(v) && v.length <= 40 && v.every((x) => id(x)), 400, 'Invalid people.');
      else if (k === 'games')
        requireThat(
          Array.isArray(v) &&
            v.length <= 60 &&
            v.every(
              (g) =>
                g &&
                Object.keys(g).every(
                  (key) =>
                    ['time', 'home', 'away', 'place'].includes(key) &&
                    typeof g[key] === 'string' &&
                    g[key].length <= 180,
                ),
            ),
          400,
          'Invalid games.',
        );
      else if (k === 'attendBy')
        requireThat(
          typeof v === 'object' &&
            !Array.isArray(v) &&
            Object.entries(v).every(([p, a]) => id(p) && [null, 'going', 'maybe', 'not'].includes(a)),
          400,
          'Invalid attendance.',
        );
      else if (['done', 'optional', 'hidden', 'statusByHand'].includes(k))
        requireThat(typeof v === 'boolean', 400, 'Invalid choice.');
      else if (k === 'order') requireThat(Number.isFinite(v), 400, 'Invalid order.');
      else if (k === 'day') requireThat(Number.isInteger(v) && v >= 1 && v <= 7, 400, 'Choose a weekday.');
      else {
        requireThat(
          typeof v === 'string' && v.length <= (['notes', 'note', 'detail'].includes(k) ? 3000 : 1000),
          400,
          'Invalid ' + k + '.',
        );
        if (v && dateFields.has(k))
          requireThat(validDate(v) || ((k === 'rsvpBy' || k === 'due') && wall(v)), 400, 'Invalid date.');
        if (v && ['start', 'end'].includes(k))
          requireThat(collection === 'events' ? wall(v) : time(v), 400, 'Invalid start or end.');
        if (v && k === 'meet') requireThat(time(v), 400, 'Invalid meeting time.');
        if (v && urlFields.has(k))
          requireThat(/^https?:\/\/[^\s]+$/i.test(v), 400, 'Enter an HTTP or HTTPS link.');
        if (k === 'status')
          requireThat(['confirmed', 'tentative', 'cancelled'].includes(v), 400, 'Invalid status.');
        if (v && k === 'attend')
          requireThat(['going', 'maybe', 'not'].includes(v), 400, 'Invalid attendance.');
      }
    }
    out[k] = v;
  }
  return out;
}
export function complete(collection, value) {
  label(
    value.title ||
      value.label ||
      value.name ||
      (collection === 'events' && (value.cancelsRoutine || value.overrideRoutine) && 'Exception') ||
      '',
  );
  if (collection === 'events')
    requireThat(
      wall(value.start) && (!value.end || (wall(value.end) && value.end >= value.start)),
      400,
      'Provide a valid event date and duration.',
    );
  if (collection === 'people')
    requireThat(
      ['adult', 'child', 'kid', 'caregiver'].includes(value.kind),
      400,
      'Choose an adult or child profile.',
    );
  if (['routine', 'timetable'].includes(collection)) {
    requireThat(
      (validDate(value.date) || Number.isInteger(value.day)) &&
        time(value.start) &&
        time(value.end) &&
        value.end !== value.start,
      400,
      'Provide a weekday or date, start and end.',
    );
    if (!value.date && value.from && value.to)
      requireThat(
        validDate(value.from) && validDate(value.to) && firstWeeklyDate(value.from, value.day) <= value.to,
        400,
        'The date range must include the selected weekday.',
      );
  }
  if (collection === 'breaks')
    requireThat(
      validDate(value.from) && validDate(value.to) && value.to >= value.from,
      400,
      'Provide a valid date range.',
    );
  return value;
}
export function mergePatch(current, patch, base) {
  if (base)
    for (const key of Object.keys(patch)) {
      if (
        Object.hasOwn(base, key) &&
        JSON.stringify(base[key] ?? null) !== JSON.stringify(current?.[key] ?? null) &&
        JSON.stringify(patch[key]) !== JSON.stringify(current?.[key] ?? null)
      )
        throw new Problem(409, 'Another caregiver changed ' + key + '. Review the latest version.');
    }
  return { ...current, ...patch };
}
export function signedBody(secret, timestamp, raw, signature, now = Date.now()) {
  if (
    !secret ||
    !Number.isSafeInteger(Number(timestamp)) ||
    Math.abs(now - Number(timestamp)) > 300000 ||
    !/^[a-f0-9]{64}$/.test(signature || '')
  )
    return false;
  const mac = createHmac('sha256', secret)
    .update(String(timestamp) + '.')
    .update(raw)
    .digest();
  return timingSafeEqual(mac, Buffer.from(signature, 'hex'));
}
const norm = (v) =>
  String(v || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export function suggest(candidate, rows) {
  const fields = candidate.fields;
  const title = norm(fields.title || fields.label);
  const date = String(fields.start || fields.date || fields.due || '').slice(0, 10);
  const people = (fields.personIds || (fields.kid ? [fields.kid] : [])).slice().sort().join(',');
  const related = rows.filter(
    (r) =>
      norm(r.title || r.label) === title &&
      (!people || (r.personIds || (r.kid ? [r.kid] : [])).slice().sort().join(',') === people),
  );
  const exact = related.filter(
    (r) => !!date && String(r.start || r.date || r.due || '').slice(0, 10) === date,
  );
  const prior =
    candidate.previousDate && validDate(candidate.previousDate)
      ? related.filter((r) => String(r.start || '').slice(0, 10) === candidate.previousDate)
      : [];
  const matches = prior.length ? prior : exact;
  const target = matches.length === 1 ? matches[0] : null;
  return {
    targetId: target?.id || null,
    suggestedAction: target ? 'update' : 'add',
    ambiguous: matches.length > 1 || (!target && related.length > 0),
    targetBase: target ? Object.fromEntries(Object.keys(fields).map((k) => [k, target[k] ?? null])) : null,
    autoSafe: !target || (target.source !== 'manual' && !target.statusByHand && !target.hidden),
  };
}
export function assertQuota(count, limit = 40) {
  requireThat(count < limit, 429, 'This household has used its 40 imports for the month.');
}

export function patchAttendance(current, fields, base) {
  const patch = { ...fields },
    comparisons = { ...base };
  const entries = Object.entries(patch).filter(([k]) => k.startsWith('attendBy.'));
  if (!entries.length) return { patch, comparisons };
  requireThat(!Object.hasOwn(patch, 'attendBy'), 400, 'Use a single attendance change format.');
  const answers = { ...(current.attendBy || {}) };
  for (const [k, v] of entries) {
    const person = id(k.slice('attendBy.'.length));
    requireThat([null, 'going', 'maybe', 'not'].includes(v), 400, 'Invalid attendance.');
    if (Object.hasOwn(comparisons, k))
      mergePatch({ [k]: answers[person] }, { [k]: v }, { [k]: comparisons[k] });
    if (v === null) delete answers[person];
    else answers[person] = v;
    delete patch[k];
    delete comparisons[k];
  }
  patch.attendBy = answers;
  return { patch, comparisons };
}

export function applyRecordEdit(collection, current, fields, base) {
  try {
    const { patch, comparisons } = collection === 'events'
      ? patchAttendance(current, fields, base)
      : { patch: fields, comparisons: base };
    return mergePatch(current, cleanFields(collection, patch), comparisons);
  } catch (error) {
    if (error instanceof Problem && error.status === 409) {
      // Capture the values that this transaction compared, even if the client's listener is behind.
      const saved = {};
      const allowed = fieldLists[collection].split(' ');
      for (const key of Object.keys(fields)) {
        if (allowed.includes(key)) saved[key] = current[key] ?? null;
        else if (collection === 'events' && key.startsWith('attendBy.')) {
          const person = id(key.slice('attendBy.'.length));
          saved.attendBy ??= {};
          saved.attendBy[person] = current.attendBy?.[person] ?? null;
        }
      }
      error.current = saved;
    }
    throw error;
  }
}

export function quietAt(wall, start, end) {
  if (!start || !end || start === end) return false;
  const clock = wall.slice(11, 16);
  return start < end ? clock >= start && clock < end : clock >= start || clock < end;
}
