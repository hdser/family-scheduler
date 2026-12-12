import { displayDateTime } from './ui.js';

const quantity = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

export function newMailCounts() {
  return {checked:0, added:0, existing:0, unchanged:0, review:0, noItems:0};
}

export function countMailResult(counts, result) {
  counts.checked++;
  if (result.readerUsed && !counts.readers?.includes(result.readerUsed)) counts.readers = [...(counts.readers || []),result.readerUsed];
  for (const key of ['added','existing','unchanged','review','noItems']) counts[key] += result[key] || 0;
}

export function mailExample(action, title, date) {
  return [action + ' · ' + String(title || 'Calendar item').slice(0,160), displayDateTime(date)].filter(Boolean).join(' · ');
}

export function mailReport(title, counts, examples = [], incomplete = false) {
  const {checked, added, existing, review, noItems} = counts;
  const detail = [
    incomplete ? 'Scan interrupted.' : '',
    checked ? 'Checked ' + quantity(checked,'email') + '.' : incomplete ? '' : 'No matching emails in this check.',
    added ? 'Added ' + quantity(added,'calendar item') + '.' : '',
    existing ? quantity(existing,'item') + ' already on the schedule.' : '',
    noItems ? quantity(noItems,'email') + ' with no schedule items found.' : '',
    review ? quantity(review,'notice') + ' to review.' : '',
    counts.readers?.length ? 'Read with ' + counts.readers.join(', ') + '.' : '',
  ].filter(Boolean).join(' ');
  return {at:Date.now(),count:1,lines:[{title,detail,examples, ...(review ? {reviewMail:true} : {})}]};
}

export function googleReport(results, incomplete) {
  const detail = results.map(r => (r.type === 'work' ? 'Work' : 'Family') + ' · ' +
    r.added + ' added, ' + r.updated + ' updated, ' + r.removed + ' removed' +
    (r.board ? ', ' + r.board + ' already on the artifact calendar' : '') + '.').join(' ');
  return {at:Date.now(),count:1,lines:[{title:'Google Calendar sync',
    detail:[incomplete ? 'Sync interrupted. Open Google Calendar sync for details.' : '',detail].filter(Boolean).join(' '),
    examples:results.flatMap(r => r.examples)}]};
}
