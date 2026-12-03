import test from 'node:test';
import assert from 'node:assert/strict';
import { modalContent, submitFlow } from '../web/flows.js';
import { canFillImport, selectImportImages, submitImageImport } from '../web/image-import.js';
import { onboarding, shell } from '../web/screens.js';

const state = {
  spark: true, mode: 'firebase', role: 'owner', online: true,
  user: { uid: 'parent', email: 'parent@example.com', emailVerified: true },
  household: { id: 'birch', name: 'Birch family', timezone: 'Europe/Stockholm' },
  people: [{ id: 'alva', name: 'Alva', kind: 'child' }],
  events: [], clubs: [], routine: [], timetable: [], breaks: [], todos: [], members: [], settings: {},
  now: '2026-10-17T05:30:00Z',
};
const ui = { view: 'today', person: 'all', date: '2026-10-17' };
const modal = (s, name) => modalContent(s, ui, { name })[1];
const hasAction = (html, action) => html.includes('data-action="' + action + '"');

test('free-plan household screens offer working settings, calendar export and offline access', (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
  t.after(() => descriptor ? Object.defineProperty(globalThis, 'localStorage', descriptor) : delete globalThis.localStorage);

  const full = { ...state, spark: false };
  for (const role of ['owner', 'adult', 'viewer']) {
    const s = { ...state, role };
    const settings = modal(s, 'settings');
    for (const action of ['people', 'clubs', 'fixtures', 'devices', 'signout', 'account']) assert.ok(hasAction(settings, action), action);
    assert.equal(hasAction(settings, 'export'), role === 'owner');
    for (const action of ['widgets', 'forwarding', 'feeds']) assert.equal(hasAction(settings, action), false);
    assert.ok(hasAction(modal(s, 'devices'), 'trusted-device'));
    assert.equal(hasAction(modal(s, 'devices'), 'device'), false);
    assert.equal(hasAction(modal(s, 'calendar-settings'), 'fixtures'), true);
    assert.equal(hasAction(modal(s, 'calendar-settings'), 'feeds'), false);
    const home = shell(s, ui);
    assert.equal(hasAction(home, 'inbox'), false);
    assert.equal(hasAction(home, 'add'), role !== 'viewer');
    assert.equal(hasAction(modal(s, 'account'), 'leave-household'), role !== 'owner');
    assert.match(modal(s, 'account'), /Delete my account/);
  }
  assert.ok(hasAction(modal(full, 'settings'), 'widgets'));
  assert.ok(hasAction(modal(full, 'settings'), 'forwarding'));
  assert.ok(hasAction(modal(full, 'settings'), 'feeds'));
  assert.ok(hasAction(shell(full, ui), 'inbox'));
});

test('Google and email sign-in are available from the home screen and an invitation', () => {
  const signedOut = { ...state, user: null, household: null, role: null };
  for (const link of [{}, { invite: 'example-invite' }]) {
    const entry = onboarding(signedOut, link);
    assert.ok(hasAction(entry, 'signin'));
    assert.match(entry, /Continue with Google/);
    assert.ok(hasAction(entry, 'auth'));
    assert.match(entry, /Continue with email/);
    assert.equal(hasAction(entry, 'accept-invite'), false);
  }
});

test('a signed-in user can delete their account before creating a household', () => {
  const signedIn = { ...state, household: null, role: null };
  const setup = onboarding(signedIn, {});
  assert.match(setup, /parent@example\.com/);
  assert.ok(hasAction(setup, 'account'));
  assert.ok(hasAction(setup, 'signout'));
  assert.match(modal(signedIn, 'account'), /Delete my account/);
  assert.equal(hasAction(modal(signedIn, 'account'), 'leave-household'), false);
});

test('a parent who opened the email form can choose Google without entering credentials', () => {
  const entry = modal({ ...state, household: null, user: null, role: null }, 'auth');
  assert.ok(hasAction(entry, 'signin'));
  assert.match(entry, /Continue with Google/);
  assert.match(entry, /data-form="email-auth"/);
  assert.match(entry, /Create account/);
});

test('account deletion confirmation names the account, and a stale session can verify with its own provider', () => {
  const confirm = modalContent(state, ui, { name: 'confirm-deletion', id: state.user.uid })[1];
  assert.match(confirm, /parent@example\.com/);
  assert.match(confirm, /only member/);
  assert.ok(hasAction(confirm, 'confirm-account-deletion'));
  assert.ok(hasAction(confirm, 'back'));
  assert.doesNotMatch(confirm, /type="password"/);
  for (const providerId of ['google.com', 'password']) {
    const s = { ...state, user: { ...state.user, providerData: [{ providerId }] } };
    const reauth = modal(s, 'verify-deletion');
    assert.equal(hasAction(reauth, 'verify-deletion-google'), providerId === 'google.com');
    assert.equal(reauth.includes('data-form="verify-deletion"'), providerId === 'password');
    assert.equal(hasAction(reauth, 'confirm-account-deletion'), false);
  }
});

test('a provider collision asks for the password of the matching account during invitation sign-in', () => {
  const signedOut = { ...state, user: null, household: null, role: null, googleLinkEmail: 'parent@example.com' };
  const html = onboarding(signedOut, { invite: 'example-invite' });
  assert.match(html, /parent@example\.com/);
  assert.match(html, /data-form="connect-google"/);
  assert.match(html, /type="password"/);
  assert.match(html, /<input(?=[^>]+type="email")(?=[^>]+readonly)(?=[^>]+value="parent@example\.com")[^>]*>/);
  assert.doesNotMatch(html, /Accept invitation<\/button>/);
  assert.ok(hasAction(html, 'cancel-google-link'));
});

test('one or four shared photos remain local while the parent enters the event', async () => {
  const files = ['Party invitation', 'IMG_20261201', 'Screenshot 2026', 'scan'].map(
    (name) => new File(['image'], name + '.png', { type: 'image/png' }),
  );
  for (const online of [true, false]) {
    const s = { ...state, online };
    for (const count of [1, 4]) {
      const images = files.slice(0, count);
      const m = { name: 'import', shareId: 'draft-id', draft: { files: images, personId: 'alva' } };
      const form = { elements: { text: { value: 'Remember the kit' } } };
      let entry;
      await submitImageImport({ store: {}, s, u: ui, m, open: (next) => { entry = next; } }, form);
      assert.equal(entry.name, 'calendar-entry');
      assert.equal(entry.value, 'events');
      assert.equal(entry.shareId, 'draft-id');
      assert.deepEqual(entry.sourceImages, images);
      assert.deepEqual(entry.entryDrafts.events, { title: 'Party invitation', notes: 'Remember the kit', personIds: ['alva'] });
      assert.match(modalContent(s, ui, m)[1], /Enter details/);
      assert.doesNotMatch(modalContent(s, ui, m)[1], /Anthropic|import service/i);
    }
  }
  for (const invalid of [[...files, files[0]], [new File(['data'], 'notice.pdf', { type: 'application/pdf' })]]) {
    const source = { files: invalid, value: 'selection' }, m = {};
    assert.throws(() => selectImportImages(source, m), /up to four/i);
    assert.deepEqual(m.pickedFiles, []);
    assert.equal(source.value, '');
  }
});

test('shared text fills a local review form with the selected person, date and times', async (t) => {
  const m = { name: 'import', shareId: 'shared-text', draft: {} };
  const text = 'Tomorrow there is a party for Alva from 5pm to 8pm in Mapleford';
  assert.ok(canFillImport(state, m, text));
  assert.equal(canFillImport({ ...state, spark: false }, m, text), false);
  // Node's native FormData does not accept a browser form.
  const browserFormData = globalThis.FormData;
  globalThis.FormData = class extends Map {
    constructor(form) { super(Object.entries(form.fields)); }
  };
  t.after(() => { globalThis.FormData = browserFormData; });
  const form = { dataset: { form: 'import' }, fields: { text } };
  let entry;
  await submitFlow({ store: {}, s: state, u: ui, m, open: (next) => { entry = next; } }, form);
  assert.equal(entry.shareId, 'shared-text');
  assert.equal(entry.name, 'calendar-entry');
  const fields = entry.entryDrafts.events;
  assert.equal(fields.start, '2026-10-18T17:00');
  assert.equal(fields.end, '2026-10-18T20:00');
  assert.equal(fields.place, 'Mapleford');
  assert.deepEqual(fields.personIds, ['alva']);
});
