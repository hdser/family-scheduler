import { H } from './ui.js';

const colors = [
  ['Berry', '#8a1c3f'], ['Forest', '#23803f'], ['Blue', '#2f6fad'], ['Amber', '#a35c19'],
  ['Plum', '#7951a2'], ['Teal', '#087f82'], ['Coral', '#d85343'], ['Slate', '#616161'],
];
const legacyPaletteSize = 5;

function storedColor(person) {
  const value = person?.color || person?.colour;
  return /^#[a-f0-9]{6}$/i.test(value || '') ? value.toLowerCase() : '';
}
export function memberColorHex(person, index) {
  return storedColor(person) || colors[index % legacyPaletteSize][1];
}

export function memberColorPicker(people, person, quick = false) {
  const index = people.findIndex(p => p.id === person.id);
  const used = new Set(people.map(memberColorHex));
  const proposed = index < 0
    ? (colors.find(([, hex]) => !used.has(hex)) || colors[people.length % colors.length])[1]
    : colors[index % legacyPaletteSize][1];
  const current = storedColor(person) || proposed;
  const selected = colors.find(([, hex]) => hex === current);
  const swatches = colors.map(([name, hex]) => {
    const dot = '<span aria-hidden="true" style="--swatch:' + hex + '"></span><small>' + name + '</small>';
    if (quick) return '<button class="member-swatch" type="submit" name="preset" value="' + hex +
      '" title="' + name + '" aria-label="' + name + '" aria-pressed="' + (hex === current) + '">' + dot + '</button>';
    return '<label class="member-swatch" title="' + name + '"><input type="radio" name="memberSwatch" aria-label="' +
      name + '" value="' + hex + '"' + (hex === current ? ' checked' : '') + '>' + dot + '</label>';
  }).join('');
  return '<fieldset class="member-colors"><legend>Member color</legend>' +
    '<div class="member-color-preview"><span class="member-dot" style="--swatch:' + current + '"></span>' +
    (quick ? '' : '<strong data-member-name>' + H(person.name || 'New member') + '</strong>') +
    '<span data-color-name aria-live="polite">' + (selected?.[0] || current.toUpperCase()) + '</span></div>' +
    '<div class="member-swatches">' + swatches + '</div>' +
    '<label class="member-custom">Custom color<input type="color" name="color" value="' + current + '"></label>' +
    '<input type="hidden" name="useProfileColor" value="' + (index < 0 || person.useProfileColor === true) + '"></fieldset>';
}

export function updateMemberColor(input) {
  const form = input.form;
  if (form?.dataset.collection !== 'people') return;
  if (input.name === 'name') {
    form.querySelector('[data-member-name]').textContent = input.value.trim() || 'New member';
    return;
  }
  if (input.name !== 'memberSwatch' && input.name !== 'color') return;
  const hex = input.value.toLowerCase();
  form.elements.color.value = hex;
  form.elements.useProfileColor.value = 'true';
  for (const swatch of form.querySelectorAll('[name="memberSwatch"]')) swatch.checked = swatch.value === hex;
  if (form.dataset.form === 'member-color') {
    for (const preset of form.querySelectorAll('[name="preset"]')) preset.setAttribute('aria-pressed', preset.value === hex);
    form.querySelector('[data-save-color]').hidden = false;
  }
  form.querySelector('.member-dot').style.setProperty('--swatch', hex);
  form.querySelector('[data-color-name]').textContent = colors.find(([, value]) => value === hex)?.[0] || hex.toUpperCase();
}
