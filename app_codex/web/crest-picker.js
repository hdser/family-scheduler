import { normalizeName } from '../shared/club-symbols.js';
import { H, icon } from './ui.js';

const normalizedNames = new WeakMap();
function namesFor(row) {
  if (!normalizedNames.has(row)) normalizedNames.set(row, row.names.map(normalizeName));
  return normalizedNames.get(row);
}

export function crestMatches(rows, query, sport = '') {
  const full = normalizeName(query);
  if (full.length < 2) return [];
  // A youth squad can use the parent club’s crest under its own name.
  const club = full.split(/\s+(?:[ufp]\d{1,2}|under \d{1,2})(?:\s|$)/)[0];
  const words = club.split(' ');
  const scored = [];
  for (const row of rows) {
    const aliases = namesFor(row);
    let score = 0;
    for (const name of aliases) {
      if (name === full) score = Math.max(score, 5);
      else if (name === club) score = Math.max(score, 4);
      else if (name.startsWith(club)) score = Math.max(score, 3);
      else if (words.every(w => name.split(' ').some(n => n.startsWith(w)))) score = Math.max(score, 2);
      else if (name.includes(club)) score = Math.max(score, 1);
    }
    if (score) scored.push({ row, score, inSport: Boolean(sport) && normalizeName(sport) === normalizeName(row.sport) });
  }
  scored.sort((a, b) => b.score - a.score || Number(b.inSport) - Number(a.inSport));
  const seen = new Set();
  return scored.filter(({row}) => {
    const key = row.sport + '|' + normalizeName(row.names[0]) + '|' + row.image;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(({row}) => row);
}

export function crestPickerFields() {
  return '<section class="crest-picker" aria-label="Club logo">' +
    '<input type="hidden" name="pickedCrest"><input type="hidden" name="pickedCrestName">' +
    '<div data-picked-preview></div>' +
    '<label class="field" data-alternate-search hidden>Search club crests' +
    '<input type="search" name="crestSearch" autocomplete="off" placeholder="Club name"></label>' +
    '<p class="crest-status" role="status" data-crest-status></p>' +
    '<div class="crest-matches" data-crest-results></div>' +
    '<button type="button" class="text-button" data-crest-more hidden>Show more logos</button>' +
    '<button type="button" class="text-button" data-crest-search>Search another club name</button>' +
    '<button type="button" class="text-button" data-crest-undo hidden>Undo logo choice</button></section>';
}

const crestImage = row => '<span class="crest-swatch"><img alt="" src="' + H(row.image) + '"></span>';
const description = row => [row.sport, row.area || 'Your library'].filter(Boolean).join(' · ');
const rowLabel = row => '<span><strong>' + H(row.names[0]) + '</strong><small>' +
  H(description(row)) + '</small></span>';

// Bind to this one form. Late catalogue reads cannot update a replacement sheet or family.
export function mountCrestPicker(form, householdRows, saved, chooseMode) {
  const area = form.querySelector('.crest-picker');
  const preview = area.querySelector('[data-picked-preview]');
  const results = area.querySelector('[data-crest-results]');
  const status = area.querySelector('[data-crest-status]');
  const alternate = area.querySelector('[data-alternate-search]');
  const searchButton = area.querySelector('[data-crest-search]');
  const more = area.querySelector('[data-crest-more]');
  const undo = area.querySelector('[data-crest-undo]');
  const fields = form.elements;
  let builtIn = [], ready = false, failed = false, chosen, matches = [];
  let suggestedSport = false;
  let visible = 6;
  let searching = chooseMode || !saved;
  alternate.hidden = !chooseMode;
  if (chooseMode) fields.crestSearch.value = fields.name.value;

  function render() {
    const selected = chosen || saved;
    preview.innerHTML = selected
      ? '<div class="crest-selected">' + crestImage(selected) + '<span><small>' +
        (chosen ? 'Selected logo' : 'Current logo') + '</small><strong>' + H(selected.names[0]) +
        '</strong></span>' + icon('check') + '</div>' +
        (chosen?.source ? '<a class="crest-source" target="_blank" rel="noopener noreferrer" href="' +
          H(chosen.source) + '">' + H(chosen.credit) + '</a>' : '') : '';
    const query = alternate.hidden ? fields.name.value : fields.crestSearch.value;
    matches = searching ? crestMatches([...householdRows(), ...builtIn], query, fields.sport.value) : [];
    status.textContent = !searching ? '' : normalizeName(query).length < 2
      ? 'Type a club name to find its logo.' : matches.length ? 'Choose a logo' :
        !ready ? 'Finding club logos…' : failed ? 'Built-in logos could not load. You can still save this club.' :
          selected ? 'No matching logos. You can keep the current logo.' : 'No matching logos. You can save the club with initials.';
    results.innerHTML = matches.slice(0, visible).map((row, i) =>
      '<button type="button" data-crest-index="' + i + '" aria-label="Use ' + H(row.names[0]) + ' crest · ' + H(description(row)) + '">' +
      crestImage(row) + rowLabel(row) + icon('chevron') + '</button>').join('');
    searchButton.hidden = !alternate.hidden && searching;
    searchButton.textContent = selected ? 'Change logo' : 'Search another club name';
    more.hidden = matches.length <= visible;
    undo.hidden = !chosen;
  }

  more.addEventListener('click', () => {
    const firstNew = visible;
    visible += 6;
    render();
    results.children[firstNew]?.focus({preventScroll: true});
  });
  undo.addEventListener('click', () => {
    chosen = null;
    fields.pickedCrest.value = fields.pickedCrestName.value = '';
    if (suggestedSport) fields.sport.value = '';
    suggestedSport = false;
    searching = !saved;
    render();
    fields.name.focus();
  });
  searchButton.addEventListener('click', () => {
    searching = true;
    visible = 6;
    alternate.hidden = false;
    fields.crestSearch.value = '';
    render();
    fields.crestSearch.focus();
  });
  form.addEventListener('input', ({target}) => {
    if (target === fields.name) {
      // A new name should never silently retain a crest suggested for the previous one.
      if (chosen && !form.dataset.id) {
        chosen = null;
        fields.pickedCrest.value = fields.pickedCrestName.value = '';
        if (suggestedSport) fields.sport.value = '';
        suggestedSport = false;
      }
      alternate.hidden = true;
      searching = true;
    }
    if ([fields.name, fields.crestSearch, fields.sport].includes(target)) {
      if (target === fields.sport) suggestedSport = false;
      visible = 6;
      render();
    }
  });
  results.addEventListener('click', e => {
    const button = e.target.closest('[data-crest-index]');
    if (!button) return;
    chosen = matches[Number(button.dataset.crestIndex)];
    const query = normalizeName(fields.name.value);
    if (!query || (!form.dataset.id && alternate.hidden && namesFor(chosen).some(name => name.startsWith(query))))
      fields.name.value = chosen.names[0];
    if (!fields.sport.value.trim() || suggestedSport) {
      fields.sport.value = chosen.sport || '';
      suggestedSport = true;
    }
    fields.pickedCrest.value = chosen.image;
    fields.pickedCrestName.value = chosen.names[0];
    alternate.hidden = true;
    searching = false;
    render();
    searchButton.focus({preventScroll: true});
  });
  render();
  import('./club-crests.json', { with: { type: 'json' } }).then(module => {
    builtIn = module.default;
  }).catch(() => { failed = true; }).finally(() => {
    ready = true;
    if (form.isConnected) render();
  });
}
