import test from 'node:test';
import assert from 'node:assert/strict';
import { modalContent } from '../web/flows.js';

const local = { mode: 'firebase', spark: true, role: 'owner', privateFamily: true, localFamily: true,
  settings: {}, clubs: [], people: [], household: { id: 'fixture', name: 'Fictional family', timezone: 'UTC' } };
const shared = { ...local, localFamily: false };
const original = { ...shared, privateFamily: false };
const demo = { ...original, mode: 'demo', spark: false };
const android = { ...local, deviceOnly: true };

function guide(state) {
  const [title, body] = modalContent(state, {}, { name: 'help-guide' });
  assert.match(title, /^How .+ works$/);
  return body;
}

test('Settings offers the same guide entry for every family setup, including viewers', (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
  t.after(() => descriptor ? Object.defineProperty(globalThis, 'localStorage', descriptor) : delete globalThis.localStorage);

  for (const [state, storage] of [
    [android, 'Encrypted on this device'], [local, 'Encrypted on this device'], [shared, 'Encrypted sync across family devices'],
    [{ ...shared, role: 'viewer' }, 'Encrypted sync across family devices'],
    [original, 'Account-based shared calendar'], [demo, 'Fictional calendar on this device'],
  ]) {
    const home = modalContent(state, {}, { name: 'settings' })[1];
    assert.equal((home.match(/data-action="settings-group"/g) || []).length, state.role === 'viewer' ? 3 : 4);
    assert.doesNotMatch(home, /data-action="(?:signout|review-schedule-reset|import-reader)"/);
    const settings = modalContent(state, {}, { name: 'settings-group', id: 'device' })[1];
    assert.match(settings, /data-action="help-guide"/);
    assert.ok(settings.includes(storage));
    assert.match(settings, /Your privacy[\s\S]+On-device rules[\s\S]+href="\/privacy"/);
    const body = guide(state);
    for (const label of [state.role === 'viewer' ? 'View an event' : 'Save an event', 'Use a second phone', 'Bring in an email', 'Your calendar and your reader'])
      assert.ok(body.includes(label), label);
  }
  const hosted = { ...original, spark: false, settings: { aiProviders: ['anthropic'] } };
  assert.match(modalContent(hosted, {}, { name: 'settings-group', id: 'device' })[1], /Import reader[\s\S]+Claude · paid by Samdag/);
});

test('the offline Android guide teaches file transfers and manual email import', () => {
  const body = guide(android);
  assert.match(body, /export schedule and logos/i);
  assert.match(body, /import schedule or logos/i);
  assert.match(body, /\.eml/i);
  assert.doesNotMatch(body, /connect family gmail|share across phones|create editor link/i);
});

test('private web help reflects sharing state and whether Gmail is configured', () => {
  assert.match(guide(local), /share across phones/i);
  assert.doesNotMatch(guide(local), /connect family gmail/i);
  assert.match(guide({ ...local, gmailAvailable: true }), /connect family gmail/i);
  assert.match(guide(shared), /editor/i);
  assert.match(guide(shared), /viewer/i);
});

test('a viewer gets reading instructions and only available email actions', () => {
  const viewer = { ...shared, role: 'viewer' };
  const body = guide(viewer);
  assert.match(body, /View an event/);
  assert.doesNotMatch(body, /data-action="(?:add|describe|forwarding)"/);
  const withFamilyAddress = guide({ ...viewer, settings: { familyForwardingAddress: 'family+fixture@example.com' } });
  assert.match(withFamilyAddress, /data-action="forwarding"/);
  assert.doesNotMatch(withFamilyAddress, /data-action="(?:gmail-connect|describe|add)"/);
});

test('legacy and example households avoid instructions to enable private sync in place', () => {
  assert.match(guide(original), /invite|invitation/i);
  assert.match(guide(demo), /demo|fictional|example/i);
  for (const state of [original, demo]) assert.doesNotMatch(guide(state), /data-action="private-access"/);
});
