import { openImageReview } from './email-review.js';
import { aiNames, imageDescriptionFor, imageDescriptionLimit } from '../shared/ai-extract.js';
import { imageReaderFor, readWithAi, readerButton, readerFor } from './import-reader.js';
import { btn, field, submit, textarea } from './ui.js';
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
  if (state.spark || state.mode === 'firebase') return true;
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
  const reader = files.length ? imageReaderFor(state) : readerFor(state);
  if (files.length && reader.mode === 'hosted' && state.online !== false)
    return 'Send to ' + aiNames[reader.provider] + ' and review';
  if (files.length && reader.mode === 'rules') return 'Read on this device';
  if (reader.mode !== 'rules') return state.online === false ? 'Save draft on this device' : 'Read and review';
  if ((state.mode === 'firebase' && files.length) || (state.mode === 'demo' && files.length) || (state.spark && (files.length || !text))) return 'Enter details';
  if (canFillImport(state, modal, text)) return 'Fill in details';
  return state.online === false ? 'Save draft on this device' : 'Read and review';
}

export function updateImportSubmit(form, modal, state) {
  const files = importImages(modal);
  const button = form.querySelector('[type="submit"]');
  button.textContent = importSubmitLabel(state, modal, form.elements.text.value.trim());
  button.disabled = !files.length && !form.elements.text.value.trim();
  const guidance = form.querySelector('[data-image-guidance]');
  const reader = imageReaderFor(state);
  if (guidance) guidance.hidden = !files.length || reader.mode === 'rules';
  form.querySelector('[data-message-input]').hidden = Boolean(files.length);
  const caption = form.querySelector('[data-source-caption]');
  caption.textContent = files.length ? form.elements.text.value.trim() : '';
  caption.hidden = !caption.textContent;
  const manual = form.querySelector('[name="manualImage"]');
  if (manual) manual.hidden = !files.length;
  form.dataset.photoProvider = reader.provider || '';
}

export function imageImportView(s, u, m) {
  const text = m.text ?? m.draft?.text ?? '';
  const reader = imageReaderFor(s);
  return [
    text && !importImages(m).length ? 'Import a message' : 'Import an image',
    '<form data-form="import">' +
      field('Photos or screenshots', 'files', { type: 'file', attrs: 'multiple accept="' + formats.join(',') + '"' }) +
      '<div class="source-images" data-source-images></div>' +
      '<p class="source-caption" data-source-caption hidden></p>' +
      '<div data-message-input>' + textarea('Message', 'text', text, 'Or paste the notice here.') + '</div>' +
      (s.deviceOnly && !s.personalAi ? '' :
        '<div data-image-guidance' + (importImages(m).length ? '' : ' hidden') + '>' +
        textarea('What should the AI look for? (optional)', 'imageDescription', m.imageDescription ?? m.draft?.imageDescription ?? '',
          'For example, “Only add Alva’s Friday practice from this chat.”', imageDescriptionLimit) + '</div>') +
      (reader.mode === 'hosted'
        ? '<p class="hint">Samdag pays for the scan. Sending shares the selected images, description, any pasted message, family first names, profile types, date and time zone with ' +
          aiNames[reader.provider] + '. You choose what goes on the calendar.</p>' +
          btn('Photo reader · ' + aiNames[reader.provider], 'import-reader', { cls: 'text-button' })
        : readerButton(s) + '<p class="hint">' + (readerFor(s).mode === 'personal'
          ? (reader.provider === 'anthropic' ? 'Anthropic (Claude)' : aiNames[reader.provider]) +
            ' receives the selected content, your instructions, profile first names and types, date and time zone when you tap Read and review.'
          : 'Read the text in a screenshot or photo on this device and check the suggested calendar entries.') + '</p>') +
      '<p class="hint" role="status" data-scan-status></p>' +
      '<div class="form-footer">' + submit(importSubmitLabel(s, m, text.trim())) +
      '<button class="button" type="submit" name="manualImage" hidden>Enter details myself</button></div></form>',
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

function openImageEntry(modal, ui, form, open) {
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
  return '';
}

function fileData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ mediaType: file.type, data: String(reader.result).split(',')[1] });
    reader.onerror = () => reject(Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });
}

export async function submitImageImport({ store, s, u, m, open, notify }, form, submitter) {
  const files = importImages(m);
  const text = form.elements.text.value.trim();
  if (!text && !files.length) throw Error('Choose an image or paste a message.');
  validateImages(files);
  const reader = files.length ? imageReaderFor(s) : readerFor(s);
  const ai = reader.mode !== 'rules';
  if (files.length && submitter?.name === 'manualImage') {
    openImageEntry(m, u, form, open);
    return;
  }
  if (files.length && !ai) {
    const status = form.querySelector('[data-scan-status]');
    const household = s.household?.id, user = s.user?.uid;
    const active = () => form.isConnected && files === importImages(m) &&
      household === s.household?.id && user === s.user?.uid;
    status.textContent = 'Opening the on-device reader…';
    let texts;
    try {
      const { readImageText } = await import('./device-ocr.js');
      texts = await readImageText(files, index => {
        if (!active()) throw Error();
        status.textContent = 'Reading image ' + (index + 1) + ' of ' + files.length + '…';
      });
    } catch {
      if (active()) throw Error('Couldn’t read this image on the device. Try a clearer crop or enter the details yourself.');
      return;
    } finally { status.textContent = ''; }
    if (active()) await openImageReview(s, m, texts, files, next => { if (active()) open(next); });
    return;
  }
  const description = imageDescriptionFor({ images: files,
    imageDescription: files.length ? form.elements.imageDescription?.value : '' });
  const imageContext = description ? { imageDescription: description } : {};
  const person = form.elements.personId?.value || m.draft?.personId || u.person;
  const personId = ['all', 'both'].includes(person) ? null : person;
  const kind = m.draft?.kind || m.value || null;
  if (s.online === false) {
    const id = await store.enqueueDraft({ text, files, kind, personId, ...imageContext });
    if (m.shareId) await store.removeDraft(m.shareId);
    open({ name: 'saved-draft', id });
    return;
  }
  if (ai) {
    if (files.length && reader.provider !== form.dataset.photoProvider) throw Error('Confirm the current photo reader before sending.');
    const household = s.household?.id, user = s.user?.uid;
    const images = await Promise.all(files.map(fileData));
    const current = files.length ? imageReaderFor(s) : readerFor(s);
    if (household !== s.household?.id || user !== s.user?.uid || reader.mode !== current.mode ||
        reader.provider !== current.provider || (reader.mode === 'personal' && reader !== current))
      throw Error('The active family or reader changed. Reopen this import.');
    return readWithAi({s,store,m,open}, {text,images,...imageContext,kind,personId,hint:{kind,personId}});
  }
  if (s.mode === 'firebase') throw Error('Choose an AI reader or enter the schedule details.');
  const result = await store.action('submitImport', { text, images: await Promise.all(files.map(fileData)), kind, personId });
  if (m.shareId) await store.removeDraft(m.shareId);
  open({ name: 'review', id: result.id || result.inboxId });
  notify('Import sent for review.');
}
