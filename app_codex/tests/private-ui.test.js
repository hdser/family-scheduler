import test from 'node:test';
import assert from 'node:assert/strict';
import { modalContent, submitFlow } from '../web/flows.js';
import { onboarding } from '../web/screens.js';

const state = { spark: true, mode: 'firebase', privateFamily: true, role: 'owner', people: [], clubs: [],
  household: { id: 'opaque', name: 'Fictional household', timezone: 'UTC' }, settings: {} };
const view = (s, name, extra = {}) => modalContent(s, {}, { name, ...extra })[1];

test('private onboarding defaults to device storage and keeps existing account sign-in visible', () => {
  const home = onboarding({ spark: true }, {});
  assert.match(home, /Create a private household/);
  assert.match(home, /Open a private household/);
  assert.match(home, /Existing account[\s\S]+Continue with Google[\s\S]+Continue with email/);
  assert.match(view(state, 'private-create'), /name="storage" value="local" checked/);
  assert.doesNotMatch(view(state, 'private-create'), /type="email"|type="password"/);
  assert.doesNotMatch(onboarding({ spark: true }, { invite: 'legacy' }), /Create a private household/);
});

test('only shared owners can see recovery, sharing, revocation and shared deletion controls', () => {
  const local = view({ ...state, localFamily: true }, 'private-access');
  assert.match(local, /Share across phones/);
  assert.match(local, /Export schedule and logos/);
  assert.doesNotMatch(local, /Show recovery link|Create editor link|Revoke viewer link/);
  const owner = view(state, 'private-access');
  for (const action of ['Show recovery link', 'Create editor link', 'Create viewer link', 'Revoke editor link', 'Revoke viewer link', 'Delete private household'])
    assert.ok(owner.includes(action));
  for (const role of ['adult', 'viewer']) {
    const member = view({ ...state, role }, 'private-access');
    assert.match(member, /Trust this device/);
    assert.doesNotMatch(member, /Show recovery link|Create editor link|Revoke viewer link|Delete private household/);
    assert.doesNotMatch(view({ ...state, role }, 'private-link', { id: 'owner', household: 'opaque', link: 'https://example.test/#family=secret' }), /secret/);
  }
});

test('the device-only edition offers manual email import and device storage without cloud setup', () => {
  const phone = { ...state, deviceOnly: true, localFamily: true };
  const home = onboarding({ ...phone, user: null }, {});
  assert.match(home, /Create a private household/);
  assert.doesNotMatch(home, /Continue with Google|Existing account|Open a private household/);
  assert.doesNotMatch(view(phone, 'private-create'), /Sync privately across phones/);
  assert.doesNotMatch(view(phone, 'private-access'), /Share across phones|Show recovery link/);
  const email = view(phone, 'describe', { value: 'email' });
  assert.match(email, /Email message/);
  assert.match(email, /Open an email file/);
  assert.doesNotMatch(email, /Email forwarding/);
});

test('creating a local household and requesting private sync invoke distinct storage options', async t => {
  const original = globalThis.FormData;
  t.after(() => { globalThis.FormData = original; });
  globalThis.FormData = class extends Map { constructor(form) { super(Object.entries(form.values)); } };
  for (const [storage, localOnly] of [['', true], ['local', true], ['shared', false]]) {
    const calls = [];
    await submitFlow({ s: {}, m: {}, u: {}, store: { createPrivateFamily: (...args) => calls.push(args) },
      open: modal => calls.push(modal.name), close: () => calls.push('close') },
      { dataset: { form: 'private-create' }, values: { name: 'Oak family', children: 'Alva', timezone: 'UTC', storage } });
    assert.deepEqual(calls, [
      ['Oak family', 'UTC', [{ name: 'Alva', kind: 'child' }], { localOnly }], localOnly ? 'close' : 'private-recovery',
    ]);
  }
});
