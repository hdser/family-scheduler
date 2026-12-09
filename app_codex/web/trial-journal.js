import { instant, wallKey } from '../shared/schedule.js';
import { H, btn, field, isOwner, rowButton, section, selectField, submit } from './ui.js';
import { personalModels } from './import-reader.js';
import { saveFile } from './file-export.js';

const outcomes = ['Unobserved','Added','Updated','Cancelled','Already on schedule','Sent to review','Ignored','Missed','Duplicate','Incorrect change'];
const choices = {
  source:['Direct email','Family forward','Shared image','Fixture list','Manual input'],
  eligibility:['Unknown','Both systems','Artifact only','KinDay only','Neither system'],
  expected:['Unknown','Add','Update','Cancel','Review','Ignore','Already on schedule'],
  artifact:outcomes, kinday:outcomes,
  reader:['Unknown','Device rules',...Object.values(personalModels).flat().map(([id]) => id),'Other Claude model','Other OpenAI model'],
  connection:['Unknown','Open and connected','Closed devices','Offline','Reconnect needed','Allowance reached'],
};
const labels = {source:'Notice source',eligibility:'Eligible to process',expected:'Expected action',artifact:'Artifact outcome',
  kinday:'KinDay outcome',reader:'KinDay reader',connection:'Connection at receipt'};
const times = {received:'Notice received',check:'First eligible KinDay check',board:'First seen in the artifact',
  app:'First seen in KinDay',phone:'Seen on second phone',google:'Seen in Google Calendar'};

export function readTrialEntry(form,zone) {
  const row = {zone};
  for (const [k,allowed] of Object.entries(choices)) {
    const value = form.get(k);
    if (!allowed.includes(value)) throw Error('Choose a value for ' + labels[k] + '.');
    row[k] = value;
  }
  for (const [k,label] of Object.entries(times)) {
    const wall = form.get(k);
    if (!wall) continue;
    if (typeof wall !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(wall))
      throw Error('Enter a date and time for ' + label + '.');
    const time = instant(wall,zone).getTime();
    if (wallKey(time,zone).slice(0,16) !== wall) throw Error(label + ' does not exist in this time zone.');
    if (row.received != null && time < row.received) throw Error(label + ' is earlier than the notice.');
    row[k] = time;
  }
  for (const k of ['minutes','duplicates']) {
    const value = form.get(k);
    if (value === '' || value == null) continue;
    if (!/^\d{1,5}$/.test(value)) throw Error('Use whole numbers for minutes and duplicates.');
    row[k] = Number(value);
  }
  return row;
}

export function changeTrialEntry(journal, previous, fields) {
  if (!previous) return {next:journal.next+1,rows:[...journal.rows,{...fields,number:journal.next,version:1}]};
  const found = journal.rows.find(row => row.number === previous.number);
  if (!found || found.version !== previous.version) throw Error('This notice changed in another tab. Open the journal again.');
  const rows = fields ? journal.rows.map(row => row === found ? {...fields,number:row.number,version:row.version+1} : row)
    : journal.rows.filter(row => row !== found);
  return {...journal,rows};
}

export function trialJournalView(s,m) {
  if (!isOwner(s) || s.household?.id !== m.household) return ['Trial journal','<p>Open the journal as the household owner.</p>'];
  if ((m.name === 'trial-entry' && !m.parent) || (m.name === 'trial-journal' && !m.journal))
    return ['Trial journal',btn('Reopen trial journal','trial-journal')];
  if (m.deletePending) return ['Delete notice ' + m.row.number + '?',
    '<p>This removes the observation from this device’s trial journal.</p>' +
    btn('Keep notice','trial-keep') + btn('Delete notice','trial-remove',{cls:'button danger'})];
  if (m.name === 'trial-entry') {
    const row = m.row || {}, zone = row.zone || s.household.timezone;
    const select = k => selectField(labels[k],k,choices[k].map(text =>
      '<option' + (text === row[k] ? ' selected' : '') + '>' + H(text) + '</option>').join(''));
    const time = k => field(times[k],k,{type:'datetime-local',
      value:row[k] != null ? wallKey(row[k],zone).slice(0,16) : ''});
    return [row.number ? 'Notice ' + row.number : 'Record a notice','<form data-form="trial-entry">' +
      time('received') + '<p>Times use ' + H(zone) + '. Leave unknown times blank.</p>' + select('source') + select('eligibility') + select('expected') +
      section('What happened',select('artifact') + select('kinday') + select('reader') + select('connection')) +
      section('Timing and effort (optional)',Object.keys(times).slice(1).map(time).join('') +
        field('Parent minutes','minutes',{type:'number',value:row.minutes ?? '',attrs:'min="0" max="99999"'}) +
        field('Duplicates observed','duplicates',{type:'number',value:row.duplicates ?? '',attrs:'min="0" max="99999"'})) +
      submit('Save notice') + '</form>' + (row.number ? btn('Delete this notice','trial-delete') : '')];
  }
  const rows = m.journal.rows, page = Math.max(0,Math.min(m.page || 0,Math.ceil(rows.length/10)-1));
  const recent = rows.slice().reverse().slice(page*10,(page+1)*10);
  return ['Trial journal','<p>Record how the artifact and KinDay handled each notice. This journal stays on this device. Each notice gets a number.</p>' +
    btn('Record a notice','trial-new',{cls:'button primary'}) +
    (rows.length ? section('Recorded notices',recent.map(r =>
      rowButton('Notice ' + r.number + ' · ' + r.source,'Artifact · ' + r.artifact + ' / KinDay · ' + r.kinday,
        'trial-edit',String(r.number),'calendar')).join('')) +
      (rows.length > 10 ? '<div class="actions">' + btn('Previous','trial-page',{value:String(page-1),disabled:page===0}) +
        btn('Next','trial-page',{value:String(page+1),disabled:(page+1)*10>=rows.length}) + '</div>' : '') +
      btn('Export journal','trial-export') + '<p>The file contains your observations and times. It excludes names, email text and calendar entries.</p>' : '')];
}

export async function saveTrialEntry({store,s,m,back,notify},form) {
  if (!isOwner(s) || s.household?.id !== m.household || m.name !== 'trial-entry') throw Error('Open the trial household again.');
  const fields = readTrialEntry(new FormData(form),m.row?.zone || s.household.timezone);
  m.parent.journal = await store.trialJournal(m.household,j => changeTrialEntry(j,m.row,fields));
  back(); notify('Notice saved on this device.');
}

export async function downloadTrialJournal(journal) {
  const rows = journal.rows.map(({version,...row}) => {
    const result = {...row};
    for (const key of Object.keys(times)) if (row[key] != null) result[key] = new Date(row[key]).toISOString();
    return result;
  });
  return saveFile(new Blob([JSON.stringify({format:'kinday-trial-journal',version:1,rows},null,2)],
    {type:'application/json'}),'kinday-trial-journal.json');
}
