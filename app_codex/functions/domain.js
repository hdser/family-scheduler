import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Problem, label, requireThat, validDate } from '../shared/records.js';
export {
  Problem, requireThat, id, label, validDate, collections, cleanFields, complete,
  mergePatch, patchAttendance, applyRecordEdit,
} from '../shared/records.js';

export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const opaque = (size = 32) => randomBytes(size).toString('base64url');
export const nowISO = () => new Date().toISOString();
export function forwardingDomain() {
  const domain = process.env.FORWARD_DOMAIN?.trim().toLowerCase();
  return domain && /^[a-z\d.-]+\.[a-z]+$/i.test(domain) ? domain : '';
}
export function email(value) {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  requireThat(
    normalized.length < 255 && /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(normalized),
    400,
    'Enter a valid email address.',
  );
  return normalized;
}
export function zone(value) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: label(value, 80) });
  } catch {
    throw new Problem(400, 'Choose a valid time zone.');
  }
  return value;
}
export function signedBody(secret, timestamp, raw, signature, now = Date.now()) {
  if (
    !secret ||
    !Number.isSafeInteger(Number(timestamp)) ||
    Math.abs(now - Number(timestamp)) > 300000 ||
    !/^[a-f0-9]{64}$/.test(signature || '')
  )
    return false;
  const mac = createHmac('sha256', secret)
    .update(String(timestamp) + '.')
    .update(raw)
    .digest();
  return timingSafeEqual(mac, Buffer.from(signature, 'hex'));
}
const norm = (v) =>
  String(v || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export function suggest(candidate, rows) {
  const fields = candidate.fields;
  const title = norm(fields.title || fields.label);
  const date = String(fields.start || fields.date || fields.due || '').slice(0, 10);
  const people = (fields.personIds || (fields.kid ? [fields.kid] : [])).slice().sort().join(',');
  const related = rows.filter(
    (r) =>
      norm(r.title || r.label) === title &&
      (!people || (r.personIds || (r.kid ? [r.kid] : [])).slice().sort().join(',') === people),
  );
  const exact = related.filter(
    (r) => !!date && String(r.start || r.date || r.due || '').slice(0, 10) === date,
  );
  const prior =
    candidate.previousDate && validDate(candidate.previousDate)
      ? related.filter((r) => String(r.start || '').slice(0, 10) === candidate.previousDate)
      : [];
  const matches = prior.length ? prior : exact;
  const target = matches.length === 1 ? matches[0] : null;
  return {
    targetId: target?.id || null,
    suggestedAction: target ? 'update' : 'add',
    ambiguous: matches.length > 1 || (!target && related.length > 0),
    targetBase: target ? Object.fromEntries(Object.keys(fields).map((k) => [k, target[k] ?? null])) : null,
    autoSafe: !target || (target.source !== 'manual' && !target.statusByHand && !target.hidden),
  };
}
export function assertQuota(count, limit = 40) {
  requireThat(count < limit, 429, 'This household has used its 40 imports for the month.');
}

export function quietAt(wall, start, end) {
  if (!start || !end || start === end) return false;
  const clock = wall.slice(11, 16);
  return start < end ? clock >= start && clock < end : clock >= start || clock < end;
}
