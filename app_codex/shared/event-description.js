import { addDays } from './schedule.js';
import { boundary, readDate, readWeeklyDates, remainingRepeatIssue } from './description-dates.js';
import { emailDates } from './email-dates.js';
export { hasRepeatPattern } from './description-dates.js';

const spokenHours = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const spokenHour = new RegExp('^(?:' + spokenHours.join('|') + ')', 'i');
const clock = '(?:noon|midnight|(?:\\d{1,2}|' + spokenHours.join('|') + ')(?::\\d{2})?(?:\\s*[ap]\\.?m\\.?)?)';
const range = new RegExp('\\b(?:(?:from|between|at)\\s+)?(' + clock + ')\\s*(?:[-–—]|to\\b|until\\b|till\\b|and\\b)\\s*(' + clock + ')(?![\\p{L}\\d]|:\\d)', 'giu');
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
  let text = input.replace(range, (raw, a, b, offset, source) => {
    if (/\band\b/i.test(raw) && !/^(?:between|from)\b/i.test(raw)) {
      needsReview.push('Choose which time belongs to this event.');
      return boundary;
    }
    // Leave bare numbers used for non-time ranges in the event title ("ages 5–8").
    if (/^\d{1,2}\s*(?:[-–—]|and)\s*\d{1,2}$/i.test(raw) &&
      ((Number(a) <= 12 && Number(b) <= 12) || /\b(?:age[s]?|years?|groups?|sizes?)\s*$/i.test(source.slice(0, offset)))) {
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

function eventKind(title) {
  if (/\b(?:party|birthday|picnic|playdate)\b/i.test(title)) return 'social';
  if (/\b(?:work|shift)\b/i.test(title)) return 'work';
  if (/\b(?:tournament|championship)\b|\bcup$/i.test(title)) return 'tournament';
  const sport = /\b(?:handball|football|soccer|basketball|volleyball|hockey|floorball|baseball|softball|tennis|badminton|rugby|swimming|gymnastics|athletics)\b/i.test(title);
  const otherActivity = /\b(?:board games?|chess|music|choir|piano|guitar|violin|band|orchestra|theater|theatre|spelling|language)\b/i.test(title);
  if ((sport || !otherActivity) && /\b(?:match|game)\b/i.test(title)) return 'match';
  if (sport || (!otherActivity && /\b(?:practice|training)\b/i.test(title))) return 'training';
  return /\bschool\b/i.test(title) ? 'school' : 'other';
}

const holidayName = /(?<![\p{L}\p{N}])(?:(?:school\s+)?(christmas|winter|spring|easter|summer|autumn|fall)(?:\s+school)?\s+(?:break|brrak|holidays?)|school\s+(break|holidays?)|(jullov|sportlov|vinterlov|påsklov|sommarlov|höstlov|läslov|skollov)(?:et)?|no school|school (?:is |will be )?closed)(?![\p{L}\p{N}])/iu;
// Once the dates, holiday and children have been read, the remaining words must
// describe a closure. "Training during Christmas break" is still a training.
const holidayGrammar = new Set(('please add schedule the a an there it is are will be school out closed for our ' +
  'child children kids both all has have their from between to and or on through inclusive starts starting ends ending ' +
  'det är har barnen båda alla skolan stängd stängt från mellan till och eller med den för på hela gäller').split(' '));
const capitalized = text => text[0].toUpperCase() + text.slice(1).toLowerCase();

export function parseSchoolHoliday(description, { today, people = [] }) {
  const input = description.trim().normalize('NFC').replace(/\s+/gu, ' ');
  const name = input.match(holidayName);
  if (!name) return null;
  let label = 'School closed';
  if (name[1]) label = capitalized(name[1]) + ' break';
  if (name[2]) label = /^break$/iu.test(name[2]) ? 'School break' : 'School holiday';
  if (name[3]) label = capitalized(name[3]);
  const source = input.replace(holidayName, ' ').replace(/\bfr\.o\.m\.?/giu, 'från ').replace(/\bt\.o\.m\.?/giu, 'till ')
    .replace(/\b(?:ro|until|thru)\b/giu, 'to')
    .replace(/\btill och med\b/giu, 'till').replace(/\b(?:den|the)\s+(?=\d)/giu, '');
  const swedish = Boolean(name[3]) || /\b(?:från|till|och|för)\b/iu.test(source);
  const years = source.match(/\b(?:19|20)\d{2}\b/gu) || [];
  const year = years.length === 1 ? Number(years[0]) : Number(today.slice(0, 4));
  const parsed = emailDates(source, today, year, swedish);
  const personIssues = [];
  const participants = readPeople(parsed.text, people, personIssues);
  const children = people.filter(p => ['kid', 'child'].includes(p.kind));
  const who = participants.personIds.filter(id => children.some(p => p.id === id));
  let unresolvedChildren = Boolean(personIssues.length || who.length !== participants.personIds.length);
  // Keep a named but unknown child in review, without treating a different
  // activity ("training for Christmas break") as school time off.
  const grammar = participants.text.replace(/\b(for|för|and|och)\s+(\p{Lu}[\p{L}'’-]*)\b/gu, (phrase, prefix, word) => {
    if (holidayGrammar.has(word.toLowerCase())) return phrase;
    unresolvedChildren = true;
    return prefix;
  });
  if ([...grammar.matchAll(/[\p{L}\p{N}]+/gu)].some(([word]) => !holidayGrammar.has(word.toLowerCase()))) return null;

  let [from = '', to = ''] = parsed.dates;
  const needsReview = [];
  if (parsed.isRange) {
    if (parsed.dates.length === 1) to = from;
    // With only the end year written, December belongs to the previous year.
    if (from && to && from > to && years.length === 1 && from.slice(5, 7) === '12' && to.slice(5, 7) === '01')
      from = (year - 1) + from.slice(4);
    if (from && to && !years.length && !parsed.relativeOnly) {
      // Keep the current school break when the description is entered mid-break.
      if (from > today && from.slice(5, 7) === '12' && to.slice(5, 7) === '01') {
        const previous = emailDates(source, today, year - 1, swedish).dates;
        if (previous[0] <= today && today <= previous[1]) [from, to] = previous;
      } else if (to < today && from <= to) [from, to] = emailDates(source, today, year + 1, swedish).dates;
    }
    if (to && from && to < from) to = '';
  } else if (parsed.dates.length === 1 && !parsed.list) {
    if (!years.length && !parsed.relativeOnly) [from] = emailDates(source, today, undefined, swedish).dates;
    if (/\b(?:to|through|till|ends|ending)\s*\u0000/iu.test(parsed.text)) { to = from; from = ''; }
    else if (!/\b(?:from|från|starting|starts|between|mellan)\b/iu.test(parsed.text)) to = from;
  } else { from = ''; to = ''; }
  if (!from || !to) needsReview.push('Choose the first and last day of the school break.');
  if (unresolvedChildren) needsReview.push('Choose the children this school break applies to.');
  return { schoolHoliday: { label, from, to, who }, needsReview, ...(unresolvedChildren ? { unresolvedChildren } : {}) };
}

export function parseEventDescription(description, { today, selectedDate = today, people = [] }) {
  const input = description.trim().normalize('NFC').replace(/\s+/gu, ' ');
  const needsReview = [];
  const day = readWeeklyDates(input, today) || readDate(input, today, selectedDate, needsReview);
  const times = readTimes(day.text, day.date, needsReview);
  const recurrenceIssue = day.recurrenceIssue || (day.recurrence && (
    needsReview.includes('Choose which time belongs to this event.')
      ? 'Describe one repeating time slot per series.' : remainingRepeatIssue(times.text)));
  if (recurrenceIssue) needsReview.push(recurrenceIssue);
  if (day.recurrence && !times.start.includes('T') && !needsReview.length)
    needsReview.push('Choose a start time for this weekly activity.');
  // A labelled club is independent of the venue. Requiring a label keeps
  // activity names such as "book club" and "chess club" intact.
  let clubName = '';
  let text = times.text.replace(/(?:,\s*club\s*:?\s+|\b(?:with|for)\s+(?:the\s+)?club\s+|\bclub\s*[:=]\s*)([^,;!?\u0000]+?)(?=\s+\b(?:for|at|in|with)\b|[,;!?\u0000]|$)/iu, (_, name) => {
    clubName = name.trim().replace(/\.$/, '');
    return boundary;
  });
  let place = '';
  text = text.replace(/\b(?:at|in)\s+([^\u0000!?;]+?)(?=\s+\b(?:for|with)\b|[\u0000!?;]|$)/iu, (_, venue) => {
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
  return { title: title.charAt(0).toUpperCase() + title.slice(1), start: times.start, end: times.end,
    place, personIds: participants.personIds, kind: eventKind(title), needsReview: [...new Set(needsReview)],
    ...(clubName ? { clubName } : {}), ...(day.recurrence && !recurrenceIssue ? { recurrence: day.recurrence } : {}),
    ...(recurrenceIssue ? { recurrenceIssue } : {}),
    ...(recurrenceIssue || (needsReview.length && input.toLowerCase() !== title.toLowerCase()) ? { notes: input } : {}) };
}
