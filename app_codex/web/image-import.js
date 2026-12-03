import { field, personOptions, privacyLink, selectField, submit, textarea } from './ui.js';
import { correctionTargets } from '../shared/event-notice.js';
import { hasRepeatPattern } from '../shared/event-description.js';

const formats = ['image/jpeg', 'image/png', 'image/webp'];
const imageLimit = 'Choose up to four JPEG, PNG or WebP images, up to 6 MB in total.';

function importImages(modal) {
  return modal.pickedFiles ?? modal.draft?.files ?? [];
}

function validateImages(files) {
  if (files.length > 4 || files.some((file) => !formats.includes(file.type) || !file.size) ||
      files.reduce((total, file) => total + file.size, 0) > 6 * 1024 * 1024)
    throw Error(imageLimit);
}

export function canFillImport(state, modal, text) {
  if (!text || importImages(modal).length || modal.value || ['work', 'school'].includes(modal.draft?.kind))
    return false;
  if (state.spark) return true;
  // Shared notices in a connected household go through matching, deduplication and review.
  if (state.mode === 'firebase' && modal.shareId) return false;
  if (correctionTargets(text, state.events).length) return false;
  // Leave notices with several entries, roster rows or changes in the full import flow.
  if (/[\n;]|\b(?:cancel(?:led|ed|lation)?|reschedul\w*|postpon\w*|mov(?:ed|ing)|roster|timetable|instead|also|and then)\b/i.test(text))
    return false;
  if (hasRepeatPattern(text)) return true;
  const dates = text.match(/\b(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2})\b/gi) || [];
  const clauses = text.replace(/\bbetween\s+(\d[\d:. ]*(?:am|pm)?)\s+and\s+(?=\d)/gi, 'from $1 to ')
    .split(/\band\b|,/i);
  const timed = clauses.filter((clause) => /\b(?:(?:at|from)\s+\d|\d{1,2}:\d{2}|\d{1,2}\s*[ap]m\b)/i.test(clause));
  return dates.length <= 1 && timed.length <= 1;
}

function importSubmitLabel(state, modal, text) {
  const files = importImages(modal);
  if ((state.mode === 'demo' && files.length) || (state.spark && (files.length || !text))) return 'Enter details';
  if (canFillImport(state, modal, text)) return 'Fill in details';
  return state.online === false ? 'Save draft on this device' : 'Read and review';
}

export function updateImportSubmit(form, modal, state) {
  const files = importImages(modal);
  const button = form.querySelector('[type="submit"]');
  button.textContent = importSubmitLabel(state, modal, form.elements.text.value.trim());
  button.disabled = !files.length && !form.elements.text.value.trim();
}

export function imageImportView(s, u, m) {
  const person = m.draft?.personId || (u.person === 'all' ? 'both' : u.person);
  const text = m.text ?? m.draft?.text ?? '';
  return [
    text && !importImages(m).length ? 'Import a message' : 'Import an image',
    '<form data-form="import">' +
      field('Photos or screenshots', 'files', { type: 'file', attrs: 'multiple accept="' + formats.join(',') + '"' }) +
      '<p class="hint">' + (s.spark ? 'Read the image alongside the form, then save the details to your family calendar. The photo stays on this device during entry.' : s.mode === 'demo'
        ? 'Save a photo on the selected calendar date. You can edit its name, date and time.'
        : 'You can review the entries before adding them to the calendar.') + '</p>' +
      '<div class="source-images" data-source-images></div>' +
      '<details class="review-edits"' + (text ? ' open' : '') + '><summary>Paste a message</summary>' +
      textarea('Message', 'text', text, s.mode === 'demo' ? 'Try “Autumn Cup meet 08:15”.' : '') + '</details>' +
      (s.mode === 'firebase' && !s.spark ? selectField('Person', 'personId', personOptions(s, person)) +
        '<p class="hint">The import service sends your submission and relevant household context to Anthropic to extract schedule details. ' + privacyLink + '</p>' : '') +
      '<div class="form-footer">' + submit(importSubmitLabel(s, m, text.trim())) + '</div></form>',
  ];
}

export function clearImagePreviews(sheet) {
  for (const img of sheet.querySelectorAll('[data-source-images] img')) URL.revokeObjectURL(img.src);
}

export function showImportImages(sheet, modal, state) {
  const container = sheet.querySelector('[data-source-images]');
  if (!container) return;
  const files = modal.sourceImages || importImages(modal);
  clearImagePreviews(sheet);
  container.replaceChildren();
  for (const [index, file] of files.entries()) {
    const zoom = document.createElement('button');
    const img = document.createElement('img');
    img.alt = file.name || 'Image ' + (index + 1);
    zoom.type = 'button';
    zoom.setAttribute('aria-label', 'Zoom ' + img.alt);
    zoom.setAttribute('aria-pressed', 'false');
    zoom.onclick = () => zoom.setAttribute('aria-pressed', String(zoom.getAttribute('aria-pressed') !== 'true'));
    img.src = URL.createObjectURL(file);
    zoom.append(img);
    container.append(zoom);
  }
  const form = sheet.querySelector('form[data-form="import"]');
  if (form) updateImportSubmit(form, modal, state);
}

export function selectImportImages(input, modal) {
  const files = Array.from(input.files);
  try {
    validateImages(files);
  } catch (error) {
    input.value = '';
    modal.pickedFiles = [];
    throw error;
  }
  modal.pickedFiles = files;
}

export function openImageEntry(modal, ui, form, open) {
  const files = importImages(modal);
  if (!files.length) return;
  validateImages(files);
  const person = modal.draft?.personId || ui.person;
  const personIds = person && !['all', 'both'].includes(person) ? [person] : [];
  modal.text = form.elements.text.value.trim();
  const title = photoTitle(files);
  open({ name: 'calendar-entry', value: 'events', sourceImages: files, shareId: modal.shareId,
    entryDrafts: { events: { title, personIds, notes: modal.text } } });
}

function photoTitle(files) {
  for (const file of files) {
    const stem = (file.name || '').replace(/\.[^.]*$/, '').trim();
    const cameraName = /^(?:img|dscn?|pxl|screenshot|screen shot|whatsapp image|image|photo|scan|capture|snapchat|download)(?:$|[ ._-]*\d)/i;
    if (!/\p{L}/u.test(stem) || cameraName.test(stem) || /^[\da-f-]{24,}$/i.test(stem) ||
        /^\d{8}[t_-]?\d{6}/i.test(stem) || /^blob$/i.test(stem)) continue;
    const name = stem.replace(/[._\s-]+/g, ' ').trim();
    if (name) return name.slice(0, 80).trim();
  }
  return 'Calendar photo';
}

function fileData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ mediaType: file.type, data: String(reader.result).split(',')[1] });
    reader.onerror = () => reject(Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });
}

export async function submitImageImport({ store, s, u, m, open, notify }, form) {
  const files = importImages(m);
  const text = form.elements.text.value.trim();
  if (!text && !files.length) throw Error('Choose an image or paste a message.');
  validateImages(files);
  if ((s.mode === 'demo' || s.spark) && files.length) {
    openImageEntry(m, u, form, open);
    return;
  }
  const person = form.elements.personId?.value || m.draft?.personId || u.person;
  const personId = ['all', 'both'].includes(person) ? null : person;
  const kind = m.draft?.kind || m.value || null;
  if (s.online === false) {
    const id = await store.enqueueDraft({ text, files, kind, personId });
    if (m.shareId) await store.removeDraft(m.shareId);
    open({ name: 'saved-draft', id });
    return;
  }
  const result = await store.action('submitImport', { text, images: await Promise.all(files.map(fileData)), kind, personId });
  if (m.shareId) await store.removeDraft(m.shareId);
  open({ name: 'review', id: result.id || result.inboxId });
  notify('Import sent for review.');
}
