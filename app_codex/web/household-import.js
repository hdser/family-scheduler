import { compareScheduleExport, previewHouseholdImport, readCalendarSchedule, scheduleExport } from '../shared/household-import.js';
import { readFixtureFile } from '../shared/fixture-source.js';
import { decodeImport, exportLogoPack, importLogoRows, previewLogoImport } from './club-symbols.js';
import { saveFile } from './file-export.js';
import { H, btn, displayDateTime, displayTime, isOwner, rowButton, section, submit } from './ui.js';
import { googleCalendarLink } from './calendar-connections-ui.js';
import { canUseFamilyGmail } from './gmail-forwarding-ui.js';

const names = {
  people: ['person', 'people'], clubs: ['club', 'clubs'], events: ['event', 'events'],
  routine: ['weekly activity', 'weekly activities'], timetable: ['timetable slot', 'timetable slots'],
  breaks: ['break', 'breaks'], todos: ['to-do', 'to-dos'], teamSymbols: ['team crest', 'team crests'],
};
const boardExportRequest = 'Add a “Download full schedule (.json)” button to this same artifact. When I tap it, read its live database and save a private Family Team Sheet version 1 JSON file on my device. Include family profiles, clubs, available logos, events and attendance, weekly practices and exceptions, school and work timetables, breaks, and open and completed to-dos. Keep the original record IDs. Use format "family-team-sheet", version 1, family, records and logos. Keep the schedule and sharing settings as they are.';
const quantity = (n, singular, plural) => n + ' ' + (n === 1 ? singular : plural);
const scopeOf = s => JSON.stringify([s.mode, s.user?.uid, s.household?.id]);
function checkDestination(s, scope) {
  if (!s.household || !isOwner(s) || scopeOf(s) !== scope)
    throw Error('Open the destination household as its owner and choose the file again.');
}
function notes(lines) {
  return lines.length ? '<ul>' + lines.map(line => '<li>' + H(line) + '</li>').join('') + '</ul>' : '';
}
function skipped(existing, conflicts) {
  return [
    existing && quantity(existing, 'item already exists.', 'items already exist.'),
    conflicts && quantity(conflicts, 'item has the same ID with different details and will be skipped.',
      'items have the same ID with different details and will be skipped.'),
  ].filter(Boolean);
}
function itemPreview({ collection, fields: f }) {
  const label = f.title || f.name || f.label || f.subject || names[collection][0];
  if (collection === 'clubs' || collection === 'people')
    return [label, f.sport || f.team || f.kind].filter(Boolean).join(' · ');
  const weekday = Number.isInteger(f.day) && ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][f.day % 7];
  const date = f.date || f.due || f.from;
  const start = f.start && displayDateTime(f.start);
  const end = f.to ? displayDateTime(f.to) : displayTime(f.end);
  return [label, weekday, date && displayDateTime(date), start, end && 'until ' + end].filter(Boolean).join(' · ');
}
function importWarnings(lines) {
  if (!lines.length) return '';
  return section('Check before importing', notes(lines.slice(0, 3)) + (lines.length > 3
    ? '<section class="form-section"><h3>' + quantity(lines.length - 3, 'more note', 'more notes') + '</h3>' + notes(lines.slice(3)) + '</section>' : ''));
}
function comparisonView(s, m) {
  const title = 'Compare schedules';
  if (!m.report || m.scope !== scopeOf(s)) return [title,
    '<form data-form="compare-schedule"><label class="field">Board or KinDay export<input type="file" name="file" accept=".json,application/json" required></label>' +
    '<p>Choose the latest JSON export to compare it with ' + H(s.household.name) + '. This check runs on your device and changes neither schedule.</p>' +
    submit('Compare schedules') + '</form>'];
  const r = m.report, pageSize = 10;
  const entries = [
    ...r.changed.map(row => ({...row, label:'Different details', record:row.family})),
    ...r.fileOnly.map(row => ({...row, label:'Only in export', record:row.row})),
    ...r.familyOnly.map(row => ({...row, label:'Only in KinDay', record:row.row})),
  ];
  const pages = Math.ceil(entries.length / pageSize), page = Math.min(m.page || 0, Math.max(0, pages - 1));
  const labels = {meet:'Meeting time',start:'Start',end:'End',club:'Club',personIds:'People',attendBy:'Attendance by person',
    rsvpBy:'Reply deadline',done:'Completed',games:'Game programme',cancelsRoutine:'Cancelled practice',overrideRoutine:'Practice choice'};
  function show(field, value) {
    if (value == null || value === '') return '—';
    if (field === 'club') return s.clubs?.find(c => c.id === value)?.name || value;
    if (field === 'personIds') return value.map(id => s.people?.find(p => p.id === id)?.name || id).join(', ') || 'Everyone';
    if (field === 'attendBy') return Object.entries(value).map(([id,answer]) =>
      (s.people?.find(p => p.id === id)?.name || id) + ' · ' + (answer === 'not' ? 'Not going' : answer)).join(', ') || '—';
    if (field === 'games') return value.map(game => [game.time, [game.home,game.away].filter(Boolean).join(' vs '), game.place]
      .filter(Boolean).join(' · ')).join(' / ') || '—';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  const results = entries.slice(page * pageSize,(page + 1) * pageSize).map(item =>
    section(itemPreview({collection:item.group,fields:item.record}), '<p>' + H(item.label) + ' · ' + H(names[item.group][0]) + '</p>' +
      (item.fields || []).map(k => '<p><strong>' + H(labels[k] || k) + '</strong><br>Export · ' + H(show(k,item.file[k])) +
        '<br>KinDay · ' + H(show(k,item.family[k])) + '</p>').join(''))).join('');
  return [title, '<p><strong>' + H(m.filename) + '</strong> compared with <strong>' + H(s.household.name) + '</strong>.</p>' +
    notes([r.matched + ' identical', r.changed.length + ' with different details', r.fileOnly.length + ' only in export',
      r.familyOnly.length + ' only in KinDay']) + notes(r.warnings) + results +
    (pages > 1 ? '<div class="actions">' + btn('Previous', 'compare-page', {value:String(page-1),disabled:page===0}) +
      '<span>' + (page + 1) + ' / ' + pages + '</span>' + btn('Next', 'compare-page', {value:String(page+1),disabled:page+1===pages}) + '</div>' : '') +
    btn('Choose another export','back')];
}
export function householdImportView(s, m) {
  if (!isOwner(s)) return ['Import schedule or logos', '<p>The household owner can import a schedule.</p>'];
  if (m.name === 'schedule-compare' || m.name === 'comparison-result') return comparisonView(s,m);
  if (m.name === 'import-complete') {
    const r = m.result;
    return ['Import complete', '<p>Saved to <strong>' + H(s.household.name) + '</strong>.</p>' + notes([
      quantity(r.added, 'schedule item added.', 'schedule items added.'),
      r.assigned && quantity(r.assigned, 'existing club received a logo.', 'existing clubs received logos.'),
      r.existing && quantity(r.existing, 'item already existed.', 'items already existed.'),
      r.conflicts && quantity(r.conflicts, 'conflicting item skipped.', 'conflicting items skipped.'),
      r.logos && quantity(r.logos.added, 'logo added to this device’s library.', 'logos added to this device’s library.'),
      r.logos?.updated && quantity(r.logos.updated, 'logo gained club names.', 'logos gained club names.'),
    ].filter(Boolean)) + (canUseFamilyGmail(s) ? rowButton('Email forwarding','Connect the inbox this family uses.','forwarding','','mail') : '') +
      googleCalendarLink(s) + btn('Done', 'close', { cls: 'button primary' })];
  }
  if (m.name === 'review-schedule-import') {
    const p = m.plan;
    const changes = Object.entries(names).flatMap(([key, labels]) =>
      p.counts[key] ? [quantity(p.counts[key], ...labels)] : []);
    if (p.assignments) changes.push(quantity(p.assignments, 'existing club will receive its logo', 'existing clubs will receive their logos'));
    const examples = Object.keys(names).flatMap(key =>
      p.records.filter(r => !r.fillSymbol && r.collection === key).slice(0, 2).map(itemPreview));
    const logoNote = m.logoRows.length ?
      section('Symbol library on this device', notes([
        quantity(m.logos.added, 'new logo', 'new logos'),
        m.logos.updated && quantity(m.logos.updated, 'logo with additional club names', 'logos with additional club names'),
      ].filter(Boolean)) + (s.mode === 'firebase' ? '<p>Your household can also see crests for teams on its schedule.</p>' : '')) : '';
    const canApply = p.records.length || m.logos.added || m.logos.updated;
    return ['Review import', '<p><strong>' + H(m.filename) + '</strong> → <strong>' + H(s.household.name) + '</strong></p>' +
      (changes.length ? section('Add to household schedule', notes(changes) +
        (examples.length ? '<section class="form-section"><h3>Preview items</h3>' + notes(examples) + '</section>' : '')) : '') +
      notes(skipped(p.existing, p.conflicts)) + logoNote + importWarnings(p.warnings) +
      (canApply ? '<form data-form="apply-schedule-import">' + submit('Import') + '</form>' : '<p>There are no new items to import from this file.</p>') +
      btn('Choose another file', 'back', { cls: 'text-button' })];
  }
  return ['Import schedule or logos', '<form data-form="preview-schedule-import">' +
    '<label class="field">Schedule or logo file<input type="file" name="file" accept=".json,.ics,application/json,text/calendar" required></label>' +
    '<p>Choose a KinDay or Family Team Sheet export, a calendar (.ics), or a logos.json file. You can review what it adds before saving.</p>' +
    submit('Preview import') + '</form>' +
    section('Get a file from your Claude board', '<p>Open <strong>Up next</strong> and scroll below <strong>7 days / 14 days / Month</strong>. Tap <strong>Export for Family Team Sheet</strong> and save the JSON file.</p>' +
      '<p>If that button is missing, paste this request into the original board conversation.</p><div class="result">' +
      btn('Copy request for Claude','copy',{value:boardExportRequest}) +
      '<textarea class="copy-input" aria-label="Export request for Claude" readonly hidden>' + H(boardExportRequest) + '</textarea></div>') +
    btn('Import team fixtures', 'fixture-import')];
}
export async function submitHouseholdImport({ store, s, m, open }, form) {
  const scope = m.scope ?? scopeOf(s);
  checkDestination(s, scope);
  if (form.dataset.form === 'compare-schedule') {
    const file = form.elements.file.files[0];
    if (!file?.size || file.size > 32 * 1024 * 1024) throw Error('Choose a board or KinDay JSON export up to 32 MB.');
    const text = await file.text();
    checkDestination(s, scope);
    let data;
    try { data = JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch { throw Error('Choose a full JSON schedule export for this comparison.'); }
    open({name:'comparison-result',filename:file.name,scope,report:compareScheduleExport(data,s)});
    return;
  }
  if (form.dataset.form === 'preview-schedule-import') {
    const file = form.elements.file.files[0];
    if (!file?.size || file.size > 32 * 1024 * 1024) throw Error('Choose a schedule or logo file up to 32 MB.');
    const text = (await file.text()).replace(/^\uFEFF/, '').trim();
    let data;
    if (/^BEGIN:VCALENDAR\b/i.test(text)) data = await readCalendarSchedule(text, s);
    else {
      try { data = JSON.parse(text); }
      catch { throw Error('Choose a KinDay or Family Team Sheet JSON export or an iCalendar (.ics) file.'); }
      if (data?.format === 'kinday-fixtures' || (Array.isArray(data) && data.some(row => row?.type === 'game' && row.ident))) {
        const source = await readFixtureFile(text, s.household.timezone);
        checkDestination(s, scope);
        open({name:'fixture-import-teams', source, scope});
        return;
      }
    }
    const pack = data?.v === 2 ? data : data?.logos;
    const logoRows = pack && !(pack.v === 2 && Array.isArray(pack.l) && !pack.l.length) ? await decodeImport(pack) : [];
    checkDestination(s, scope);
    const plan = previewHouseholdImport(data, s, logoRows);
    const logos = logoRows.length ? await previewLogoImport(s, logoRows) : { added: 0, updated: 0 };
    checkDestination(s, scope);
    open({ name: 'review-schedule-import', filename: file.name, scope, plan, logoRows, logos });
    return;
  }
  if (m.name !== 'review-schedule-import') throw Error('Preview the file before importing it.');
  if (s.mode === 'firebase' && !s.localFamily && !s.online && m.plan.records.length) throw Error('Connect to import the household schedule.');
  // Save the device library before writing shared club crests. Counts then describe the actual
  // imported file even when the live household listener reflects a just-written crest immediately.
  m.savedLogos ??= m.logoRows.length ? await importLogoRows(s, m.logoRows) : null;
  checkDestination(s, scope);
  let changes = { added: 0, assigned: 0, existing: 0, conflicts: 0 };
  try {
    if (m.plan.records.length) changes = await store.importSchedule(m.plan.records);
  } catch (error) {
    if (m.savedLogos?.added || m.savedLogos?.updated)
      throw Error('The logo library was saved on this device. The schedule import could not finish. ' + error.message);
    throw error;
  }
  checkDestination(s, scope);
  open({ name: 'import-complete', result: { ...changes, logos: m.savedLogos,
    existing: m.plan.existing + changes.existing, conflicts: m.plan.conflicts + changes.conflicts } }, true);
}
export async function exportHouseholdSchedule(s, store, day) {
  const scope = scopeOf(s);
  checkDestination(s, scope);
  const snapshot = await store.action('export');
  checkDestination(s, scope);
  const logos = await exportLogoPack(s);
  checkDestination(s, scope);
  const bundle = scheduleExport(snapshot, logos);
  return saveFile(new Blob([JSON.stringify(bundle)], { type: 'application/json' }), 'kinday-schedule-' + day + '.json');
}
