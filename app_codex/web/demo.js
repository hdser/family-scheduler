import fixture from '../tests/fixtures/autumn-cup.json' with { type: 'json' };
import { localGet, updateLocal } from './local.js';
import { dayKey } from '../shared/schedule.js';
import { parseEventDescription } from '../shared/event-description.js';
import { correctionTargets } from '../shared/event-notice.js';
const key = 'teamsheet-demo-v1';
export function example() {
  const people = [
    ['alva', 'Alva', 'kid', '#8a1c3f'],
    ['theo', 'Theo', 'kid', '#23803f'],
    ['sam', 'Sam', 'adult', '#1971c2'],
    ['robin', 'Robin', 'adult', '#e8590c'],
  ].map(([id, name, kind, color]) => ({ id, name, kind, color, colour: color }));
  const docs = Object.fromEntries(
    Object.entries(fixture)
      .filter(([name]) => name !== 'meta')
      .map(([name, value]) => [name, Object.entries(value).map(([id, row]) => ({ ...row, id }))]),
  );
  return {
    ...docs,
    people,
    household: { id: 'example', name: 'Lindqvist family', timezone: 'Europe/Stockholm' },
    inbox: [],
    members: [],
    settings: { sources: [], used: 0, limit: 40 },
  };
}
function initialDemo() {
  // Earlier browser previews kept the entire schedule in localStorage.
  try {
    return JSON.parse(localStorage.getItem(key)) || example();
  } catch {
    return example();
  }
}
export async function readDemo() {
  return (await localGet(key)) || initialDemo();
}
export function demoJSON(data) {
  // The files belong only to the local record. Exports and the legacy JSON mirror carry schedule data.
  return JSON.stringify(data, (name, value) => name === 'localPhotos' ? undefined : value);
}
export async function updateDemo(change, shareId) {
  const outcome = await updateLocal(key, (saved) => {
    const data = saved || initialDemo();
    return { data, result: change(data) };
  }, shareId ? 'draft:' + shareId : null);
  try {
    localStorage.setItem(key, demoJSON(outcome.data));
  } catch {
    // The durable copy is available even when the cross-tab notification exceeds the storage quota.
  }
  return outcome;
}
export const demoKey = key;
export function demoImport(data, p, now) {
  const text = (p.text || '').trim();
  if (p.images?.length || !text)
    throw Error(
      'Image extraction needs a connected household. In the example, try “Autumn Cup meet 08:15”.',
    );
  if ((data.settings.used || 0) >= 40) throw Error('The example has reached its import allowance.');
  const mentioned = correctionTargets(text, data.events);
  const match = mentioned.length === 1 ? mentioned[0] : null;
  const time = /\b(?:meet(?:ing)?(?: at| time)?|samling)\s*[:=]?\s*(\d{1,2}:\d{2})\b/i.exec(text);
  let fields;
  let reason = 'Review the event details before saving.';
  if (match) {
    fields = { title: match.title, start: match.start };
  } else {
    const today = dayKey(now, data.household.timezone);
    const { needsReview, recurrence, recurrenceIssue, clubName, ...draft } =
      parseEventDescription(text, { today, selectedDate: today, people: data.people });
    if (recurrence || recurrenceIssue)
      throw Error(recurrenceIssue || 'Open Describe an event to review the weekly schedule before saving.');
    fields = clubName ? { ...draft, club: clubName } : draft;
    if (needsReview.length) reason = needsReview.join(' ');
    if (mentioned.length > 1) reason = 'Several calendar entries match this message. Choose which entry to update.';
  }
  if (time) fields.meet = time[1].padStart(5, '0');
  if (match?.kid) fields.kid = match.kid;
  const id = crypto.randomUUID();
  data.inbox.unshift({
    id,
    status: 'review',
    reason,
    title: fields.title,
    createdAt: new Date().toISOString(),
    items: [
      { fields, targetId: match?.id || null, collection: 'events', action: match ? 'update' : 'add' },
    ],
  });
  data.settings.used = (data.settings.used || 0) + 1;
  return { id, status: 'review' };
}
export function applyDemoReview(data, p) {
  const entry = data.inbox.find((i) => i.id === p.id);
  if (!entry) throw Error('This review item is unavailable.');
  if (entry.status === 'applied') return { id: entry.id };
  for (const d of p.decisions || []) {
    if (d.action === 'skip') continue;
    const candidate = entry.items[d.index];
    const fields = { ...candidate.fields, ...d.fields };
    if (!fields.title || !fields.start) throw Error('Enter a title and date.');
    if (d.action === 'update') {
      const old = data.events.find((r) => r.id === (d.targetId || candidate.targetId));
      if (!old) throw Error('Select an existing event.');
      if (fields.meet && old.meet && fields.meet !== old.meet)
        old.changeNote = 'Meeting moved from ' + old.meet;
      Object.assign(old, fields);
    } else data.events.push({ ...fields, id: crypto.randomUUID(), source: 'manual' });
  }
  entry.status = p.decisions?.every((d) => d.action === 'skip') ? 'dismissed' : 'applied';
  return { id: entry.id };
}
