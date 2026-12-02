import { H, ids, personName } from './ui.js';
import { possibleEvent } from '../shared/schedule.js';

// The glyphs also identify very short appointments and narrow week columns. The grid provides a text key.
const definitions = {
  cancelled: ['Cancelled', '×'],
  clash: ['Clash', '!'],
  possible: ['Possible', '?'],
  skipped: ['Skipped', '↷'],
  going: ['Going', '✓'],
  maybe: ['Maybe', '~'],
  'not-going': ['Not going', '−'],
  confirmed: ['Confirmed', '●'],
  optional: ['Optional', '◇'],
  mixed: ['Mixed attendance', '±'],
  'work-overlap': ['Work overlap', 'W'],
};
const attendanceStates = { going: 'going', maybe: 'maybe', not: 'not-going' };
function attendanceState(row, person) {
  const people = person === 'all' ? ids(row) : [person];
  const choices = new Set(
    people.map((id) => {
      const answer = row.attendBy?.[id];
      return attendanceStates[(typeof answer === 'string' ? answer : answer?.v) || row.attend] || '';
    }),
  );
  if (choices.size > 1) return 'mixed';
  return [...choices][0];
}
function state(key, detail = '') {
  const [name, mark] = definitions[key];
  return { key, name, mark, text: detail ? name + ' · ' + detail : name };
}
export function eventStates(s, row, person = 'all') {
  if (row.status === 'cancelled' || row.status === 'skipped') return [state(row.status)];
  if (row.status === 'declined') return [state('not-going')];
  const values = [];
  if (row.clashes?.length) values.push(state('clash'));
  if (possibleEvent(row)) values.push(state('possible'));
  else if (row.status === 'confirmed' && (row.kind === 'match' || row.statusByHand || row.wasPossible))
    values.push(state('confirmed'));
  if (row.workOverlap?.length)
    values.push(state('work-overlap', row.workOverlap.map((id) => personName(s, id)).join(' & ')));
  const attendance = attendanceState(row, person);
  if (attendance) values.push(state(attendance));
  if (row.optional) values.push(state('optional'));
  return values;
}
export function stateMark(value) {
  return '<span class="state-mark" aria-hidden="true">' + H(value.mark) + '</span>';
}
export function stateChips(values, cssClass = '', key = false) {
  if (!values.length) return '';
  return (
    '<span class="event-states ' +
    cssClass +
    '">' +
    values
      .map(
        (v) =>
          '<span class="event-state" data-event-state="' +
          v.key +
          '">' +
          stateMark(v) +
          '<span class="state-word">' +
          H(key ? v.name : v.text) +
          '</span></span>',
      )
      .join('') +
    '</span>'
  );
}
export function compactState(values) {
  if (!values.length) return '';
  const first = values[0];
  return (
    '<span class="grid-state-mark" aria-hidden="true" data-event-state="' +
    first.key +
    '">' +
    H(first.mark) +
    '</span>'
  );
}
