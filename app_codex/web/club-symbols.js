import { noticeSender, senderLabel } from '../shared/club-notice.js';
import examples from './icons/fictional-clubs.json' with { type: 'json' };
import {
  isClubImage,
  parseLogoPack,
  symbolIndex,
  withAssignedSymbols,
  logoPack,
  packByteLimit,
  symbolLimit,
  normalizeName,
  fixtureTeamNames,
} from '../shared/club-symbols.js';
import { readDeviceLogoPack, updateDeviceLogoPack } from './private-device.js';
import { missingTeamSymbols } from '../shared/schedule-symbols.js';
import {
  H,
  btn,
  icon,
  rowButton,
  canEdit,
  isOwner,
  empty,
  field,
  selectField,
  options,
  submit,
  external,
} from './ui.js';
import { symbolArchive, rasterFile } from './symbol-archive.js';
import { crestPickerFields, mountCrestPicker } from './crest-picker.js';

const sample = parseLogoPack(examples),
  noSymbols = [];
const scopeOf = (s) => (s.household ? JSON.stringify([s.mode, s.user?.uid || '', s.household.id]) : '');
let publicIndex, publicLoading;
let activeScope = '',
  imported = null,
  cache,
  loading;
function publicCrests() {
  publicLoading ||= import('./club-crests.json',{with:{type:'json'}}).then(({default:rows}) => {
    publicIndex = symbolIndex(rows,{strict:true});
    cache = null;
    return rows;
  }).catch(() => []);
  return publicLoading;
}
export async function publicSenderTeam(text, sender) {
  const label = normalizeName(senderLabel(noticeSender(text,sender))).replace(/\b([a-z]{1,6}) (\d+)\b/g,'$1$2');
  if (!label) return '';
  const rows = await publicCrests();
  const matches = rows.filter(r => r.names.some(alias => {
    const n = normalizeName(alias);
    return n === label || (n.length > 2 && label.startsWith(n + ' '));
  }));
  // A full name takes precedence over a shorter alias shared by another sport.
  const longest = r => Math.max(...r.names.map(n => {
    const a = normalizeName(n); return label === a || label.startsWith(a + ' ') ? a.length : 0;
  }));
  matches.sort((a,b) => longest(b) - longest(a));
  return matches.length && (!matches[1] || longest(matches[0]) > longest(matches[1])) ? matches[0].names[0] : '';
}
export function loadSymbols(s, refresh) {
  const scope = scopeOf(s);
  if (scope && !publicLoading) void publicCrests().then(() => { cache = null; refresh(); });
  if (scope === activeScope) return;
  activeScope = scope;
  imported = null;
  cache = null;
  loading = scope
    ? readDeviceLogoPack(s)
        .then((pack) => {
          if (scope === activeScope && pack) {
            imported = parseLogoPack(pack);
            cache = null;
            refresh();
          }
        })
        .catch(() => {})
    : null;
}
function library(s) {
  const ownScope = scopeOf(s) === activeScope;
  const base = (ownScope && imported) || (s.mode === 'demo' ? sample : noSymbols);
  if (cache?.base === base && cache.clubs === s.clubs && cache.shared === s.teamSymbols && cache.scope === scopeOf(s)) return cache;
  const rows = withAssignedSymbols(base, s.clubs);
  const localMatch = symbolIndex(rows);
  for (const { name, sport, symbol } of s.teamSymbols || []) {
    if (name && isClubImage(symbol) && localMatch(name, sport)?.image !== symbol)
      rows.push({ names: [name], sport, image: symbol });
  }
  const assigned = symbolIndex(rows,{strict:true});
  const match = (name,sport) => assigned(name,sport) || publicIndex?.(name,sport);
  cache = { base, clubs: s.clubs, shared: s.teamSymbols, scope: scopeOf(s), rows, match };
  return cache;
}

let syncedInputs, syncing = false;
// Owners who imported a library before shared team crests existed can open their
// calendar to fill the missing images. The transaction preserves existing records.
export async function syncScheduleSymbols(s, save, reportError) {
  const scope = scopeOf(s);
  if (s.mode !== 'firebase' || s.role !== 'owner' || !s.online || s.deletingAccount ||
      s.accountClosing || !s.teamSymbolsReady || s.pending?.length || s.conflicts?.length ||
      scope !== activeScope || !imported?.length) {
    syncedInputs = null;
    return;
  }
  const inputs = [scope, imported, s.events, s.clubs, s.teamSymbols];
  if (syncing || inputs.every((v, i) => v === syncedInputs?.[i])) return;
  syncedInputs = inputs;
  syncing = true;
  try {
    const records = await missingTeamSymbols(s.events, s.clubs, imported, s.teamSymbols);
    if (records.length && scope === activeScope && scope === scopeOf(s)) await save(records);
  } catch (error) {
    if (scope === activeScope) reportError('Team crests could not sync. ' + error.message);
  } finally {
    syncing = false;
  }
  // Snapshots may have arrived while this run was writing its batches.
  return syncScheduleSymbols(s, save, reportError);
}
function resolvedClub(s, club) {
  if (isClubImage(club?.symbol)) return { image: club.symbol, names: [club.name], sport: club.sport };
  if (!club || club.symbol === '') return null;
  const { match } = library(s);
  return [club.logoName, club.logo_name, club.name, club.short]
    .filter(Boolean)
    .map((n) => match(n, club.sport))
    .find(Boolean);
}
const initials = (name) =>
  String(name || '')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join('')
    .toUpperCase();
function badge(row, label, cls = '', standalone = false) {
  const title = standalone ? ' title="' + H(label) + '"' : '';
  return row
    ? '<img class="club-crest ' + cls + '" src="' + H(row.image) + '" alt="" decoding="async"' + title + '>'
    : '<span aria-hidden="true" class="club-crest initials ' + cls + '"' + title + '>' + H(initials(label)) + '</span>';
}
export function clubBadge(s, id, cls = '') {
  if (!id) return '';
  const c = s.clubs?.find((r) => r.id === id);
  if (c) return badge(resolvedClub(s, c), c.short || c.name, cls, true);
  const row = library(s).match(id);
  return row ? badge(row, id, cls, true) : '';
}
export function activityBadge(s, activity, cls) {
  const own = clubBadge(s, activity.club, cls);
  if (own || !activity.team) return own;
  return badge(library(s).match(activity.team), activity.team, cls, true);
}
function fixtureTeam(s, activity, name) {
  const club = s.clubs?.find((c) => c.id === activity.club);
  const match = library(s).match;
  const clean = name.split(',')[0].trim();
  const row = match(clean, club?.sport);
  const normalized = normalizeName(clean);
  const ownNames = [activity.team, club?.team, club?.name, club?.short, club?.logoName, club?.logo_name,
    !club && activity.club].filter(Boolean);
  const teamAliases = new Set([normalized, ...(row?.names || []).map(normalizeName)]);
  const ours = ownNames.some(alias => teamAliases.has(normalizeName(alias)) || (row && match(alias, club?.sport) === row));
  return { name, ours, row: ours && club ? resolvedClub(s, club) : row };
}
export function teamBadge(s, name, activity) {
  const { row } = fixtureTeam(s, activity, name);
  return badge(row, name, 'small-crest');
}
function fixtureTeams(s, activity) {
  const sport = s.clubs?.find((c) => c.id === activity.club)?.sport;
  const match = library(s).match;
  return fixtureTeamNames(activity, name => match(name, sport)).map(name => fixtureTeam(s, activity, name));
}
export function gridBadges(s, activity) {
  const teams = fixtureTeams(s, activity);
  if (!teams.length) return activityBadge(s, activity, 'grid-crest');
  // Show the household side and its first opponent in a multi-game slot. The agenda has the full list.
  const ours = teams.find(t => t.ours);
  const rivals = teams.filter(t => !t.ours);
  const visible = teams.length > 2 && ours && rivals.length ? [ours, ...rivals] : teams;
  const own = teams.length === 1 && !ours ? activityBadge(s, activity, 'grid-crest') : '';
  return '<span class="grid-team-crests">' + own + visible.slice(0, own ? 1 : 2)
    .map(t => badge(t.row, t.name, 'grid-crest', true)).join('') + '</span>';
}
export function opponents(s, activity) {
  const teams = fixtureTeams(s, activity);
  let others = teams.filter(t => !t.ours);
  // Two squads from the same club can play each other and use identical artwork.
  if (!others.length && teams.length > 1) {
    others = teams.filter(t => normalizeName(t.name) !== normalizeName(activity.team));
  }
  if (!others.length) return '';
  const named = others.map(t => '<span>' + badge(t.row, t.name, 'small-crest') + H(t.name) + '</span>');
  if (teams.length === 2 && others.length === 2) {
    return '<span class="club-opponents">' + named.join('<small>vs</small>') + '</span>';
  }
  const label = others.length !== teams.length || teams.length === 1 ? 'vs' : 'Teams';
  return '<span class="club-opponents"><small>' + label + '</small>' + named.join('') + '</span>';
}
export function clubField(s, selected, name = 'club') {
  const choices = (s.clubs || []).map((c) => [c.id, c.name]);
  if (selected && !choices.some(([id]) => id === selected)) choices.push([selected, selected]);
  return selectField('Club', name, options([['', 'No club'], ...choices], selected || ''));
}
export function describedClub(s, text, validating = false) {
  const name = normalizeName(text);
  if (!name) return '';
  const matches = (s.clubs || []).filter(c =>
    [c.name, c.short, c.id, c.logoName, c.logo_name].some(alias => alias && normalizeName(alias) === name));
  if (validating && matches.length > 1)
    throw Error('More than one club uses this name. Enter the full club name.');
  return matches.length === 1 ? matches[0].id : text;
}
export function editableClubField(s, selected) {
  const clubs = s.clubs || [];
  return field('Club', 'clubName', {
    value: clubs.find(c => c.id === selected)?.name || selected || '',
    attrs: 'list="household-club-names" maxlength="160" autocomplete="off"',
  }) + '<datalist id="household-club-names">' +
    clubs.map(c => '<option value="' + H(c.name) + '"></option>').join('') + '</datalist>';
}
export function clubDirectory(s) {
  const clubs = [...(s.clubs || [])].sort(
    (a, b) => (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name),
  );
  const list = clubs
    .map(
      (c) =>
        '<button type="button" class="club-directory-row" data-action="club" data-id="' +
        H(c.id) +
        '">' +
        clubBadge(s, c.id, 'large-crest') +
        '<span><strong>' +
        H(c.name) +
        '</strong><small>' +
        H([c.sport, c.team].filter(Boolean).join(' · ')) +
        '</small></span>' +
        icon('chevron') +
        '</button>',
    )
    .join('');
  return [
    'Club directory',
    (list || empty('No clubs recorded', '', 'flag')) +
      '<div class="actions">' +
      (canEdit(s) ? btn('Add club', 'club-edit', { glyph: 'plus' }) : '') +
      btn('Symbol library', 'symbol-library', { glyph: 'layers' }) +
      '</div>',
  ];
}
export function clubDetail(s, c, details) {
  const controls =
    btn('Choose symbol', 'club-edit', { id: c.id, value: 'crest', glyph: 'layers' }) +
    btn('Upload image', 'symbol-upload', { id: c.id, glyph: 'upload' }) +
    btn('Edit club', 'club-edit', { id: c.id, glyph: 'edit' });
  return [
    c.name,
    '<div class="club-heading">' +
      clubBadge(s, c.id, 'profile-crest') +
      '<span>' +
      H([c.sport, c.team].filter(Boolean).join(' · ')) +
      '</span></div>' +
      details +
      external('Club website', c.web) +
      (isOwner(s) ? rowButton('Import team fixtures', 'Select matches and team crests.', 'fixture-import', c.id, 'flag') : '') +
      rowButton('Possible events', 'View possible events for this club.', 'fixtures', c.id, 'calendar') +
      (canEdit(s) ? '<div class="actions">' + controls + '</div>' : ''),
  ];
}
const pageSize = 36;
function browserState(s, m) {
  const rows = library(s).rows;
  const query = normalizeName(m.search);
  const selected = rows
    .map((r, index) => ({ r, index }))
    .filter(
      ({ r }) =>
        (!m.sport || r.sport === m.sport) &&
        (!query || r.names.some((name) => normalizeName(name).includes(query))),
    );
  const max = Math.max(0, Math.ceil(selected.length / pageSize) - 1),
    page = Math.min(m.page || 0, max);
  return { rows, selected, page, max };
}
export function symbolResults(s, m) {
  const { selected, page, max, rows } = browserState(s, m);
  const entries = selected
    .slice(page * pageSize, (page + 1) * pageSize)
    .map(
      ({ r, index }) =>
        '<button type="button" class="symbol-tile" data-action="symbol-detail" data-id="' +
        index +
        '" data-value="' +
        H(m.id) +
        '">' +
        badge(r, r.names[0], 'large-crest') +
        '<span>' +
        H(r.names[0]) +
        '</span></button>',
    )
    .join('');
  const controls = max
    ? '<div class="symbol-pages">' +
      btn('Previous', 'symbol-page', { value: String(page - 1), disabled: page === 0 }) +
      '<span>Page ' +
      (page + 1) +
      ' of ' +
      (max + 1) +
      '</span>' +
      btn('Next', 'symbol-page', { value: String(page + 1), disabled: page === max }) +
      '</div>'
    : '';
  return (
    '<p class="muted" aria-live="polite">' +
    selected.length +
    ' of ' +
    rows.length +
    ' icons</p>' +
    (entries
      ? '<div class="symbol-tiles">' + entries + '</div>'
      : empty(
          'No matching icons',
          rows.length
            ? 'Try a different club name or sport.'
            : 'Import a logos.json file or upload a club image.',
          'flag',
        )) +
    controls
  );
}
export function symbolLibrary(s, m) {
  const rows = library(s).rows,
    sports = [...new Set(rows.map((r) => r.sport).filter(Boolean))].sort();
  const club = s.clubs?.find((c) => c.id === m.id);
  const tools =
    (rows.length
      ? btn('Export all icons (.zip)', 'symbol-export', { value: 'zip', glyph: 'upload' }) +
        btn('Export logos.json', 'symbol-export', { value: 'json' })
      : '') + (isOwner(s) ? btn('Import logos.json', 'symbol-import', { glyph: 'plus' }) : '');
  return [
    club ? 'Choose symbol for ' + club.name : 'Symbol library',
    '<div class="actions symbol-actions">' +
      tools +
      '</div><div class="symbol-filters">' +
      field('Find a club', 'symbolSearch', { type: 'search', value: m.search, attrs: 'autocomplete="off"' }) +
      selectField(
        'Sport',
        'symbolSport',
        options([['', 'All sports'], ...sports.map((v) => [v, v])], m.sport || ''),
      ) +
      '</div><div data-symbol-results>' +
      symbolResults(s, m) +
      '</div>',
  ];
}
export function symbolDetail(s, m) {
  const row = library(s).rows[Number(m.id)];
  if (!row) return ['Symbol', empty('Symbol unavailable')];
  const target = s.clubs.find((c) => c.id === m.value);
  const assign =
    canEdit(s) && s.clubs.length
      ? '<form data-form="symbol-assign" data-index="' +
        H(m.id) +
        '">' +
        (target
          ? '<input type="hidden" name="club" value="' + H(target.id) + '">'
          : selectField(
              'Club',
              'club',
              options(
                s.clubs.map((c) => [c.id, c.name]),
                s.clubs[0]?.id,
              ),
            )) +
        submit(target ? 'Use for ' + target.name : 'Use this symbol') +
        '</form>'
      : '';
  return [
    row.names[0],
    '<div class="symbol-preview">' +
      badge(row, row.names[0], 'profile-crest') +
      '<p>' +
      H(row.sport) +
      '</p></div>' +
      (row.names.length > 1 ? '<p>' + H(row.names.slice(1).join(' · ')) + '</p>' : '') +
      assign +
      '<div class="actions">' +
      btn('Save image', 'symbol-export', { value: 'single', id: m.id, glyph: 'upload' }) +
      '</div>',
  ];
}
export function clubEdit(s, id) {
  const c = s.clubs.find((x) => x.id === id) || {};
  return [
    id ? 'Edit club' : 'Add club',
    '<form data-form="club-edit" data-id="' +
      H(id) +
      '">' +
      field('Club name', 'name', { value: c.name, required: true, attrs: 'autocomplete="off" maxlength="160"' }) +
      crestPickerFields() +
      field('Sport', 'sport', { value: c.sport }) +
      field('Team', 'team', { value: c.team }) +
      '<section class="form-section"><h3>Club details</h3>' + field('Short name', 'short', { value: c.short }) +
      field('Club website', 'web', { type: 'url', value: c.web }) + '</section>' +
      submit('Save club') +
      '</form>',
  ];
}
export function mountClubEditor(s, m, form) {
  const club = s.clubs.find(c => c.id === m.id);
  mountCrestPicker(form, () => library(s).rows, resolvedClub(s, club), m.value === 'crest');
}
export function symbolForm(s, m) {
  if (m.name === 'symbol-upload')
    return [
      'Upload club image',
      '<form data-form="symbol-upload" data-id="' +
        H(m.id) +
        '"><label class="field">Club image<input type="file" name="image" accept="image/png,image/jpeg,image/webp" required></label><p class="muted">Choose a PNG, JPEG or WebP up to 5 MB. The saved crest is shared with the household.</p>' +
        submit('Use image') +
        '</form>',
    ];
  return [
    'Import club symbols',
    '<form data-form="symbol-import"><label class="field">Original board or exported logos.json<input type="file" name="pack" accept="application/json,.json" required></label><p class="muted">Add icons and club names to this device’s symbol library.</p>' +
      submit('Import library') +
      '</form>',
  ];
}
export async function resizedImage(file, legacyVector = false) {
  if (
    !file ||
    !(
      ['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
      (legacyVector && file.type === 'image/svg+xml')
    ) ||
    file.size > 5 * 1024 * 1024
  )
    throw Error('Choose a PNG, JPEG or WebP up to 5 MB.');
  const url = URL.createObjectURL(file),
    image = new Image();
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 144 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    throw Error('This image could not be opened. Choose another image.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function decodeImport(doc) {
  // Some original example libraries contain SVG crests. Decode them as inert images and store pixels.
  if (doc?.v === 2 && Array.isArray(doc.l) && doc.l.length <= symbolLimit) {
    for (const row of doc.l) {
      if (!Array.isArray(row)) continue;
      const svg =
        row.length === 4 && row[2] === 'image/svg+xml'
          ? row[3]
          : row.length === 3 && typeof row[2] === 'string' && row[2].startsWith('data:image/svg+xml;base64,')
            ? row[2].slice(26)
            : '';
      if (!svg) continue;
      if (typeof svg !== 'string' || svg.length > 180000) throw Error('This vector crest is too large.');
      let bytes;
      try {
        bytes = Uint8Array.from(atob(svg), (char) => char.charCodeAt(0));
      } catch {
        throw Error('This vector crest could not be opened.');
      }
      const bitmap = await resizedImage(new Blob([bytes], { type: 'image/svg+xml' }), true);
      row.splice(2, row.length - 2, bitmap);
    }
  }
  return parseLogoPack(doc);
}
export async function exportLogoPack(s) {
  const scope = scopeOf(s);
  await loading;
  if (!scope || scope !== activeScope) throw Error('Open the household and try again.');
  return logoPack(library(s).rows);
}
export function mergeSymbols(base, incoming) {
  const rows = base.map(r => ({ ...r, names: [...r.names] }));
  const byArtwork = new Map();
  const artwork = r => normalizeName(r.sport) + ':' + r.image;
  const index = r => {
    const key = artwork(r);
    if (!byArtwork.has(key)) byArtwork.set(key, []);
    byArtwork.get(key).push(r);
  };
  rows.forEach(index);
  const matched = new Set();
  // Reserve exact rows across the entire file before reconciling new aliases.
  const exact = incoming.map(row => {
    const found = byArtwork.get(artwork(row))?.find(r => !matched.has(r) &&
      r.names.length === row.names.length && row.names.every(n => r.names.includes(n)));
    if (found) matched.add(found);
    return found;
  });
  let added = 0;
  const renamed = new Set();
  for (const [i, row] of incoming.entries()) {
    if (exact[i]) continue;
    const names = new Set(row.names.map(normalizeName));
    // Reconcile catalog entries one-to-one. Different clubs can share artwork and aliases
    // within the same board export, including entries whose badges are identical.
    const candidates = (byArtwork.get(artwork(row)) || []).filter(r => !matched.has(r));
    const found = candidates.find(r => row.names.every(n => r.names.includes(n))) ||
      candidates.find(r => r.names.some(n => names.has(normalizeName(n))));
    if (found) {
      matched.add(found);
      const newNames = row.names.filter(n => !found.names.includes(n));
      if (newNames.length) {
        found.names = [...new Set([...row.names, ...found.names])];
        renamed.add(found);
      }
    } else {
      const copy = { ...row, names: [...row.names] };
      rows.push(copy);
      added++;
    }
  }
  const pack = logoPack(rows);
  parseLogoPack(pack);
  return { pack, rows, added, updated: renamed.size };
}
export async function previewLogoImport(s, rows) {
  const current = await exportLogoPack(s);
  const merged = mergeSymbols(current.l.length ? parseLogoPack(current) : [], rows);
  return { added: merged.added, updated: merged.updated };
}
export async function importLogoRows(s, rows) {
  const scope = scopeOf(s);
  await loading;
  if (!isOwner(s) || !scope || activeScope !== scope) throw Error('Open the household as its owner to import logos.');
  const active = () => scopeOf(s) === scope && activeScope === scope;
  const { result } = await updateDeviceLogoPack(s, stored => {
    if (!active()) throw Error('Household changed. Select the file again.');
    const base = stored ? parseLogoPack(stored) : s.mode === 'demo' ? sample : [];
    const merged = mergeSymbols(withAssignedSymbols(base, s.clubs), rows);
    return { data: merged.pack, result: merged };
  }, active);
  if (activeScope === scope) {
    imported = result.rows;
    cache = null;
  }
  return { added: result.added, updated: result.updated };
}
export async function symbolSubmit({ s, store, m, open, notify }, form) {
  const type = form.dataset.form,
    f = new FormData(form);
  if (type === 'symbol-import') {
    if (!isOwner(s)) throw Error('A household owner can import symbols.');
    const captured = scopeOf(s);
    await loading;
    const file = f.get('pack');
    if (!file?.size || file.size > packByteLimit) throw Error('Choose a logos.json file smaller than 16 MB.');
    let doc;
    try {
      doc = JSON.parse(await file.text());
    } catch {
      throw Error('Choose a valid logos.json file.');
    }
    const rows = await decodeImport(doc);
    if (activeScope !== captured) throw Error('Household changed. Please select the file again.');
    const result = await importLogoRows(s, rows);
    if (activeScope !== captured) return;
    open({ name: 'symbol-library' }, true);
    notify(result.added + ' icons added. ' + result.updated + ' icons gained club names.');
    return;
  }
  if (!canEdit(s)) throw Error('An adult household member can edit clubs.');
  if (type === 'club-edit') {
    const fields = Object.fromEntries(
      ['name', 'short', 'sport', 'team', 'web'].map((k) => [k, String(f.get(k) || '').trim()]),
    );
    let id = form.dataset.id;
    if (!fields.name) throw Error('Enter a club name.');
    if (f.get('pickedCrest')) {
      if (!isClubImage(f.get('pickedCrest'))) throw Error('Choose a valid club logo.');
      fields.symbol = f.get('pickedCrest');
      fields.logoName = String(f.get('pickedCrestName'));
    }
    if (id) {
      const changed = Object.fromEntries(
        Object.entries(fields).filter(([k, v]) => v !== String(m.original?.[k] || '')),
      );
      if (Object.keys(changed).length)
        await store.patch(
          'clubs',
          id,
          changed,
          Object.fromEntries(Object.keys(changed).map((k) => [k, m.original?.[k] ?? null])),
        );
    } else ({ id } = await store.add('clubs', fields));
    open({ name: 'club', id }, true);
    notify('Club saved.');
    return;
  }
  const id = form.dataset.id || String(f.get('club')),
    club = s.clubs.find((c) => c.id === id);
  if (!club) throw Error('Choose a club.');
  const captured = scopeOf(s);
  const selected =
    type === 'symbol-upload'
      ? await resizedImage(f.get('image'))
      : library(s).rows[Number(form.dataset.index)]?.image;
  if (!isClubImage(selected)) throw Error('Select a valid symbol.');
  if (activeScope !== captured) throw Error('Household changed. Please select the image again.');
  await store.patch('clubs', id, { symbol: selected }, { symbol: club.symbol ?? null });
  open({ name: 'club', id }, true);
  notify('Club symbol saved.');
}
export async function saveSymbols(s, format, id, saveFile) {
  const rows = library(s).rows;
  if (format === 'single') {
    const row = rows[Number(id)];
    if (!row) throw Error('Symbol unavailable.');
    const file = rasterFile(row);
    return saveFile(new Blob([file.bytes], { type: file.type }), file.name);
  }
  if (!rows.length) throw Error('There are no icons to export.');
  return format === 'zip'
    ? saveFile(symbolArchive(rows), 'club-icons.zip')
    : saveFile(new Blob([JSON.stringify(logoPack(rows))], { type: 'application/json' }), 'logos.json');
}
