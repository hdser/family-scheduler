import assert from 'node:assert/strict';
import test from 'node:test';
import { gmailSession } from '../web/gmail-session.js';

test('reconnect opens consent on the tap and survives a sender-list refresh for the same inbox', async t => {
  const gmail = gmailSession('fictional-client');
  const attempts = [];
  t.mock.method(globalThis, 'fetch', async () => Response.json({emailAddress:'fixture.parent@gmail.com'}));
  const previous = globalThis.google;
  globalThis.google = {accounts:{oauth2:{
    hasGrantedAllScopes: result => result.scope === 'https://www.googleapis.com/auth/gmail.readonly',
    initTokenClient: config => ({requestAccessToken: options => attempts.push({config, options})}),
  }}};
  t.after(() => { if (previous) globalThis.google = previous; else delete globalThis.google; });
  gmail.restore({address:'fixture.parent+board@gmail.com'});
  const pending = gmail.connect('household');
  assert.equal(attempts.length, 1, 'launch from the user gesture when Google is ready');
  assert.equal(attempts[0].options.prompt, 'consent');
  assert.equal(attempts[0].config.login_hint, 'fixture.parent@gmail.com');
  gmail.setSources(['office@club.example']);
  const granted = {access_token:'fictional', expires_in:3600, scope:attempts[0].config.scope};
  attempts[0].config.callback(granted);
  await pending;
  assert.equal(gmail.authorized, true);

  const replaced = gmail.connect('household');
  gmail.restore({address:'another.fixture+board@gmail.com'});
  attempts[1].config.callback(granted);
  await assert.rejects(replaced, /mailbox changed/);
  assert.equal(gmail.authorized, false);

  const blocked = gmail.connect('another-household');
  attempts[2].config.error_callback({type:'popup_failed_to_open'});
  await assert.rejects(blocked, /allow pop-ups/i);
  const expired = gmail.connect('another-household');
  attempts[3].config.callback({...granted, expires_in:0});
  await assert.rejects(expired, /expired/i);
});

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
