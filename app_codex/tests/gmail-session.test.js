import assert from 'node:assert/strict';
import test from 'node:test';
import { gmailSession } from '../web/gmail-session.js';

test('a verified family forwarding address survives promotion to cloud sync and mailbox replacement', async t => {
  const gmail = gmailSession('mock-device-test.apps.googleusercontent.com');
  const selected = ['fictional.parent@gmail.com', 'fictional.next@gmail.com'];
  const queries = [];
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.pathname.endsWith('/profile')) return Response.json({ emailAddress: selected.shift() });
    queries.push(url.searchParams.get('q'));
    return Response.json({ messages: [] });
  });
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'google');
  Object.defineProperty(globalThis, 'google', { configurable: true, value: { accounts: { oauth2: {
    hasGrantedAllScopes: () => true,
    initTokenClient: config => ({ requestAccessToken: () => config.callback({ access_token: 'fixture', expires_in: 3600 }) }),
  } } } });
  t.after(() => prior ? Object.defineProperty(globalThis, 'google', prior) : delete globalThis.google);

  const address = 'fictional.parent+teamsheet-' + '1'.repeat(24) + '@gmail.com';
  gmail.restore({ address });
  await gmail.list('new-private-household-id');
  assert.equal(gmail.settings.address, address);
  assert.ok(queries[0].includes('to:' + address));
  const replacement = 'fictional.next+teamsheet-' + '2'.repeat(24) + '@gmail.com';
  gmail.restore({ address: replacement });
  await gmail.list('new-private-household-id');
  assert.equal(gmail.settings.address, replacement);
  assert.ok(queries[1].includes('to:' + replacement));
  assert.equal(selected.length, 0, 'the replacement account has its own authorization');
});
