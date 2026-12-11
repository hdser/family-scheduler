import { addDays, wallKey } from './schedule.js';
import { readDate } from './description-dates.js';
import { validDate } from './records.js';

// Match a complete date before looking for clocks. A day range such as 26–29 december
// shares its month, and the short slash format has a different meaning across locales.
const names = [
  'january januari jan', 'february februari feb', 'march mars mar', 'april apr', 'may maj',
  'june juni jun', 'july juli jul', 'august augusti aug', 'september sept sep',
  'october oktober oct okt', 'november nov', 'december dec',
];
const months = new Map(names.flatMap((list, i) => list.split(' ').map(m => [m, i + 1])));
const monthWord = '(?:' + [...months.keys()].sort((a, b) => b.length - a.length).join('|') + ')';
const separator = '(?:[–—-]|to|through|till)';
const dayNumber = '\\d{1,2}(?:st|nd|rd|th)?';
const year = '(?:,?\\s+(?:19|20)\\d{2})?';
const monthDay = monthWord + '\\.?\\s+' + dayNumber;
const dayMonth = dayNumber + '\\s+(?:of\\s+)?' + monthWord;
const shortRange = new RegExp('\\b(' + dayNumber + ')\\s*(' + separator + '|och|and|eller|or)\\s*(?:den\\s+)?(' + dayMonth + ')(' + year + ')\\b', 'giu');
const monthRange = new RegExp('\\b(' + monthDay + ')\\s*(' + separator + '|and|och|eller|or)\\s*(' + dayNumber + ')(' + year + ')\\b', 'giu');
const shortList = new RegExp('\\b((?:' + dayNumber + ',\\s*)+)(' + dayNumber + ')\\s+(and|och)\\s+(' + dayNumber + ')\\s+(' + monthWord + ')(' + year + ')\\b', 'giu');
const weekdays = ['sunday söndag', 'monday måndag', 'tuesday tisdag', 'wednesday onsdag', 'thursday torsdag', 'friday fredag', 'saturday lördag'];
const weekdaysMap = new Map(weekdays.flatMap(pair => { const [en, sv] = pair.split(' '); return [[en, en], [sv, en]]; }));
const weekday = '(?:(?:this|next|nästa)\\s+)?(?:' + [...weekdaysMap.keys()].join('|') + ')';
const ordinalDay = weekday + '\\s+(?:the|den)\\s+\\d{1,2}(?:st|nd|rd|th|:[ae])?(?![\\p{L}\\d]|\\s+(?:of\\s+)?' + monthWord + '\\b)';
const tokens = new RegExp('(?<![\\p{L}\\p{N}/])(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|(?:' + monthDay + '|' + dayMonth + ')' + year + '|the day after tomorrow|tomorrow|today|tonight|yesterday|i övermorgon|övermorgon|i morgon|imorgon|idag|i dag|igår|' + ordinalDay + '|' + weekday + ')(?![\\p{L}\\p{N}/])', 'giu');
const normalize = text => text.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
const rangeMark = /^\s*(?:[-–—]|to|through|till|till och med)\s*$/iu;

function dated(y, m, d) {
  const date = [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
  return validDate(date) ? date : '';
}
function resolve(token, reference, contextYear, swedish) {
  const word = normalize(token);
  if (/^\d{4}-/.test(word)) return { date: validDate(word) ? word : '', explicitYear: true };
  const relative = { 'the day after tomorrow': 2, tomorrow: 1, today: 0, tonight: 0, yesterday: -1,
    'i övermorgon': 2, övermorgon: 2, 'i morgon': 1, imorgon: 1, idag: 0, 'i dag': 0, igår: -1 };
  if (Object.hasOwn(relative, word)) return { date: addDays(reference, relative[word]), relative: true };
  // Check both parts of “Friday the 18th” against the issue date of the bulletin.
  const ordinal = /([\p{L}]+) (?:the|den) (\d{1,2})(?::[ae])?$/u.exec(word);
  if (ordinal && weekdaysMap.has(ordinal[1])) {
    const [y,m,d] = reference.split('-').map(Number);
    const number = Number(ordinal[2]), nextMonth = number < d;
    const date = dated(y + Number(nextMonth && m === 12), nextMonth ? m % 12 + 1 : m, number);
    const day = weekdays.findIndex(pair => pair.split(' ').includes(ordinal[1]));
    return {date: date && new Date(date + 'T12:00Z').getUTCDay() === day ? date : '', relative:true};
  }
  const last = word.split(' ').at(-1);
  if (weekdaysMap.has(last)) {
    const prefix = /^(next|nästa)\b/u.test(word) ? 'next ' : '';
    return { date: readDate(prefix + weekdaysMap.get(last), reference, reference, []).date, weekday: true, relative: true };
  }
  let month, day, explicitYear;
  if (word.includes('/')) {
    const [a, b, y] = word.split('/').map(Number);
    if ((y && y < 1000) || (!swedish && a <= 12 && b <= 12 && a !== b)) return { date: '' };
    [month, day] = swedish || a > 12 ? [b, a] : [a, b];
    explicitYear = y;
  } else {
    const [d, y] = word.match(/\d+/g).map(Number);
    const m = word.match(new RegExp(monthWord, 'iu'))[0];
    day = d; month = months.get(m); explicitYear = y;
  }
  const y = explicitYear || contextYear || Number(reference.slice(0, 4));
  let date = dated(y, month, day);
  if (date && !explicitYear && !contextYear && date < reference) date = dated(y + 1, month, day);
  return { date, explicitYear };
}
export function emailDates(source, reference, contextYear, swedish, timezone) {
  let checkZone = false;
  const withClocks = source.replace(/\b(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?(?!\w)/giu, (stamp, date, time, offset) => {
    if (offset && timezone && validDate(date) && Number.isFinite(Date.parse(stamp)))
      return wallKey(stamp, timezone).slice(0, 16).replace('T', ' ');
    if (offset) checkZone = true;
    return date + ' ' + time;
  });
  const expanded = withClocks.replace(shortList, (_, first, second, via, last, month, y) =>
    [...first.matchAll(/\d+/g)].map(m => m[0] + ' ' + month + y + ', ').join('') +
    second + ' ' + month + y + ' ' + via + ' ' + last + ' ' + month + y)
    .replace(shortRange, (_, first, via, second, y) =>
    first + ' ' + second.match(new RegExp(monthWord, 'iu'))[0] + y + ' ' + via + ' ' + second + y)
    .replace(monthRange, (_, first, via, last, y) => first + y + ' ' + via + ' ' + first.split(/[.\s]/)[0] + ' ' + last + y);
  const tokensFound = [...expanded.matchAll(tokens)].map(m => ({ ...resolve(m[0], reference, contextYear, swedish),
    at: m.index, end: m.index + m[0].length }));
  const absolute = tokensFound.some(t => !t.weekday);
  const relevant = tokensFound.filter(t => !(absolute && t.weekday));
  const dates = [...new Set(relevant.map(token => token.date))];
  const between = relevant.length === 2 ? expanded.slice(relevant[0].end, relevant[1].at) : '';
  const betweenAnd = /(?:between|mellan)(?:\s+den)?\s*$/iu.test(expanded.slice(0, relevant[0]?.at));
  const isRange = relevant.length === 2 && (rangeMark.test(between) ||
    /^\s*\d{2}:\d{2}\s*(?:to|till|[-–—])\s*$/iu.test(between) || (betweenAnd && /^\s*(and|och)\s*$/iu.test(between)));
  if (isRange && dates.length === 2 && dates.every(Boolean) && dates[1] < dates[0] && !relevant[1].explicitYear &&
      dates[0].slice(5, 7) === '12' && dates[1].slice(5, 7) === '01')
    dates[1] = dated(Number(dates[0].slice(0, 4)) + 1, 1, Number(dates[1].slice(8)));
  const list = relevant.length > 1 && relevant.slice(1).every((token, i) =>
    /^\s*(?:,?\s*(?:and|och)|,)\s*$/iu.test(expanded.slice(relevant[i].end, token.at)));
  let stripped = expanded;
  for (const token of tokensFound.reverse()) stripped = stripped.slice(0, token.at) + '\u0000' + stripped.slice(token.end);
  return { dates, isRange, list, checkZone, relativeOnly: relevant.length > 0 && relevant.every(t => t.relative), text: stripped };
}
