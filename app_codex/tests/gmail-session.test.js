import assert from 'node:assert/strict';
import test from 'node:test';
import { gmailSession } from '../web/gmail-session.js';

test('only the same mailbox and owner context can resume an unexpired device grant', async t => {
  const inbox = 'fixture.parent@gmail.com', address = 'fixture.parent+board@gmail.com';
  const old = globalThis.google;
  globalThis.google = {accounts:{oauth2:{
    hasGrantedAllScopes: () => true,
    initTokenClient: ({callback}) => ({requestAccessToken: () => callback({access_token:'fixture-secret', expires_in:3600})}),
  }}};
  t.after(() => { if (old) globalThis.google = old; else delete globalThis.google; });
  t.mock.method(globalThis, 'fetch', async () => Response.json({emailAddress:inbox}));
  const session = gmailSession('client');
  session.restore({address});
  await session.connect('family');
  const saved = structuredClone(await session.sealAccess('family-owner'));
  assert.equal(saved.key.extractable, false);
  assert.ok(!JSON.stringify(saved).includes('fixture-secret'));
  const refreshed = gmailSession('client');
  refreshed.restore({address});
  assert.equal(await refreshed.restoreAccess(saved, 'other-owner', () => true), false);
  assert.equal(await refreshed.restoreAccess(saved, 'family-owner', () => false), false);
  refreshed.restore({address:'another.parent+board@gmail.com'});
  assert.equal(await refreshed.restoreAccess(saved, 'family-owner', () => true), false);
  refreshed.restore({address});
  assert.equal(await refreshed.restoreAccess(saved, 'family-owner', () => true), true);
  assert.equal(refreshed.authorized, true);
  t.mock.method(Date, 'now', () => saved.until + 1);
  assert.equal(refreshed.authorized, false);
  assert.equal(await refreshed.restoreAccess(saved, 'family-owner', () => true), false);
});

test('a late rejection for an old grant cannot erase a newer successful Gmail check', async t => {
  const gmail = gmailSession('fictional-client');
  const inbox = 'fixture.parent@gmail.com', household = 'fixture-household';
  gmail.restore({address:'fixture.parent+board@gmail.com'});
  const oldRequest = Promise.withResolvers(), started = Promise.withResolvers();
  let requests = 0, clock = Date.now();
  t.mock.method(Date, 'now', () => clock);
  const previous = globalThis.google;
  globalThis.google = {accounts:{oauth2:{
    hasGrantedAllScopes: () => true,
    initTokenClient: ({callback}) => ({requestAccessToken: () => callback({access_token:'grant-' + ++requests, expires_in:3600})}),
  }}};
  t.after(() => { if (previous) globalThis.google = previous; else delete globalThis.google; });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.pathname.endsWith('/profile')) return Response.json({emailAddress:inbox});
    if (options.headers.Authorization === 'Bearer grant-1') { started.resolve(); return oldRequest.promise; }
    return Response.json({messages:[]});
  });
  await gmail.connect(household);
  const late = gmail.list(household);
  await started.promise;
  clock += 3600001;
  const result = await gmail.list(household);
  assert.deepEqual(result.messages, []);
  clock += 15000;
  oldRequest.resolve(new Response(null, {status:401}));
  await assert.rejects(late);
  assert.equal(gmail.authorized, true);
  await gmail.list(household);
  assert.equal(requests, 2);
});

test('reconnect reuses consent on the tap and survives a sender-list refresh for the same inbox', async t => {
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
  assert.equal(attempts[0].options.prompt, '');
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

  const missingScope = gmail.connect('another-household');
  attempts[4].config.callback({...granted, scope:'openid'});
  await assert.rejects(missingScope, /read access was not granted/);
  assert.equal(gmail.authorized, false);
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async () => Response.json({emailAddress:'another.fixture@gmail.com'}));
  const short = gmail.connect('another-household');
  assert.equal(attempts[5].options.prompt, 'consent');
  attempts[5].config.callback({...granted, expires_in:45});
  await short;
  clock.mock.mockImplementation(() => now + 15000);
  assert.equal(gmail.authorized, true);
  clock.mock.mockImplementation(() => now + 45000);
  assert.equal(gmail.authorized, false);
  const renewal = gmail.connect('another-household');
  assert.equal(attempts[6].options.prompt, '');
  attempts[6].config.callback(granted);
  await renewal;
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
