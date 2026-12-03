import { addDays, firstWeeklyDate } from './schedule.js';

// Separators keep a location or title from swallowing the words on the other side
// of a date, time or person's name once that field has been read.
export const boundary = '\u0000';
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const dateWords = words => words.flatMap(word => [word, word.slice(0, 3)]).join('|');
const month = dateWords(months) + '|sept';
const weekdayNames = dateWords(weekdays) + '|tues|weds|thur|thurs';
const weekdayIndex = name => weekdays.findIndex(day => day.startsWith(name.slice(0, 3).toLowerCase()));
const monthDay = '(\\d{1,2})(?:st|nd|rd|th)?';
const year = '(?:,?\\s+(\\d{4}))?';

function calendarDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function readDate(input, today, selectedDate, needsReview) {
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
  take(new RegExp('\\b(?:on\\s+)?(?:(next|this)\\s+)?(' + weekdayNames + ')\\b', 'gi'),
    (_, which, name) => ({ index: weekdayIndex(name), next: which?.toLowerCase() === 'next' }), days);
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

const weekday = '(?:' + weekdayNames + ')';
const weekdayList = new RegExp('\\b(' + weekday + ')s?\\b', 'gi');
const pluralWeekday = new RegExp('\\b(?:' + weekdays.join('|') + ')s\\b', 'i');
const weekdayPart = '(?:mornings|afternoons|evenings|nights)';
const weekdayWithPart = new RegExp('\\b' + weekday + '\\s+' + weekdayPart + '\\b', 'i');
const recurrenceCue = /\b(?:weekly|bi-?weekly|fortnightly|daily|monthly|yearly|annually|recurring|repeats?|weekdays|weekends|(?:once|twice) a (?:week|month))\b/i;
const quantifier = /\b(?:every|each)\s+(?!(?:person|child|adult|member|family|player|attendee|guest|participant|student)\b)\S/i;
const mentionsWeekday = new RegExp('\\b' + weekday + 's?\\b', 'i');
const isoWeekday = date => new Date(date + 'T12:00Z').getUTCDay() || 7;
const namedMonth = '(?:' + month + ')';
const monthEnd = '(?:the\\s+)?end\\s+of\\s+' + namedMonth + '(?:\\s+\\d{4})?';
const numericDate = '(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)';
const namedDate = '(?:' + namedMonth + '\\.?\\s+' + monthDay + '|' + monthDay + '\\s+(?:of\\s+)?' + namedMonth + ')' + year;
const calendarDay = '(?:' + weekday + ',?\\s+)?(?:' + numericDate + '|' + namedDate + ')';
const point = '(?:' + monthEnd + '|' + calendarDay + '|today|tomorrow|next week|this week|(?:(?:this|next)\\s+)?' + weekday + ')';
const startClause = new RegExp('\\b(?:start(?:s|ing)?(?:\\s+(?:from|on))?|begin(?:s|ning)?(?:\\s+on)?|from)\\s+(' + point + ')\\b(?!:\\d)', 'gi');
const endClause = new RegExp('\\b(?:and\\s+)?(?:until|till|through|thru|ending(?:\\s+on)?|ends(?:\\s+on)?|to)\\s+(' + point + ')\\b(?!:\\d)', 'gi');
const weekCountClause = /\bfor\s+(\d+)\s+weeks?\b/gi;
const weekdayClause = new RegExp('\\b(?:(?:every|each|on)\\s+)?' + weekday + 's?(?:\\s+' + weekdayPart + ')?\\b', 'gi');
const weekClause = /\b(?:repeats?\s+)?(?:weekly|(?:once\s+a|every|each)\s+week)\b/gi;
const unsupportedFrequency = /\b(?:bi-?weekly|fortnightly|daily|monthly|yearly|annually|weekdays|weekends|twice|alternate|alternating|(?:every|each)\s+(?:day|month|year|weekday|weekend|other|second|third|fourth|\d+|two|three)|(?:first|second|third|fourth|last)\s+\w+\s+of\s+(?:each|every|the)\s+month)\b/i;

export function hasRepeatPattern(input) {
  if (recurrenceCue.test(input) || quantifier.test(input) || pluralWeekday.test(input) || weekdayWithPart.test(input))
    return true;
  return mentionsWeekday.test(input) && (unsupportedFrequency.test(input) ||
    new RegExp('\\b(?:through|thru|until|till)\\s+(?:(?:the\\s+)?end\\s+of\\s+)?' + namedMonth + '\\b', 'i').test(input));
}

function resolveBound(phrase, reference, today) {
  const relative = phrase.toLowerCase();
  if (relative === 'today') return today;
  if (relative === 'tomorrow') return addDays(today, 1);
  if (relative === 'next week') return addDays(reference, 8 - isoWeekday(reference));
  if (relative === 'this week') return addDays(reference, 1 - isoWeekday(reference));
  const last = new RegExp('end\\s+of\\s+(' + month + ')(?:\\s+(\\d{4}))?', 'i').exec(phrase);
  if (last) {
    const number = months.findIndex(m => m.startsWith(last[1].slice(0, 3).toLowerCase())) + 1;
    let y = Number(last[2] || reference.slice(0, 4));
    if (!last[2] && number < Number(reference.slice(5, 7))) y++;
    return new Date(Date.UTC(y, number, 0, 12)).toISOString().slice(0, 10);
  }
  const issues = [];
  const { date } = readDate(phrase, reference, reference, issues);
  return issues.length ? null : date;
}

export function readWeeklyDates(input, today) {
  if (!hasRepeatPattern(input)) return null;
  const issue = recurrenceIssue => ({ text: input, date: today, recurrenceIssue });
  if (unsupportedFrequency.test(input))
    return issue('This repeat pattern needs a different schedule. You can describe one weekday that repeats every week.');
  const starts = [], ends = [], counts = [];
  // Read the two date boundaries before looking for repeating weekdays. A weekday
  // attached to the last date describes that date, not another weekly occurrence.
  const throughMonth = new RegExp('\\b(?:and\\s+)?(?:through|thru)\\s+(' + namedMonth + '(?:\\s+\\d{4})?)\\b', 'gi');
  const text = input.replace(startClause, (raw, date) => { starts.push(date); return boundary; })
    .replace(endClause, (raw, date) => { ends.push(date); return boundary; })
    .replace(throughMonth, (raw, name) => { ends.push('end of ' + name); return boundary; })
    .replace(/\b(?:and\s+)?until further notice\b/gi, () => { ends.push(null); return boundary; })
    .replace(/\b(next week|this week)\b/gi, phrase => { starts.push(phrase); return boundary; })
    .replace(weekCountClause, (raw, count) => { counts.push(Number(count)); return boundary; });
  if (starts.length > 1 || ends.length + counts.length > 1)
    return issue('Give the series one starting date and one ending date.');
  const firstPossible = starts.length ? resolveBound(starts[0], today, today) : today;
  if (!firstPossible) return issue('Check the starting date for this series.');
  const days = new Set([...text.matchAll(weekdayList)].map(hit => weekdayIndex(hit[1]) || 7));
  if (!days.size && starts.length && !/\bweek\b/i.test(starts[0])) days.add(isoWeekday(firstPossible));
  if (days.size !== 1) return issue('Which weekday repeats? Describe one weekday per series.');
  const [day] = days;
  const from = firstWeeklyDate(firstPossible, day);
  let to = null;
  if (ends[0]) {
    if (/\bweek\b/i.test(ends[0])) return issue('Give the last calendar date for this series.');
    to = resolveBound(ends[0], firstPossible, today);
    if (!to || to < from) return issue('Choose an ending date on or after the first occurrence.');
  } else if (counts.length) {
    if (counts[0] < 1 || counts[0] > 5200) return issue('Check how many weeks the series runs.');
    to = addDays(from, (counts[0] - 1) * 7);
  }
  const rest = text.replace(weekdayClause, boundary).replace(weekClause, boundary).replace(/\brepeats?\b/gi, boundary);
  return { text: rest, date: from, recurrence: { frequency: 'weekly', day, from, to } };
}

// Called after the clock reader so a time range such as "4pm until 6pm" has
// already been consumed. Unresolved restrictions must never produce an open series.
export function remainingRepeatIssue(text) {
  const unresolvedDate = new RegExp('\\b(?:' + calendarDay + '|today|tomorrow|yesterday|(?:in|from|to)\\s+' + namedMonth +
    '|' + namedMonth + '\\s*(?=to\\b|[-–—]|\\u0000))\\b', 'i');
  const restriction = /\b(?:start(?:ing|s)?|begin(?:ning|s)?|until|till|through|thru|ending|ends|except|excluding|skips?|skipping|during|throughout|every|each|alternate|odd weeks|even weeks|week to week)\b|\bfor (?:the )?(?:next )?\w+ (?:weeks?|months?|sessions?|times?)\b|\b(?:spring|summer|fall|autumn|winter) (?:break|term|season)\b/i;
  return restriction.test(text) || unresolvedDate.test(text)
    ? 'Give the series a clear start and end, or remove the extra repeat conditions.'
    : '';
}
