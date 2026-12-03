import { H, ids, personName } from './ui.js';
import { possibleEvent } from '../shared/schedule.js';

// The same symbols identify narrow calendar slots and their entries in Calendar settings.
const definitions = {
  confirmed: ['Confirmed', '●', 'The event is scheduled to take place.'],
  possible: ['Possible', '?', 'The event is awaiting confirmation.'],
  optional: ['Optional', '◇', 'Choose Going to count this as a commitment.'],
  cancelled: ['Cancelled', '×', 'The event has been called off.'],
  skipped: ['Skipped', '↷', 'This occurrence of a recurring activity is skipped.'],
  clash: ['Clash', '!', 'The same person has overlapping commitments.'],
  'work-overlap': ['Work overlap', 'W', 'A work shift overlaps the event or falls within 30 minutes of it.'],
  going: ['Going', '✓', 'The household marked the person as attending.'],
  maybe: ['Maybe', '~', 'The household marked attendance as undecided.'],
  'not-going': ['Not going', '−', 'The person will miss this event.'],
  mixed: ['Mixed attendance', '±', 'People on this event have different attendance choices.'],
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
export function stateChips(values, cssClass = '') {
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
          H(v.text) +
          '</span></span>',
      )
      .join('') +
    '</span>'
  );
}
export function eventStateLegend() {
  const rows = Object.entries(definitions).map(([key, [, , meaning]]) =>
    '<dt>' + stateChips([state(key)]) + '</dt><dd>' + H(meaning) + '</dd>');
  return '<dl>' + rows.join('') + '</dl>';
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
