import { addDays } from './schedule.js';

// Separators keep a location or title from swallowing the words on the other side
// of a date, time or person's name once that field has been read.
const boundary = '\u0000';
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const dateWords = words => words.flatMap(word => [word, word.slice(0, 3)]).join('|');
const month = dateWords(months) + '|sept';
const monthDay = '(\\d{1,2})(?:st|nd|rd|th)?';
const year = '(?:,?\\s+(\\d{4}))?';

function calendarDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function readDate(input, today, selectedDate, needsReview) {
  const dates = [], days = [], phrases = [];
  let text = input.replace(/(\d{4}-\d{2}-\d{2})T(?=\d{2}:\d{2})/g, '$1 ');
  function take(expression, resolve, values = dates) {
    text = text.replace(expression, (...match) => {
      phrases.push(match[0].trim());
      values.push(resolve(...match));
      return boundary;
    });
  }
  function monthDate(name, day, explicitYear) {
    if (!name) return null;
    const number = months.findIndex(m => m.startsWith(name.toLowerCase().slice(0, 3))) + 1;
    const thisYear = Number(today.slice(0, 4));
    const date = calendarDate(Number(explicitYear) || thisYear, number, Number(day));
    return date && !explicitYear && date < today ? calendarDate(thisYear + 1, number, Number(day)) : date;
  }
  take(/\b(?:on\s+)?(\d{4})-(\d{2})-(\d{2})\b/gi, (_, y, m, d) => calendarDate(+y, +m, +d));
  take(new RegExp('\\b(?:on\\s+)?(' + month + ')\\.?\\s+' + monthDay + year + '\\b', 'gi'),
    (_, m, d, y) => monthDate(m, d, y));
  take(new RegExp('\\b(?:on\\s+)?' + monthDay + '\\s+(?:of\\s+)?(' + month + ')\\.?' + year + '\\b', 'gi'),
    (_, d, m, y) => monthDate(m, d, y));
  take(/\b(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g, (_, first, second, y) => {
    const a = Number(first), b = Number(second);
    if ((a <= 12 && b <= 12 && a !== b) || (y && y.length !== 4)) return null;
    const d = a > 12 ? a : b, m = a > 12 ? b : a;
    return monthDate(months[m - 1] || '', d, y);
  });
  take(/\b(the day after tomorrow|tomorrow|today|tonight|yesterday)\b/gi, word =>
    addDays(today, { 'the day after tomorrow': 2, tomorrow: 1, today: 0, tonight: 0, yesterday: -1 }[word.toLowerCase()]));
  take(/\bin (\d{1,3}) days?\b/gi, (_, n) => addDays(today, Number(n)));
  take(new RegExp('\\b(?:on\\s+)?(?:(next|this)\\s+)?(' + dateWords(weekdays) + ')\\b', 'gi'),
    (_, which, name) => ({ index: weekdays.findIndex(d => d.startsWith(name.toLowerCase())), next: which?.toLowerCase() === 'next' }), days);
  const weekdayOf = date => new Date(date + 'T12:00Z').getUTCDay();
  // A weekday accompanying an explicit date is usually a qualifier, e.g. "Sun 18 Oct".
  const date = dates[0] || selectedDate || today;
  if (dates.length) {
    if (dates.some(d => !d || d !== date) || days.some(d => d.index !== weekdayOf(date)))
      needsReview.push('Check the event date for “' + phrases.join(' / ') + '”.');
    return { text, date };
  }
  if (days.length === 1) {
    const offset = (days[0].index - weekdayOf(today) + 7) % 7;
    return { text, date: addDays(today, offset || (days[0].next ? 7 : 0)) };
  }
  needsReview.push(days.length ? 'Choose the event date.' : 'Check the date. The selected calendar day is filled in.');
  return { text, date };
}

const spokenHours = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const spokenHour = new RegExp('^(?:' + spokenHours.join('|') + ')', 'i');
const clock = '(?:noon|midnight|(?:\\d{1,2}|' + spokenHours.join('|') + ')(?::\\d{2})?(?:\\s*[ap]\\.?m\\.?)?)';
const range = new RegExp('\\b(?:from\\s+|between\\s+)?(' + clock + ')\\s*(?:[-–—]|to\\b|until\\b|till\\b|and\\b)\\s*(' + clock + ')(?![\\p{L}\\d]|:\\d)', 'giu');
const single = new RegExp('\\b(at\\s+)?(' + clock + ')(?![\\p{L}\\d]|:\\d)', 'giu');

function readClock(value) {
  if (/^(noon|midnight)$/i.test(value)) {
    const noon = value.toLowerCase() === 'noon';
    return { minutes: noon ? 720 : 0, clear: true, suffix: noon ? 'p' : 'a' };
  }
  const numeric = value.replace(spokenHour, name => String(spokenHours.indexOf(name.toLowerCase()) + 1));
  const [, h, m, suffix] = /^(\d+)(?::(\d+))?\s*(?:([ap])\.?m\.?)?$/i.exec(numeric);
  let hour = Number(h);
  if (hour > 23 || Number(m || 0) > 59 || (suffix && (hour > 12 || !hour))) return null;
  if (suffix) hour = hour % 12 + (suffix.toLowerCase() === 'p' ? 12 : 0);
  return { minutes: hour * 60 + Number(m || 0), clear: Boolean(suffix || m || hour > 12 || hour === 0), suffix,
    canInherit: !suffix && hour >= 1 && hour <= 12 && !value.startsWith('0') };
}

function readTimes(input, date, needsReview) {
  const times = [];
  let text = input.replace(range, (raw, a, b) => {
    // Leave bare numbers used for non-time ranges in the event title ("ages 5–8").
    if (/^\d{1,2}\s*(?:[-–—]|and)\s*\d{1,2}$/i.test(raw)) {
      needsReview.push('Check whether “' + raw.trim() + '” is a time range.');
      return raw;
    }
    const start = readClock(a), end = readClock(b);
    if (!start || !end || (!start.clear && !end.clear)) {
      needsReview.push('Check the start and end times for “' + raw.trim() + '”.');
    } else {
      let from = start.minutes, to = end.minutes;
      // A suffix can describe the whole range, including one crossing noon or midnight.
      if (end.suffix && start.canInherit) {
        const am = from % 720;
        from = to < am || to >= am + 720 ? am + 720 : am;
      }
      if (start.suffix && end.canInherit) {
        const am = to % 720;
        to = from <= am || from > am + 720 ? am : am + 720;
      }
      times.push([from, to]);
    }
    return boundary;
  });
  text = text.replace(single, (raw, at, value, offset, source) => {
    const time = readClock(value);
    if (!at && !time?.suffix && !value.includes(':')) return raw;
    const tail = source.slice(offset + raw.length);
    if (at && !time?.suffix && !value.includes(':') && (/^\s+\p{Lu}/u.test(tail) ||
      /^\s+[\p{L} '-]+\s(?:street|st|road|rd|lane|drive|avenue)\b/iu.test(tail))) return raw;
    if (time?.clear) times.push([time.minutes]);
    else needsReview.push('Check the time for “' + raw.trim() + '”.');
    return boundary;
  });
  const stamp = (day, minutes) => day + 'T' + String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
  if (times.length !== 1) {
    if (times.length) needsReview.push('Choose which time belongs to this event.');
    return { text, start: date, end: null };
  }
  const [from, to] = times[0];
  const endDate = to < from ? addDays(date, 1) : date;
  if (to === from) needsReview.push('Check the end time.');
  if (to < from && to - from + 1440 > 720) needsReview.push('Check whether the event ends the following day.');
  return { text, start: stamp(date, from), end: to == null || to === from ? null : stamp(endDate, to) };
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function readPeople(input, people, needsReview) {
  const groups = new Map(), personIds = [];
  for (const person of people) {
    const name = person.name?.normalize('NFC').trim().toLowerCase();
    if (name) groups.set(name, [...(groups.get(name) || []), person.id]);
  }
  if (!groups.size) return { text: input, personIds };
  const names = [...groups.keys()].sort((a, b) => b.length - a.length).map(escape).join('|');
  const label = new RegExp('(?<![\\p{L}\\p{N}])(' + names + ')(?![\\p{L}\\p{N}])', 'giu');
  const list = '(?:' + names + ')(?:[’\']s)?';
  const phrase = new RegExp('(?<![\\p{L}\\p{N}])(?:(?:for|with)\\s+)?' + list +
    '(?:(?:\\s*(?:,|&)\\s*|\\s+and\\s+)' + list + ')*(?![\\p{L}\\p{N}])', 'giu');
  const text = input.replace(phrase, part => {
    for (const match of part.matchAll(label)) {
      const ids = groups.get(match[1].toLowerCase());
      if (ids.length > 1) needsReview.push('Choose which ' + match[1] + ' is attending.');
      else if (!personIds.includes(ids[0])) personIds.push(ids[0]);
    }
    return boundary;
  });
  return { text, personIds };
}

export function parseEventDescription(description, { today, selectedDate = today, people = [] }) {
  const input = description.trim().normalize('NFC').replace(/\s+/gu, ' ');
  const needsReview = [];
  const day = readDate(input, today, selectedDate, needsReview);
  const times = readTimes(day.text, day.date, needsReview);
  let place = '';
  let text = times.text.replace(/\b(?:at|in)\s+([^\u0000!?;]+?)(?=\s+\b(?:for|with)\b|[\u0000!?;]|$)/iu, (_, venue) => {
    place = venue.trim().replace(/[,.]+$/, '').trim();
    return boundary;
  });
  if (!place && times.start.includes('T')) {
    text = text.replace(/\u0000\s*,\s*(\p{Lu}[\p{L}\p{M}’' -]+)[.!]?$/u, (raw, venue) => {
      if (people.some(p => p.name?.toLowerCase() === venue.trim().toLowerCase())) return raw;
      place = venue.trim();
      return boundary;
    });
  }
  const participants = readPeople(text, people, needsReview);
  text = participants.text.replaceAll(boundary, ' ').replace(/\s+/gu, ' ').trim();
  if (/\b(?:for|with)\s+\p{Lu}/u.test(text) || /\u0000\s*(?:and|&)\s+\p{Lu}/u.test(participants.text))
    needsReview.push('Check who is attending.');
  const title = text.replace(/^[\s,:;.!?\-–—]+|[\s,:;.!?\-–—]+$/gu, '').trim()
    .replace(/^(?:(?:please\s+)?(?:add|schedule)\s+|(?:there|it)(?: is|['’]s| will be)\s+|(?:has|have|is going to|is attending|will attend)\s+|(?:a|an)\s+)+/iu, '')
    .replace(/\ball[- ]day\b/i, '').trim();
  if (!title) needsReview.push('Give this event a name.');
  const kind = /\b(?:party|birthday|picnic|playdate)\b/i.test(title) ? 'social'
    : /\b(?:match|game)\b/i.test(title) ? 'match' : /\b(?:practice|training)\b/i.test(title) ? 'training'
    : /\b(?:school|lesson)\b/i.test(title) ? 'school' : /\b(?:work|shift)\b/i.test(title) ? 'work' : 'other';
  return { title: title.charAt(0).toUpperCase() + title.slice(1), start: times.start, end: times.end,
    place, personIds: participants.personIds, kind, needsReview: [...new Set(needsReview)],
    ...(needsReview.length && input.toLowerCase() !== title.toLowerCase() ? { notes: input } : {}) };
}
