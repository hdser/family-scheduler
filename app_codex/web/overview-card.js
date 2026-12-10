import { calendarFeedRows, instant } from '../shared/schedule.js';
import { isSchoolNotice, schoolTransport } from './calendar.js';
import { displayDateTime, displayTime, H, personName } from './ui.js';

export function isFeaturedActivity(row) {
  return !row.allDay && (row.kind !== 'school' || isSchoolNotice(row)) && row.kind !== 'work' &&
    (row.collection === 'events' || row.collection === 'routine');
}

// Use practical meeting times for both overlaps and short hand-offs in the family day.
export function overviewActivities(rows, featured, local, zone) {
  if (!featured) return [];
  if (featured.allDay) return [featured];
  const start = +instant(featured.practical,zone);
  const nearby = 30 * 60000;
  const latest = +instant(featured.end,zone) + nearby;
  return rows.filter(row => {
    if (row.date !== featured.date || !row.eligible || row.allDay || row.end <= local) return false;
    // A long shift or school day already underway is context for an upcoming activity.
    const begins = +instant(row.practical,zone);
    if (isFeaturedActivity(featured) && row.collection === 'timetable' && Math.abs(begins - start) > nearby) return false;
    return row.end >= featured.practical && begins <= latest;
  });
}

// Keep custom colors recognizable while giving white text a contrast of at least 4.5:1.
export function cardColor(color) {
  if (!/^#[a-f0-9]{6}$/i.test(color || '')) return '#39485e';
  const rgb = color.slice(1).match(/../g).map(channel => parseInt(channel,16));
  const weights = [0.2126,0.7152,0.0722];
  const luminance = () => rgb.reduce((sum, byte, i) => {
    const channel = byte / 255;
    return sum + weights[i] * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  },0);
  while (luminance() > 0.17) rgb.forEach((value,i) => { rgb[i] = Math.floor(value * 0.94); });
  return '#' + rgb.map(value => value.toString(16).padStart(2,'0')).join('');
}

export function countdown(target, now, zone, ongoing) {
  const minutes = Math.max(1,Math.ceil((instant(target,zone).getTime() - new Date(now).getTime()) / 60000));
  const hours = Math.floor(minutes / 60), remainder = minutes % 60;
  const duration = hours >= 48 ? Math.round(hours / 24) + ' days' : hours >= 3 ? Math.round(minutes / 60) + ' h'
    : hours ? hours + ' h' + (remainder ? ' ' + remainder + ' min' : '') : minutes + ' min';
  return ongoing ? duration + ' left' : 'in ' + duration;
}

function usualBus(rows, person) {
  const days = new Map(), counts = new Map();
  for (const bus of rows) {
    if (!bus.personIds.includes(person)) continue;
    const weekday = new Date(bus.date + 'T12:00Z').getUTCDay();
    if (!weekday || weekday === 6 || days.has(bus.date)) continue;
    const time = bus.start.slice(11,16);
    days.set(bus.date,time);
    counts.set(time,(counts.get(time) || 0) + 1);
  }
  const ranked = [...counts].sort((a,b) => b[1] - a[1]);
  return ranked[0]?.[1] >= 2 && ranked[0][1] > (ranked[1]?.[1] || 0) ? ranked[0][0] : null;
}

export function cardContext(s, featured, person, local, weekRows) {
  const day = weekRows.filter(row => row.date === featured.date), hints = new Map();
  const add = (kind,text) => hints.set(text,kind);
  if (featured.date === local.slice(0,10)) {
    for (const lesson of day) {
      if (lesson.collection !== 'timetable' || lesson.kind !== 'school' || !lesson.eligible ||
          !lesson.notes || schoolTransport.test(lesson.title.trim()) || lesson.end <= local ||
          lesson.occurrenceId === featured.occurrenceId) continue;
      for (const id of lesson.personIds) {
        if (person === 'all' || person === id)
          add('packing',personName(s,id) + ' · ' + lesson.title + ' · ' + lesson.notes);
      }
    }
    const buses = weekRows.filter(row => row.collection === 'timetable' && row.kind === 'school' && row.eligible &&
      /\b(?:bus|buss(?:en)?|skolbuss(?:en)?)\b/iu.test(row.title) && /\b(?:home|hem|hemresa)\b/iu.test(row.title));
    for (const bus of buses.filter(row => row.date === featured.date && row.practical >= local && row.occurrenceId !== featured.occurrenceId)) {
      for (const id of bus.personIds) {
        if (person !== 'all' && person !== id) continue;
        const usual = usualBus(buses,id);
        if (usual && bus.start.slice(11,16) !== usual)
          add('bus',personName(s,id) + ' · Bus home ' + displayTime(bus.start));
      }
    }
  }
  for (const row of day) {
    if (row.yieldedToOccurrenceId === featured.occurrenceId) add('skipped',row.title + ' skipped');
  }
  const workShown = new Set();
  for (const id of featured.workOverlap || []) {
    const blocks = calendarFeedRows(day, {type: 'work', personId: id});
    for (const shift of blocks.filter(row => row.start < featured.end && featured.practical < row.end)) {
      workShown.add(id);
      if (shift.end <= local) continue;
      const end = shift.end.slice(0,10) === featured.date ? displayTime(shift.end) : displayDateTime(shift.end);
      const hours = shift.start <= local ? 'At work until ' + end : 'Work ' + displayTime(shift.start) + '–' + end;
      add('work',personName(s,id) + ' · ' + hours);
    }
  }
  return {hints, remainingWork:(featured.workOverlap || []).filter(id => !workShown.has(id))};
}

export function overviewHints(hints) {
  const html = [...hints].map(([text,kind]) => '<span class="hero-hint hint-' + kind + '">' + H(text) + '</span>').join('');
  return html ? '<div class="hero-hints">' + html + '</div>' : '';
}
