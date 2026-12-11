export const H = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const paths = {
  today: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M7 2v4m10-4v4M3 9h18m-13 6 2 2 5-5"/>',
  calendar:
    '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M7 2v4m10-4v4M3 9h18m-13 4h2m4 0h2m-8 4h2"/>',
  timetable: '<path d="m2 8 10-5 10 5-10 5-10-5Zm4 2v6c3 3 9 3 12 0v-6m4-2v8"/>',
  tasks: '<rect x="5" y="4" width="15" height="17" rx="3"/><path d="M9 4V2h6v2M9 12l2 2 5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  external: '<path d="M9 5h10v10M5 19 18 6"/>',
  location: '<path d="M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users:
    '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 4c2 1 3 2 3 5"/>',
  inbox: '<path d="M5 4h14l3 10v5H2v-5L5 4Z"/><path d="M2 14h6l2 3h4l2-3h6"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  steps: '<path d="M4 19V9h5m0 10V5h5m0 14V2h5v17"/>',
  sliders: '<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="m9 3 1-1h4l1 3 3 1 3 2v3l-2 2 1 3-2 3-3-1-2 3h-3l-2-3-3 1-2-3 1-3-2-2V8l3-2 3-1 1-2Z"/>',
  repeat: '<path d="M4 10V8a3 3 0 0 1 3-3h12l-3-3m4 12v2a3 3 0 0 1-3 3H5l3 3"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  note: '<path d="M5 3h14v14l-4 4H5V3Zm9 18v-5h5M8 8h8m-8 4h6"/>',
  bell: '<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5l-2 3Zm5 3a2 2 0 0 0 4 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m3 6 9 7 9-7"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M3 16v5h18v-5"/>',
  edit: '<path d="m4 16 12-12 4 4L8 20l-5 1 1-5ZM13 7l4 4"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5m-18 5 9 5 9-5"/>',
  flag: '<path d="M5 22V3m0 1c5-4 10 4 15 0v10c-5 4-10-4-15 0"/>',
  alert: '<path d="m12 3 10 17H2L12 3Zm0 6v5m0 2v1"/>',
  pin: '<path d="m7 4 13 0-2 5 1 5H8m5 0-3 7"/>',
};
export function icon(name, cls = '') {
  return (
    '<svg class="icon ' +
    H(cls) +
    '" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[name] || '') +
    '</svg>'
  );
}
export function mark() {
  return '<svg class="brand-mark" aria-hidden="true" width="34" height="34" viewBox="0 0 128 128">' +
    '<use href="/icons/samdag.svg#tile"></use><use class="brand-stroke" href="/icons/samdag.svg#stroke"></use><use class="brand-sun" href="/icons/samdag.svg#sun"></use></svg>';
}
export const navs = [
  ['today', 'Today'],
  ['calendar', 'Calendar'],
  ['tasks', 'To-dos'],
];
export function btn(label, action, options = {}) {
  const { cls = 'button', id = '', value = '', glyph = '', disabled = false, title = '' } = options;
  return (
    '<button type="button" class="' +
    H(cls) +
    '" data-action="' +
    H(action) +
    '" data-id="' +
    H(id) +
    '" data-value="' +
    H(value) +
    '"' +
    (disabled ? ' disabled' : '') +
    (title ? ' aria-label="' + H(title) + '" title="' + H(title) + '"' : '') +
    '>' +
    (glyph ? icon(glyph) : '') +
    H(label) +
    '</button>'
  );
}
export function external(label, url, glyph = 'external', cls = 'button') {
  try {
    const link = new URL(url);
    if (!['https:', 'http:', 'webcal:', 'mailto:'].includes(link.protocol)) return '';
  } catch {
    return '';
  }
  return (
    '<a class="' +
    H(cls) +
    '" href="' +
    H(url) +
    '" target="_blank" rel="noopener noreferrer">' +
    icon(glyph) +
    H(label) +
    '</a>'
  );
}
export function dateLabel(date, options = { weekday: 'long', month: 'long', day: 'numeric' }) {
  if (!date) return '';
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(
    new Date(date.slice(0, 10) + 'T12:00:00Z'),
  );
}
export const shortDate = (d) => dateLabel(d, { weekday: 'short', day: 'numeric', month: 'short' });
export const hm = (t) =>
  String(t || '').includes('T') ? String(t).slice(11, 16) : /^\d{2}:\d{2}$/.test(t || '') ? t : '';
// A household wall time is already in its intended zone. UTC here preserves its
// hour and minute while Intl supplies the device's preferred clock and digits.
const clockFormatter = new Intl.DateTimeFormat(undefined, {
  timeStyle: 'short',
  timeZone: 'UTC',
});
function clockDate(value) {
  const raw = hm(value);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(raw) ? new Date('2000-01-01T' + raw + ':00Z') : null;
}
export function displayTime(value) {
  const date = clockDate(value);
  return date ? clockFormatter.format(date) : '';
}
export function heroClock(value) {
  const date = clockDate(value);
  return date
    ? clockFormatter
        .formatToParts(date)
        .map((part) =>
          part.type === 'dayPeriod'
            ? '<span class="clock-period">' + H(part.value) + '</span>'
            : H(part.value),
        )
        .join('')
    : 'All day';
}
export function displayDateTime(value) {
  if (!value) return '';
  if (/^\d{2}:\d{2}$/.test(value)) return displayTime(value);
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  return [shortDate(value), displayTime(value)].filter(Boolean).join(' · ');
}
export function otherZone(zone) {
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && new Intl.DateTimeFormat(undefined, { timeZone: zone }).resolvedOptions().timeZone !== local
    ? zone
    : '';
}
export const privacyLink = '<a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy notice</a>';
export const googleSignInButton = '<button type="button" class="button google-signin" data-action="signin"><img src="/icons/google-signin.svg" width="20" height="20" alt="">Continue with Google</button>';
export function atLocal(now, zone) {
  const f = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return f.format(new Date(now || Date.now())).replace(' ', 'T');
}
export function personName(s, id) {
  return (
    (s.people || []).find((p) => p.id === id)?.name ||
    (id === 'both' || id === 'all' ? 'Everyone' : id) ||
    'Everyone'
  );
}
export function ids(doc) {
  if (Array.isArray(doc?.personIds)) return doc.personIds.length ? doc.personIds : ['both'];
  return [doc?.personId || doc?.person || doc?.kid || 'both'];
}
export function who(s, doc) {
  return ids(doc)
    .map((id) => personName(s, id))
    .join(' & ');
}
export function tone(s, id) {
  return ['moss', 'rose', 'ocean', 'sand', 'plum'][
    Math.max(
      0,
      (s.people || []).findIndex((p) => p.id === id),
    ) % 5
  ];
}
export function colorStyle(s, id) {
  const p = s.people?.find((row) => row.id === id);
  const color = p?.color || p?.colour;
  return /^#[0-9a-f]{6}$/i.test(color || '') ? ' style="background-color:' + color + '"' : '';
}
export function chips(s, doc) {
  return ids(doc)
    .map(
      (id) =>
        '<span class="person ' +
        tone(s, id) +
        '"><i' +
        colorStyle(s, id) +
        '></i>' +
        H(personName(s, id)) +
        '</span>',
    )
    .join(' ');
}
export function options(items, val) {
  return items
    .map(
      ([id, n]) =>
        '<option value="' + H(id) + '"' + (id === val ? ' selected' : '') + '>' + H(n) + '</option>',
    )
    .join('');
}
export function personOptions(s, id) {
  return options([['both', 'Everyone'], ...(s.people || []).map((p) => [p.id, p.name])], id);
}
export function rowButton(title, detail, action, id = '', glyph = 'chevron', value = '') {
  return (
    '<button type="button" class="link-row" data-action="' +
    H(action) +
    '" data-id="' +
    H(id) +
    '" data-value="' +
    H(value) +
    '"><span><strong>' +
    H(title) +
    '</strong>' +
    (detail ? '<small>' + H(detail) + '</small>' : '') +
    '</span>' +
    icon(glyph) +
    '</button>'
  );
}
export function empty(title, body = '', glyph = 'calendar') {
  return (
    '<div class="empty"><span>' +
    icon(glyph) +
    '</span><div><strong>' +
    H(title) +
    '</strong>' +
    (body ? '<p>' + H(body) + '</p>' : '') +
    '</div></div>'
  );
}
export const canEdit = (s) =>
  ['owner', 'adult', 'caregiver', 'editor', 'admin', 'parent'].includes(s.role) ||
  (s.mode === 'demo' && s.role !== 'viewer');
export const isOwner = (s) => ['owner', 'admin'].includes(s.role);
export function field(label, name, { type = 'text', value = '', required = false, attrs = '' } = {}) {
  return (
    '<label class="field">' +
    H(label) +
    '<input type="' +
    H(type) +
    '" name="' +
    H(name) +
    '" value="' +
    H(value) +
    '"' +
    (required ? ' required' : '') +
    ' ' +
    attrs +
    '></label>'
  );
}
export function selectField(label, name, opts) {
  return (
    '<label class="field">' +
    H(label) +
    '<select aria-label="' +
    H(label) +
    '" name="' +
    H(name) +
    '">' +
    opts +
    '</select></label>'
  );
}
export function textarea(label, name, value = '', placeholder = '', maxLength) {
  return (
    '<label class="field">' +
    H(label) +
    '<textarea rows="3" aria-label="' +
    H(label) +
    '" name="' +
    H(name) +
    '" placeholder="' +
    H(placeholder) +
    (maxLength ? '" maxlength="' + Number(maxLength) : '') +
    '">' +
    H(value) +
    '</textarea></label>'
  );
}
export const submit = (label, cls = 'primary') =>
  '<button class="button ' + cls + '" type="submit">' + H(label) + '</button>';
export const mapLink = (place) =>
  place ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(place) : '';
export function itemKey(r) {
  return r.occurrenceId || r.id;
}
export function section(title, contents) {
  return '<section class="section"><h3>' + H(title) + '</h3>' + contents + '</section>';
}
