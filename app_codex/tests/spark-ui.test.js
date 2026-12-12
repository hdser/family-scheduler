import test from 'node:test';
import assert from 'node:assert/strict';
import { modalContent, submitFlow } from '../web/flows.js';
import { canFillImport, selectImportImages, submitImageImport } from '../web/image-import.js';
import { onboarding, shell } from '../web/screens.js';
import { gmailFilterXml } from '../web/gmail-filter.js';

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
const settingsPages = s => ['family','files','connections','device'].map(id =>
  modalContent(s, ui, {name:'settings-group',id})[1]).join('');
const hasAction = (html, action) => html.includes('data-action="' + action + '"');

test('free-plan household screens offer working settings, calendar export and offline access', (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
  t.after(() => descriptor ? Object.defineProperty(globalThis, 'localStorage', descriptor) : delete globalThis.localStorage);

  const full = { ...state, spark: false };
  for (const role of ['owner', 'adult', 'viewer']) {
    const s = { ...state, role };
    const settings = settingsPages(s);
    for (const action of ['people', 'clubs', 'fixtures', 'devices', 'signout', 'account']) assert.ok(hasAction(settings, action), action);
    assert.equal(hasAction(settings, 'export'), role === 'owner');
    for (const action of ['widgets', 'feeds']) assert.equal(hasAction(settings, action), false);
    assert.equal(hasAction(settings, 'forwarding'), role !== 'viewer');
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
  assert.ok(hasAction(settingsPages(full), 'widgets'));
  assert.ok(hasAction(settingsPages(full), 'forwarding'));
  assert.match(settingsPages(full), />Email forwarding</);
  for (const local of [state, { ...state, spark: false, mode: 'demo' },
    { ...full, settings: { forwardingAvailable: false } }]) {
    const settings = settingsPages(local);
    assert.match(settings, />Add from email</);
    assert.match(settings, />Email forwarding</);
    assert.match(settings, /No receiving address/);
  }
  assert.ok(hasAction(settingsPages(full), 'feeds'));
  assert.ok(hasAction(shell(full, ui), 'inbox'));
});

test('email setup exposes only actions that the current member and service support', () => {
  const addr = 'test@forward.example.org', code = '86753099';
  const connected = { ...state, spark: false, settings: { address: addr, forwardingAvailable: true,
    verification: { code, url: 'https://mail-settings.google.com/mail/vf-test', expiresAt: Date.now() + 60000 } } };
  for (const s of [state, { ...state, mode: 'demo', spark: false }, { ...connected, settings: { forwardingAvailable: false, address: addr } }]) {
    const status = modal(s, 'forwarding');
    assert.match(status, /This household has no forwarding address\./);
    assert.match(status, />Add from email</);
    assert.equal(hasAction(status, 'alias'), false);
    assert.equal(hasAction(status, 'copy'), false);
    assert.equal(hasAction(status, 'gmail-forwarding'), false);
    assert.ok(!status.includes(addr));
    const form = modalContent(s, ui, { name: 'describe', value: 'email' })[1];
    assert.match(form, /<textarea\b/);
    assert.match(form, />Email message</);
    assert.match(form, />Find events and to-dos</);
    assert.ok(hasAction(form, 'forwarding'));
  }
  assert.ok(hasAction(modal({ ...connected, settings: {} }, 'forwarding'), 'refresh-forwarding'));
  const setupNeeded = modal({ ...connected, settings: { address: '' } }, 'forwarding');
  assert.match(setupNeeded, /Create forwarding address/);
  assert.match(setupNeeded, />Add from email</);
  const address = modal(connected, 'forwarding');
  assert.ok(address.includes('value="' + addr + '"'));
  assert.match(address, /Copy address/);
  assert.ok(hasAction(address, 'gmail-forwarding'));
  assert.ok(hasAction(address, 'alias'));
  assert.match(address, /Trusted senders/);
  assert.doesNotMatch(modal({ ...connected, role: 'adult' }, 'forwarding'), /Trusted senders/);
  const setup = modal(connected, 'gmail-forwarding');
  assert.match(setup, /#settings\/fwdandpop/);
  assert.match(setup, /#settings\/filters/);
  assert.match(setup, /Copy code/);
  assert.ok(setup.includes(code));
  assert.ok(hasAction(setup, 'refresh-forwarding'));
  assert.match(setup, /data-form="gmail-filter"/);
  for (const different of [
    { ...connected, role: 'viewer' },
    { ...connected, settings: { address: addr, verification: { code, expiresAt: Date.now() - 10 } } },
    { ...connected, settings: { address: addr, verification: null } },
  ]) assert.ok(!modal(different, 'gmail-forwarding').includes(code));
});

test('a Gmail filter has one literal sender and one verified forwarding destination', () => {
  const to = 'family-test@forward.example.org';
  const xml = gmailFilterXml("coach's&school+u12@club.example", to);
  assert.ok(xml.includes('<apps:property name="from" value="coach&#39;s&amp;school+u12@club.example"/>'));
  assert.ok(xml.includes('<apps:property name="forwardTo" value="' + to + '"/>'));
  assert.equal(xml.match(/<entry>/g).length, 1);
  assert.equal(xml.match(/<apps:property /g).length, 2);
  for (const invalid of ['', '*@club.example', '@club.example', 'coach@example.com OR head@example.com',
    'coach@example.com,head@example.com', 'Coach <coach@example.com>', 'coach@-club.example',
    '{coach@example.com}', 'coach@club..example', 'team..notices@club.example', 'coach@club.example/'])
    assert.throws(() => gmailFilterXml(invalid, to), /one sender/);
  assert.throws(() => gmailFilterXml('team@club.example', ''), /receiving address/);
});

test('a configured Spark installation offers the owner a Gmail chooser and exposes only the connected local address', () => {
  const ready = { ...state, gmailAvailable: true };
  const setup = modal(ready, 'forwarding');
  assert.match(setup, /Connect the Gmail inbox/);
  assert.doesNotMatch(setup, /accounts\.google\.com\/signup/);
  assert.match(setup, /data-form="connect-family-mail"/);
  assert.equal(hasAction(setup, 'copy'), false);
  assert.match(setup, /Existing Gmail tag \(optional\)/);
  assert.doesNotMatch(setup, /name="gmailTag"[^>]+value="[^"]+"/);
  const address = 'fictional+family-test@gmail.com';
  const connected = { ...ready, settings: { gmailForwarding: { address, status: 'connected' } } };
  const owner = modal(connected, 'forwarding');
  assert.ok(!owner.includes(address));
  assert.ok(!hasAction(owner, 'copy'));
  assert.ok(modal(connected, 'gmail-forwarding').includes('value="' + address + '"'));
  for (const action of ['gmail-forwarding', 'forwarded-mail', 'gmail-disconnect']) assert.ok(hasAction(owner, action), action);
  assert.equal(hasAction(owner, 'gmail-connect'), false);
  assert.ok(!modal({ ...ready, settings: { gmailForwarding: { address, status: 'pending' } } }, 'forwarding').includes(address));
  for (const role of ['viewer', 'adult']) {
    const otherMember = modal({ ...connected, role }, 'forwarding');
    assert.match(otherMember, /Ask the household owner/);
    assert.ok(!otherMember.includes(address));
    for (const action of ['gmail-connect', 'gmail-disconnect', 'forwarded-mail', 'copy'])
      assert.equal(hasAction(otherMember, action), false);
    const shared = modal({ ...ready, role, privateFamily: true, settings: { familyForwardingAddress: address } }, 'forwarding');
    assert.ok(shared.includes('value="' + address + '"'));
    assert.ok(hasAction(shared, 'copy'));
    for (const action of ['gmail-connect', 'gmail-disconnect', 'forwarded-mail']) assert.equal(hasAction(shared, action), false);
  }
  assert.match(modal({ ...ready, online: false }, 'forwarding'), /disabled>Connect family Gmail/);
  assert.ok(!modal({ ...connected, gmailAvailable: false }, 'forwarding').includes(address));
  assert.ok(!modal({ ...connected, mode: 'demo' }, 'forwarding').includes(address));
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
      const form = { elements: { text: { value: 'Remember the kit' }, imageDescription: { value: 'Only use the invitation' } } };
      let entry;
      await submitImageImport({ store: {}, s, u: ui, m, open: (next) => { entry = next; } }, form, {name:'manualImage'});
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
  assert.ok(canFillImport({ ...state, spark: false }, m, text), 'The rules reader also works in a full-service household');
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
