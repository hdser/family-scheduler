import { isClubImage } from './club-symbols.js';
import { firstWeeklyDate, hasDailyTimeRange } from './schedule.js';

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireThat(test, status, message) {
  if (!test) throw new Problem(status, message);
}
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
export function label(value, max = 160) {
  requireThat(
    typeof value === 'string' && value.trim() && value.length <= max,
    400,
    'A name or label is missing or too long.',
  );
  return value.trim();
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
export const collections = ['people', 'events', 'routine', 'todos', 'timetable', 'clubs', 'breaks', 'teamSymbols'];
const fieldLists = {
  people: 'name kind color colour initial useProfileColor',
  events:
    'title short personIds kid club kind start end dailyHours meet place notes optional status team series games rsvpBy registrationOpens rsvpUrl infoUrl infoLabel attend attendBy attendAt hidden hiddenAt mailDuplicateOf cancelReason statusByHand cancelsRoutine overrideRoutine',
  routine: 'kid personIds club kind label day start end place note yieldsTo from to',
  todos: 'title kid personIds club priority due dueLabel detail url linkLabel eventId done doneAt',
  timetable: 'person personId personIds club kind label day date start end place note from to',
  clubs: 'name short sport team kids personIds system contact web fees notes order symbol logoName',
  teamSymbols: 'name sport symbol',
  breaks: 'label from to who personIds note',
};
// Schedule backups contain editable fields only. Account, source-mail and revision metadata stay out.
export function scheduleFields(collection, row) {
  return Object.fromEntries(fieldLists[collection].split(' ')
    .filter(key => Object.hasOwn(row, key))
    .map(key => [key, row[key]]));
}
const humanOnly = new Set(
  'attend attendBy attendAt statusByHand hidden hiddenAt mailDuplicateOf cancelReason yieldsTo done doneAt cancelsRoutine overrideRoutine useProfileColor'.split(
    ' ',
  ),
);
const dateFields = new Set(['from', 'to', 'date', 'due', 'rsvpBy','registrationOpens']);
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
                    ['time', 'home', 'away', 'place', 'team'].includes(key) &&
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
      else if (['done', 'optional', 'dailyHours', 'hidden', 'statusByHand', 'useProfileColor'].includes(k))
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
          requireThat(validDate(v) || (['rsvpBy','due','registrationOpens'].includes(k) && wall(v)), 400, 'Invalid date.');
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
  if (collection === 'events' && value.dailyHours)
    requireThat(hasDailyTimeRange(value.start,value.end),400,'Daily sessions need a first and last date and a finish time after the start time.');
  if (collection === 'teamSymbols') {
    label(value.name, 280);
    requireThat(typeof value.sport === 'string' && value.sport.length <= 100 && isClubImage(value.symbol),
      400, 'A scheduled team needs a sport label and a valid crest.');
    return value;
  }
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
