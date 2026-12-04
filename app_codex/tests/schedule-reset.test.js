import assert from 'node:assert/strict';
import test from 'node:test';
import { applyRemoteReset, previewRemoteReset, resetCollections, validateResetBatch } from '../shared/schedule-reset.js';
import { demoResetTargets, matchingResetTargets, privateResetTargets, resetDemo, resetPrivateBatch, resetReview } from '../web/schedule-reset.js';

const original = () => ({
  people: [{ id: 'a', name: 'Fictional child' }], clubs: [{ id: 'c', name: 'Example club' }], teamSymbols: [{ id: 'crest' }],
  events: [{ id: 'skip', cancelsRoutine: 'weekly' }, { id: 'match', title: 'Fictional fixture' }],
  routine: [{ id: 'weekly', yieldsTo: 'practice' }], timetable: [{ id: 'shift', date: '2026-10-25' }],
  breaks: [{ id: 'break' }], todos: [{ id: 'task', done: true }], inbox: [{ id: 'review' }],
});

test('a reviewed reset covers the schedule, keeps family identity/assets and preserves concurrent edits on retry', async () => {
  const data = original(), raw = demoResetTargets(data), review = await resetReview(raw);
  assert.deepEqual(new Set(review.map(r => r.collection)), new Set(resetCollections));
  assert(review.every(row => /^[a-f0-9]{64}$/.test(row.token)));
  data.events[1].place = 'New place'; data.events.push({ id: 'new' });
  const matched = await matchingResetTargets(review, demoResetTargets(data));
  assert.equal(matched.changed, 1);
  assert.deepEqual(resetDemo(data, matched.targets), { changed: 0 });
  assert.deepEqual(resetDemo(data, matched.targets), { changed: 0 });
  assert.deepEqual(data.events.map(row => row.id), ['match','new']);
  for (const name of ['routine','timetable','breaks','todos']) assert.equal(data[name].length, 0);
  for (const name of ['people','clubs','teamSymbols','inbox']) assert.deepEqual(data[name], original()[name]);
});

test('private reset rechecks the owner and rereads changes inside the commit', async () => {
  const rows = Object.entries(original()).flatMap(([collection, list]) => list.map(({id,...data}) => ({collection,id,data})));
  const targets = privateResetTargets(rows);
  const review = await resetReview(targets);
  const selected = (await matchingResetTargets(review, targets)).targets;
  await assert.rejects(resetPrivateBatch({ role:'adult' }, selected), /owner/);
  const session = { role:'owner', async writeBatch(changes) {
    rows.find(row => row.id === 'skip').data.note = 'Just changed';
    for (const change of changes) {
      const row = rows.find(row => row.id === change.id);
      row.data = change.edit(row.data);
    }
  } };
  assert.equal((await resetPrivateBatch(session, selected)).changed, 1);
  assert.equal(rows.find(row => row.id === 'match').data, null);
  assert.equal(rows.find(row => row.id === 'skip').data.note, 'Just changed');
  assert(!targets.some(t => ['people','clubs','teamSymbols'].includes(t.collection)));
});

test('a legacy reset validates collection and compares current full record, including imports without a revision', async () => {
  const data = original();
  const doc = (id, value) => ({ id, ref:id, data:() => value });
  const { targets } = await previewRemoteReset(name => ({ docs:data[name].map(row => doc(row.id,row)) }));
  validateResetBatch(targets);
  for (const group of ['members','teamSymbols','people','clubs','../events'])
    assert.throws(() => validateResetBatch([{...targets[0],collection:group}]));
  assert.throws(() => validateResetBatch([targets[0],targets[0]]));
  data.events[1].notes = 'Another owner changed this after review.';
  data.todos = [];
  const removed = [];
  const result = await applyRemoteReset(targets,
    targets.map(t => doc(t.id,data[t.collection].find(row => row.id === t.id))), ref => removed.push(ref));
  assert.deepEqual(result, { changed: 1 });
  assert.deepEqual(removed.sort(), ['break','shift','skip','weekly']);
});
