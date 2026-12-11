import { addDays, persons } from './schedule.js';
import { validDate } from './records.js';

const words = text => String(text || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').match(/[\p{L}\d]+/gu) || [];
const endings = /\b(?:last (?:one|week of|(?:\w+ )?(?:session|lesson|practice|class|training))|final (?:one|session|lesson|practice|class)|(?:ended|finished|ending|ends|finish(?:es)?) (?:this|last|next|on|after|in)|(?:end|stop|finish|cancel) (?:the |their |my )?(?:weekly|recurring|series)|stop repeating|no more|sista (?:gangen|passet|traningen|lektionen)|slutade|slutar)\b/u;
export function asksToEndSeries(text) {
  const clean = words(text).join(' ');
  if (/\b(?:not|never|isn t|wasn t|hasn t|haven t|didn t|inte)\s+(?:the |their |yet )?(?:last|final|ended|finished|slut|sista)\b/u.test(clean)) return false;
  return endings.test(clean) && !/\b(?:add|create|starts?|starting|begins?|lagg till|borjar)\b/u.test(clean) &&
    !/\b(?:event|party|match|meeting|shift) (?:ends|ended|finishes) (?:on|at)\b/u.test(clean);
}
const generic = new Set(words('for and are our have has only one all after until other from was his her their och for att ska som den the this that end ended ends class classes weekly session sessions training lesson lessons activity activities event events update schedule school work with last this next den som sista slutar till'));
function activityTokens(text) {
  return words(text).filter(w => w.length >= 3 && !generic.has(w)).map(w =>
    /^(?:swim|simning|simskol|simtran|crawl)/.test(w) ? 'swim' : w.replace(/(?:ing|s)$/u,''));
}
const weekDays = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
const weekdaysSv = ['mandag','tisdag','onsdag','torsdag','fredag','lordag','sondag'];
export function lastWeeklyDate(date,day) {
  const weekday = new Date(date+'T12:00Z').getUTCDay() || 7;
  return addDays(date,-((weekday-day+7)%7));
}
function cutoffInClause(clause,today) {
  const normalized = words(clause).join(' ');
  const iso = clause.match(/\b\d{4}-\d\d-\d\d\b/g);
  if (iso?.length === 1 && validDate(iso[0])) return iso[0];
  const monday = lastWeeklyDate(today,1);
  const dayWords = words(clause);
  const days = weekDays.map((en,i) => dayWords.includes(en) || dayWords.includes(weekdaysSv[i]));
  if (days.filter(Boolean).length === 1) {
    const shift = /\b(?:next|nasta)\b/u.test(normalized) ? 7 : /\b(?:last week|forra veckan)\b/u.test(normalized) ? -7 : 0;
    return addDays(monday,days.indexOf(true)+shift);
  }
  if (/\b(?:this week|denna vecka|den har veckan)\b/u.test(normalized))
    return /\b(?:ended|finished|slutade)\b/u.test(normalized) ? today : addDays(monday,6);
  if (/\b(?:last week|forra veckan)\b/u.test(normalized)) return addDays(monday,-1);
  return '';
}
export function endingCandidates(s,text,today) {
  const tokens = new Set(activityTokens(text));
  const names = new Set(words(text));
  const named = s.people.filter(p=>names.has(words(p.name)[0]));
  const clauses = text.split(/\s+(?:and|but|och|men)\s+|[.!?;\n]/iu).filter(Boolean);
  return ['routine','timetable'].flatMap(collection => (s[collection] || []).flatMap(row => {
    if (row.date || !Number.isInteger(row.day) || row.day < 1 || row.day > 7 || row.hidden) return [];
    const people = persons(row), profiles = s.people.filter(p=>people.includes(p.id));
    if (named.length && (!people.length || !people.every(id=>named.some(p=>p.id === id)))) return [];
    const club = (s.clubs || []).find(c=>c.id === row.club);
    const relevant = activityTokens([row.label,row.kind,club?.name || row.club,club?.sport].join(' ')).some(w=>tokens.has(w));
    const clausesFor = named.length ? clauses.filter(clause=>profiles.some(p=>words(clause).includes(words(p.name)[0]))) : clauses;
    const dates = [...new Set(clausesFor.map(clause=>cutoffInClause(clause,today)).filter(Boolean))];
    return [{collection,id:row.id,label:row.label,people,day:row.day,start:row.start,from:row.from || '',to:row.to || '',
      names:profiles.map(p=>p.name.split(/\s+/)[0]),club:club?.name || '',sport:club?.sport || '',relevant,
      cutoff:dates.length === 1 ? dates[0] : '',
      explicitLastDay:clausesFor.some(clause=>/\b(?:last (?:one|(?:\w+ )?(?:session|lesson|practice|class))|final session|sista passet)\b/u.test(words(clause).join(' ')) &&
        words(clause).some(w=>weekDays.includes(w) || weekdaysSv.includes(w)))}];
  }));
}
export function finalSession(candidate,cutoff) {
  if (!validDate(cutoff)) return '';
  const day = lastWeeklyDate(cutoff,candidate.day);
  return candidate.from && day < candidate.from ? '' : day;
}
export function endingEdit(current, original, to) {
  if (!current || current.date || current.day !== original.day || current.label !== original.label ||
      JSON.stringify([...persons(current)].sort()) !== JSON.stringify([...original.people].sort()) ||
      (current.from || '') !== original.from || !to || finalSession(original,to) !== to ||
      (original.to && to > original.to)) throw Error('This series or its dates changed. Open the request again.');
  if (current.to === to) return current;
  if ((current.to || '') !== original.to) throw Error('Its last session changed on another device. Review the current dates.');
  return {...current,to,revision:(current.revision || 0)+1,updatedAt:new Date().toISOString()};
}
