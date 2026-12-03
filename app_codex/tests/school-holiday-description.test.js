import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSchoolHoliday } from '../shared/event-description.js';

const people = [
  { id: 'a', name: 'Alva', kind: 'child' }, { id: 't', name: 'Theo', kind: 'kid' },
  { id: 's', name: 'Sam', kind: 'adult' },
];
const parse = (input, overrides = {}) => parseSchoolHoliday(input, { today: '2026-12-03', people, ...overrides });

test('the dictated cross-year school break keeps both dates and children', () => {
  const expected = { label: 'Christmas break', from: '2026-12-18', to: '2027-01-06', who: ['a', 't'] };
  for (const text of [
    'From 18 of december ro 6 of January is school Christmas brrak for Alva and Theo',
    'Alva and Theo have Christmas break from the 18th of December through the 6th of January',
  ]) assert.deepEqual(parse(text), { schoolHoliday: expected, needsReview: [] });
});

test('Swedish descriptions accept inclusive till och med and compact school-week ranges', () => {
  assert.deepEqual(parse('Alva och Theo har jullov från den 18 december till och med den 6 januari.'), {
    schoolHoliday: { label: 'Jullov', from: '2026-12-18', to: '2027-01-06', who: ['a', 't'] }, needsReview: [],
  });
  assert.deepEqual(parse('Sportlov 15–19 februari för Alva'), {
    schoolHoliday: { label: 'Sportlov', from: '2027-02-15', to: '2027-02-19', who: ['a'] }, needsReview: [],
  });
});

test('inclusive date bounds preserve explicit years and the break currently in progress', () => {
  for (const today of ['2026-12-03', '2026-12-24', '2027-01-02']) {
    const { from, to } = parse('School Christmas break December 18 to January 6', { today }).schoolHoliday;
    assert.deepEqual([from, to], ['2026-12-18', '2027-01-06']);
  }
  for (const text of ['Jullov 18 december till 6 januari 2028', 'Jullov 2027-12-18 – 2028-01-06']) {
    const { from, to } = parse(text).schoolHoliday;
    assert.deepEqual([from, to], ['2027-12-18', '2028-01-06']);
  }
  assert.deepEqual(parse('No school tomorrow').schoolHoliday, {
    label: 'School closed', from: '2026-12-04', to: '2026-12-04', who: [],
  });
});

test('alternatives, reversed bounds and ambiguous short dates require manual date selection', () => {
  for (const [text, from, to] of [
    ['School holiday on December 18 or December 19', '', ''],
    ['School break 2026-12-18 to 2026-12-06', '2026-12-18', ''],
    ['School break from December 18', '2026-12-18', ''],
    ['School break until January 6', '', '2027-01-06'],
    ['School break 03/04 to 05/04', '', ''],
    ['School break', '', ''],
  ]) {
    const result = parse(text);
    assert.deepEqual([result.schoolHoliday.from, result.schoolHoliday.to], [from, to], text);
    assert.ok(result.needsReview.length, text);
  }
});

test('unknown, adult and duplicate child names cannot become a whole-school closure silently', () => {
  const duplicate = [...people, { id: 'a2', name: 'Alva', kind: 'child' }];
  for (const [text, who, profiles] of [
    ['Christmas break for Mika and Alva, 18 December to 6 January', ['a'], people],
    ['School break for Sam tomorrow', [], people],
    ['School break for Alva tomorrow', [], duplicate],
  ]) {
    const result = parse(text, { people: profiles });
    assert.equal(result.unresolvedChildren, true, text);
    assert.deepEqual(result.schoolHoliday.who, who, text);
    assert.ok(result.needsReview.length, text);
  }
});

test('events during a holiday and ordinary weekly activities keep the existing event workflow', () => {
  for (const text of [
    'Handball training for Alva during Christmas break on 19 December',
    'Christmas break camp for Alva on 19 December',
    'Jullovsträning för Alva den 19 december', 'Jullov med träning den 19 december',
    'School Christmas concert on December 18', 'No school bus tomorrow',
    'Every Monday until the end of February, Alva has handball training from 16 to 18:30',
  ]) assert.equal(parse(text), null, text);
});
