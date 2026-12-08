import { previewHouseholdImport, readCalendarSchedule, scheduleExport } from '../shared/household-import.js';
import { readFixtureFile } from '../shared/fixture-source.js';
import { decodeImport, exportLogoPack, importLogoRows, previewLogoImport } from './club-symbols.js';
import { saveFile } from './file-export.js';
import { H, btn, displayDateTime, displayTime, isOwner, section, submit } from './ui.js';

const names = {
  people: ['person', 'people'], clubs: ['club', 'clubs'], events: ['event', 'events'],
  routine: ['weekly activity', 'weekly activities'], timetable: ['timetable slot', 'timetable slots'],
  breaks: ['break', 'breaks'], todos: ['to-do', 'to-dos'], teamSymbols: ['team crest', 'team crests'],
};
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
export function householdImportView(s, m) {
  if (!isOwner(s)) return ['Import schedule or logos', '<p>The household owner can import a schedule.</p>'];
  if (m.name === 'import-complete') {
    const r = m.result;
    return ['Import complete', '<p>Saved to <strong>' + H(s.household.name) + '</strong>.</p>' + notes([
      quantity(r.added, 'schedule item added.', 'schedule items added.'),
      r.assigned && quantity(r.assigned, 'existing club received a logo.', 'existing clubs received logos.'),
      r.existing && quantity(r.existing, 'item already existed.', 'items already existed.'),
      r.conflicts && quantity(r.conflicts, 'conflicting item skipped.', 'conflicting items skipped.'),
      r.logos && quantity(r.logos.added, 'logo added to this device’s library.', 'logos added to this device’s library.'),
      r.logos?.updated && quantity(r.logos.updated, 'logo gained club names.', 'logos gained club names.'),
    ].filter(Boolean)) + btn('Done', 'close', { cls: 'button primary' })];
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
    submit('Preview import') + '</form>' + btn('Import team fixtures', 'fixture-import')];
}
export async function submitHouseholdImport({ store, s, m, open }, form) {
  const scope = m.scope ?? scopeOf(s);
  checkDestination(s, scope);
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
