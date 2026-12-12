import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEmailEvents } from '../shared/email-events.js';

const options = { today: '2026-12-03', people: [{ id: 'mira', name: 'Mira' }] };
const read = text => parseEmailEvents(text, options);
const brief = row => [row.collection, row.fields.title, row.fields.start || row.fields.due, row.fields.end];

test('whole Swedish notice separates a tournament, kiosk shift and answer deadline from greeting and signature', () => {
  const block = 'Hej alla föräldrar! Vintercupen 2026 närmar sig. Vintercupen spelas 26–29 december i Nordhallen. ' +
    'Kioskpass: 27 december kl. 16.30–18.30 i Nordhallen. Svara senast 4 december.';
  const rows = read(block + '\nMed vänliga hälsningar,\nMira\nTelefon: 072-111 11 11');
  assert.deepEqual(rows.map(brief), [
    ['events', 'Vintercupen', '2026-12-26', '2026-12-29'],
    ['events', 'Kioskpass', '2026-12-27T16:30', '2026-12-27T18:30'],
    ['todos', 'Svara · Vintercupen 2026', '2026-12-04', undefined],
  ]);
  assert.deepEqual(rows.map(r => r.needsReview), [[], [], []]);
  assert.deepEqual(rows.slice(0, 2).map(r => r.fields.place), ['Nordhallen', 'Nordhallen']);
  assert.equal(rows[2].relatedTitle, 'Vintercupen 2026');
  assert.ok(rows.every(r => !r.fields.personIds.length && !('notes' in r.fields)));
  assert.doesNotMatch(JSON.stringify(rows), /072-|hälsningar|föräldrar/iu);
});

test('the subject names the event and the original sending date anchors relative dates in a forwarded message', () => {
  const input = 'FYI\n---------- Forwarded message ----------\nFrom: Mira <mira@example.org>\n' +
    'Subject: Re: Spring trip\nDate: Tue, 20 May 2025 09:00:00 +0200\nTo: Mira\n\nDear families,\n' +
    'Our trip is tomorrow at 9am at Maple Museum. Please reply by May 20, 2025.\n' +
    'On 18 May, someone wrote:\nThe trip was on 22 May.';
  const [event, reply] = read(input);
  assert.deepEqual(brief(event), ['events', 'Spring trip', '2025-05-21T09:00', null]);
  assert.equal(event.fields.place, 'Maple Museum');
  assert.deepEqual(event.fields.personIds, []);
  assert.equal(reply.fields.due, '2025-05-20');
  assert.equal(reply.relatedTitle, 'Spring trip');
  assert.doesNotMatch(JSON.stringify(read(input)), /mira@example|22 May|09:00:00/u);
});

test('dates in rows, time ranges, repeated lines and shift choices stay attached to their own items', () => {
  const text = 'Ämne: Fjällcupen 2026\n\nCupen spelas mellan den 26 och 29 december.\n' +
    'Vi ska bemanna kiosken:\n27/12 08.00–10.00\n28/12 10.00–12.00\n27/12 08.00–10.00\n' +
    'Kioskpass 29/12 kl. 12.30–15.30 eller 15.30–17.30.\nVi behöver era svar senast 4/12.';
  const rows = read(text);
  assert.equal(rows.length, 6);
  assert.equal(rows[0].fields.end, '2026-12-29');
  assert.deepEqual(rows.slice(1, 5).map(r => [r.fields.title, r.fields.start, r.fields.end, !!r.fields.optional]), [
    ['Kioskpass', '2026-12-27T08:00', '2026-12-27T10:00', false],
    ['Kioskpass', '2026-12-28T10:00', '2026-12-28T12:00', false],
    ['Kioskpass', '2026-12-29T12:30', '2026-12-29T15:30', true],
    ['Kioskpass', '2026-12-29T15:30', '2026-12-29T17:30', true],
  ]);
  assert.equal(rows[5].fields.due, '2026-12-04');
});

test('ambiguous and missing dates stay blank, including ambiguous numeric dates in English', () => {
  for (const text of ['Practice on December 27 or December 29 at 16:00.', 'The meeting on 4/12 at 16:00.', 'Practice starts at 16:00.', 'Practice on 30 February.']) {
    const [row] = read(text);
    assert.ok(row, text);
    assert.equal(row.fields.start, '', text);
    assert.ok(row.needsReview.length, text);
  }
  assert.equal(read('Skolavslutning den 4/12 kl. 10.30 i Aulan.')[0].fields.start, '2026-12-04T10:30');
  const [alternatives] = read('Practice on December 27 or December 29 at 16:00.');
  assert.deepEqual(alternatives.dateOptions, ['2026-12-27', '2026-12-29']);
  assert.equal(alternatives.startTime, '16:00');
});

test('body-only relative dates remain unresolved across reopening on different days, with any clocks retained', () => {
  const message = 'Hej föräldrar! Lagträning imorgon kl. 17.30–18.30 i Nordhallen.';
  const [row] = read(message);
  assert.equal(row.fields.start, '');
  assert.equal(row.startTime, '17:30');
  assert.equal(row.endTime, '18:30');
  assert.match(row.needsReview.join(' '), /sent date/);
  assert.deepEqual(parseEmailEvents(message, { ...options, today: '2026-12-04' }), [row]);
});

test('newsletters, subject-only dates, old replies, recurrence and cancellations do not create new one-off events', () => {
  for (const text of ['Subject: Team newsletter\n\nThanks for reading! This issue was published December 1.',
    'Subject: Practice on December 29\nFrom: Mira <mira@example.org>',
    'See the attached schedule.\nOn Dec 2 someone wrote:\nPractice on Dec 3.',
    'Practice every Friday from January 1, 2027 at 16:00.',
    'Practice on December 9 was cancelled.',
    'Subject: Practice cancelled\n\nPractice on December 19 at 16:00.']) {
    assert.deepEqual(read(text), [], text);
  }
});

test('explicit multi-day and separate date lists retain different meanings across the year boundary', () => {
  assert.deepEqual(read('Winter tournament December 30–January 2 at North Hall.').map(brief),
    [['events', 'Winter tournament', '2026-12-30', '2027-01-02']]);
  assert.deepEqual(read('Practice on 26, 28 and 29 December.').map(r => r.fields.start),
    ['2026-12-26', '2026-12-28', '2026-12-29']);
});

test('single English input keeps the familiar event date, place, title and person', () => {
  const [row] = read('Basketball practice for Mira on 2031-02-04 from 16:00 to 18:00 at Maple Hall');
  assert.deepEqual(row.fields, { title: 'Basketball practice', kind: 'training', start: '2031-02-04T16:00',
    end: '2031-02-04T18:00', personIds: ['mira'], place: 'Maple Hall' });
  assert.deepEqual(row.needsReview, []);
});

test('calendar timestamps stay in household wall time, including a date change across midnight', () => {
  const [floating] = read('Practice from 2026-12-27T16:30 to 2026-12-27T18:30 at Birch Hall');
  assert.equal(floating.fields.start, '2026-12-27T16:30');
  assert.equal(floating.fields.end, '2026-12-27T18:30');
  const [converted] = parseEmailEvents('Training from 2026-12-26T23:15:00Z to 2026-12-27T01:00:00Z at Birch Hall',
    { ...options, timezone: 'Europe/Stockholm' });
  assert.equal(converted.fields.start, '2026-12-27T00:15');
  assert.equal(converted.fields.end, '2026-12-27T02:00');
  assert.deepEqual(converted.needsReview, []);
});

test('a ticket purchase timestamp creates no event or task in either mail reader', async () => {
  const { extractSchedule } = await import('../shared/ai-extract.js');
  const { parseImageNotice } = await import('../shared/image-notice.js');
  const purchase = 'Kvitto på ditt köp - Example Handboll - Example HK\n\nKöpdatum: 12 december 2026 kl. 13.44\nMatchbiljett\nTotalt: 180 SEK';
  for (const text of [purchase, 'Ämne: ' + purchase, 'Subject: Fwd: ' + purchase,
    'Subject: Your receipt for Winter Cup\n\nPurchase date: December 12, 2026 at 13:44.']) {
    assert.deepEqual(read(text), []);
    assert.deepEqual(parseImageNotice(text, options), []);
    assert.deepEqual(await extractSchedule({input:{text}, context:options, request:assert.fail}), []);
  }
});

test('a ticket can give a separate match date and an outstanding deadline', () => {
  const receipt = 'Subject: Receipt - East - West\n\nPurchase date: December 12, 2026 at 13:44.\n' +
    'The match starts on December 13, 2026 at 14:00.\nPayment due by December 15, 2026.';
  assert.deepEqual(read(receipt).map(brief), [
    ['events', 'East - West', '2026-12-13T14:00', null],
    ['todos', 'Payment · East - West', '2026-12-15', undefined],
  ]);
  assert.equal(read('Subject: Winter Cup\n\nPractice on December 13, 2026 at 14:00. Bring your receipt.')[0].fields.start, '2026-12-13T14:00');
});
