import assert from 'node:assert/strict';
import test from 'node:test';
import { existingGmailAddress, gmailMailboxProfile, listGmailMessages, newGmailAddress, readAutomaticPage, readGmailMessage } from '../web/gmail-mailbox.js';
import { approvedForward, suggestedGmailDomains, updateGmailSources } from '../shared/gmail-approval.js';

const mailbox = 'demo.parent@gmail.com';
const tag = '0123456789abcdef01234567';
const alias = newGmailAddress(mailbox, tag);
const sent = '2026-12-03T08:30:00.000Z';
const body = text => ({ data: Buffer.from(text).toString('base64url') });
const envelope = (id, name = 'To', value = alias, labels = ['INBOX']) => ({
  id, internalDate: String(Date.parse(sent)), labelIds: labels,
  payload: { headers: [{ name, value }, { name: 'Subject', value: 'Game day' }], mimeType: 'text/plain', body: body('Game on Friday') },
});

test('family senders need an exact address and a matching Gmail authentication result on the outer message', () => {
  const member = 'robin@example.org';
  const roster = new Set([member]);
  function accepted(from, authentication, recipient = alias) {
    const mail = envelope('member','To',recipient);
    mail.payload.headers.push({name:'From', value:from}, ...authentication.map(value => ({name:'Authentication-Results',value})));
    return approvedForward(mail,alias,[],address => roster.has(address));
  }
  const pass = 'mx.google.com; dmarc=pass (p=REJECT) header.from=example.org';
  assert.ok(accepted('Robin <Robin@Example.org>',[pass]));
  assert.ok(accepted(member,['mx.google.com; dkim=pass header.i=@example.org']));
  assert.ok(accepted(member,['mx.google.com; spf=pass smtp.mailfrom=robin@example.org']));
  for (const [from, auth, recipient] of [
    ['Other <other@example.org>',[pass]], [member,[]],
    [member,['mx.google.com; dmarc=fail header.from=example.org', pass]],
    [member,['mx.google.com; dkim=pass header.d=wrong.example']],
    [member,['mx.google.com; dmarc=pass header.from=example.org.example']],
    [member,[pass],mailbox],
  ]) assert.equal(accepted(from,auth,recipient),false);
  roster.clear();
  assert.equal(accepted(member,[pass]),false);
});
function mockApi(t, respond) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin, 'https://gmail.googleapis.com');
    assert.equal(options.method || 'GET', 'GET');
    assert.equal(options.headers.Authorization, 'Bearer simulated-token');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.equal(url.search.includes('simulated-token'), false);
    calls.push(url);
    const result = respond(url);
    return result instanceof Response ? result : Response.json(result);
  });
  return calls;
}

test('a no-content Gmail search completes manual and automatic checks and the next forward is readable', async t => {
  let arrived = false;
  const calls = mockApi(t, url => {
    if (url.pathname.endsWith('/messages'))
      return arrived ? {messages:[{id:'later'}]} : new Response(null, {status:204});
    const row = envelope('later','To',alias,['SENT']);
    row.payload.headers.push({name:'From', value:mailbox});
    return row;
  });
  const start = Date.parse(sent), messages = [];
  const check = (from, end) => readAutomaticPage('simulated-token',alias,{from,end}, m => messages.push(m.id));
  assert.deepEqual(await listGmailMessages('simulated-token', alias), {messages:[],nextPageToken:''});
  assert.equal(await check(start - 60000,start), '');
  assert.deepEqual(messages, []);
  assert.equal(calls.length, 2);
  arrived = true;
  assert.equal(await check(start,start + 60000), '');
  assert.deepEqual(messages, ['later']);
});

test('an empty profile or malformed Gmail response remains a retryable failure', async t => {
  mockApi(t, url => url.pathname.endsWith('/profile') ? new Response(null,{status:204}) : new Response('invalid'));
  await assert.rejects(gmailMailboxProfile('simulated-token'), /incomplete response/i);
  await assert.rejects(listGmailMessages('simulated-token',alias), /incomplete response/i);
});

test('a Gmail quota limit keeps the session and a missing Gmail permission offers reconnection', async t => {
  let reason = 'userRateLimitExceeded';
  mockApi(t, () => Response.json({error:{message:'private detail',errors:[{reason}]}},{status:403}));
  await assert.rejects(listGmailMessages('simulated-token',alias), error => error.reconnect === false && /request limit/.test(error.message));
  reason = 'insufficientPermissions';
  await assert.rejects(listGmailMessages('simulated-token',alias), error => error.reconnect === true && /Reconnect Gmail/.test(error.message));
});

test('the receiving address uses a unique opaque tag and a verified personal Gmail profile', async t => {
  mockApi(t, url => {
    assert.equal(url.pathname, '/gmail/v1/users/me/profile');
    assert.equal(url.searchParams.get('fields'), 'emailAddress');
    return { emailAddress: 'Demo.Parent@Gmail.com' };
  });
  assert.equal(await gmailMailboxProfile('simulated-token'), mailbox);
  assert.equal(alias, 'demo.parent+samdag-' + tag.slice(0,12) + '@gmail.com');
  assert.notEqual(newGmailAddress(mailbox), newGmailAddress(mailbox));
  assert.throws(() => newGmailAddress('teacher@school.example'), /personal Gmail/);
  assert.throws(() => newGmailAddress(mailbox, 'invalid'), /Reconnect/);
  await assert.rejects(listGmailMessages('simulated-token', mailbox), /household address/);
});

test('a family can follow its existing tag without reading another tag or the ordinary inbox', async t => {
  const tagged = existingGmailAddress(mailbox, ' +Board ');
  assert.equal(tagged, 'demo.parent+board@gmail.com');
  for (const invalid of ['', '+', 'board@gmail.com', 'board OR inbox', 'one+two', 'a'.repeat(49)])
    assert.throws(() => existingGmailAddress(mailbox, invalid), /only the Gmail tag/);
  const entries = [envelope('family','To',tagged),envelope('other','To',alias),envelope('inbox','To',mailbox)];
  mockApi(t, url => {
    if (url.pathname.endsWith('/messages')) {
      assert.equal(url.searchParams.get('q'), '{to:' + tagged + ' cc:' + tagged + ' deliveredto:' + tagged + '}');
      return { messages:entries.map(({id}) => ({id})) };
    }
    return entries.find(entry => entry.id === url.pathname.split('/').pop());
  });
  const page = await listGmailMessages('simulated-token', tagged);
  assert.deepEqual(page.messages.map(({id}) => id), ['family']);
});

test('direct club mail requires an opted-in authenticated sender in both the headers and body responses', async t => {
  const sender = 'office@club.example', sources = [sender], accepted = [], bodies = [];
  const from = Date.parse(sent), end = from + 60000;
  const calls = mockApi(t, url => {
    if (url.pathname.endsWith('/messages')) {
      assert.ok(url.searchParams.get('q').includes('from:' + sender));
      return {messages:['legit','unselected','unauthenticated','changed','spam'].map(id => ({id}))};
    }
    const id = url.pathname.split('/').pop(), full = url.searchParams.get('format') === 'full';
    const row = envelope(id,'To',mailbox,id === 'spam' ? ['SPAM'] : ['INBOX']);
    row.payload.headers.push({name:'From', value:id === 'unselected' ? 'sub@club.example' : sender},
      {name:'Authentication-Results',value:'mx.google.com; dmarc=' +
        (id === 'unauthenticated' || (id === 'changed' && full) ? 'fail' : 'pass') + ' header.from=club.example'});
    if (full) bodies.push(id);
    return row;
  });
  await readAutomaticPage('simulated-token',alias,{from,end},msg => accepted.push(msg.id),undefined,undefined,sources);
  assert.deepEqual(accepted,['legit']);
  assert.deepEqual(bodies,['legit','changed']);
  const manual = await listGmailMessages('simulated-token',alias,{sources});
  assert.deepEqual(manual.messages.map(row=>row.id),['legit','changed']);
  await assert.rejects(readGmailMessage('simulated-token',alias,'changed',sources),/no longer/);
  await assert.rejects(readGmailMessage('simulated-token',alias,'legit',[]),/not addressed/);
  const count = calls.length;
  await assert.rejects(listGmailMessages('simulated-token',alias,{sources:['other OR in:inbox']}),/sender addresses/);
  assert.equal(calls.length,count);
});

test('adding a club domain combines covered addresses and keeps independent sources', () => {
  const existing = ['office@club.example','team@post.club.example','other@myclub.example'];
  assert.deepEqual(suggestedGmailDomains(existing),['club.example']);
  const selected = updateGmailSources(existing, ' @Club.Example ');
  assert.deepEqual(selected,['club.example','other@myclub.example']);
  assert.deepEqual(updateGmailSources(selected,'notice@new.club.example'),selected);
  assert.deepEqual(updateGmailSources(selected,'club.example',true),['other@myclub.example']);
  assert.deepEqual(suggestedGmailDomains(['team@north.co.uk','office@south.co.uk']),[]);
  assert.deepEqual(suggestedGmailDomains(['team@north.github.io','office@south.github.io']),[]);
  assert.deepEqual(updateGmailSources([], 'coach@club.example, club.example\nschool.example'), ['club.example','school.example']);
  assert.throws(() => updateGmailSources(existing, 'school.example, invalid'), /valid sender/);
  assert.deepEqual(existing, ['office@club.example','team@post.club.example','other@myclub.example']);
  for (const invalid of ['se','co.uk','github.io','club..example','https://club.example','club.example OR in:inbox','127.0.0.1'])
    assert.throws(() => updateGmailSources([], invalid),/valid sender/);
});

test('a selected club domain includes its authenticated subdomains during review and automatic checks', async t => {
  const domains = {club:'club.example', mail:'mail.club.example', nested:'blue.send.club.example',
    similar:'myclub.example', trailing:'club.example.other', failed:'club.example', changed:'mail.club.example'};
  const sources = ['club.example'], bodies = [];
  mockApi(t, url => {
    if (url.pathname.endsWith('/messages')) {
      assert.ok(url.searchParams.get('q').includes('from:club.example'));
      return {messages:Object.keys(domains).map(id => ({id}))};
    }
    const id = url.pathname.split('/').pop(), full = url.searchParams.get('format') === 'full';
    const domain = full && id === 'changed' ? domains.trailing : domains[id];
    const mail = envelope(id,'To',mailbox);
    mail.payload.headers.push({name:'From',value:'Club <notice@' + domain + '>'},
      {name:'Authentication-Results',value:'mx.google.com; dmarc='+(id === 'failed' ? 'fail' : 'pass')+' header.from='+domain});
    if (full) bodies.push(id);
    return mail;
  });
  const reviewed = await listGmailMessages('simulated-token',alias,{sources});
  assert.deepEqual(reviewed.messages.map(mail => mail.id),['club','mail','nested','changed']);
  assert.equal((await readGmailMessage('simulated-token',alias,'nested',sources)).id,'nested');
  await assert.rejects(readGmailMessage('simulated-token',alias,'similar',sources),/not addressed/);
  const accepted = [], from = Date.parse(sent);
  await readAutomaticPage('simulated-token',alias,{from,end:from+60000},mail => accepted.push(mail.id),undefined,undefined,sources);
  assert.deepEqual(accepted,['club','mail','nested']);
  assert.deepEqual(bodies,['nested','club','mail','nested','changed']);
});

test('historical review uses delivery time and exposes only the subject of an unapproved family forward', async t => {
  const end = Date.parse(sent) + 567, from = end - 7 * 86400000;
  const dates = {before:from-1, first:from, last:end-1, after:end, guest:end-1, unrelated:end-1};
  const bodies = [], found = [];
  mockApi(t, url => {
    if (url.pathname.endsWith('/messages')) {
      assert.ok(url.searchParams.get('q').endsWith(' after:'+(Math.floor(from/1000)-1)+' before:'+Math.ceil(end/1000)));
      return {messages:Object.keys(dates).map(id => ({id}))};
    }
    if (url.pathname.endsWith('/labels')) return {labels:[]};
    const id = url.pathname.split('/').pop(), guest = id === 'guest' || id === 'unrelated';
    const row = envelope(id,'To',id === 'unrelated' ? mailbox : alias,guest ? ['INBOX'] : ['SENT']);
    row.internalDate = String(dates[id]);
    row.payload.headers.push({name:'From',value:guest ? 'visitor@example.org' : mailbox});
    if (url.searchParams.get('format') === 'full') bodies.push(id);
    return row;
  });
  await readAutomaticPage('simulated-token',alias,{from,end},mail => found.push(mail),undefined,undefined,[],true);
  assert.deepEqual(bodies,['first','last']);
  assert.deepEqual(found.map(mail => mail.id),['first','last','guest']);
  assert.equal(found[2].subject,'Game day');
  assert.equal(found[2].needsReview,true);
  assert.equal(found[2].text,undefined);
});

test('one bounded page verifies To, Cc and Delivered-To per message before returning any subject', async t => {
  const entries = [
    envelope('one', 'To', 'Family: "Parents, Jr." <' + alias.toUpperCase() + '>;'),
    envelope('two', 'Cc'), envelope('three', 'Delivered-To'),
    envelope('other', 'To', '"' + alias + '" <unrelated@example.org>'),
    envelope('similar', 'To', alias.replace('@', 'a@')),
    envelope('sent-folder', 'To', 'someone@example.org', ['SENT']),
    envelope('spam', 'To', alias, ['SPAM']), envelope('trash', 'To', alias, ['TRASH']),
    envelope('draft', 'To', alias, ['DRAFT']),
  ];
  const calls = mockApi(t, url => {
    if (url.pathname.endsWith('/messages')) {
      assert.equal(url.searchParams.get('q'), '{to:' + alias + ' cc:' + alias + ' deliveredto:' + alias + '} after:' + Date.parse(sent) / 1000);
      assert.equal(url.searchParams.get('maxResults'), '20');
      assert.equal(url.searchParams.get('pageToken'), 'nextPage');
      return { messages: [...entries, {id:'one'}, {id:'deleted'}].map(({ id }) => ({ id })), nextPageToken: 'more' };
    }
    assert.equal(url.searchParams.get('format'), 'metadata');
    assert.deepEqual(url.searchParams.getAll('metadataHeaders'), ['To', 'Cc', 'Delivered-To', 'Subject']);
    return entries.find(entry => entry.id === url.pathname.split('/').at(-1)) || new Response(null, {status:404});
  });
  const page = await listGmailMessages('simulated-token', alias, { since: sent, pageToken: 'nextPage' });
  assert.deepEqual(page, { messages: ['one', 'two', 'three'].map(id => ({ id, subject: 'Game day', receivedAt: sent })), nextPageToken: 'more' });
  assert.equal(calls.length, 1 + entries.length + 1);
});

test('a selected message is checked before any body request and rechecked after loading', async t => {
  const calls = mockApi(t, url => {
    const id = url.pathname.split('/').at(-1);
    const changed = id === 'changed' && url.searchParams.get('format') === 'full';
    return envelope(id, 'Delivered-To', id === 'other' || changed ? mailbox : alias);
  });
  await assert.rejects(readGmailMessage('simulated-token', alias, 'other'), /not addressed/);
  assert.deepEqual(calls.map(url => url.searchParams.get('format')), ['metadata']);
  await assert.rejects(readGmailMessage('simulated-token', alias, 'changed'), /no longer available/);
  await assert.rejects(readGmailMessage('simulated-token', alias, '../../profile'), /Select a forwarded/);
  assert.equal(calls.length, 3);
});

test('only the selected message body is decoded, preserving charset and excluding unrelated attachments', async t => {
  const calls = mockApi(t, () => {
    const message = envelope('selected');
    message.payload.headers.push({name:'From', value:'Birch Juniors <club@example.org>'});
    Object.assign(message.payload, { mimeType: 'multipart/mixed', parts: [
      { mimeType:'multipart/alternative', parts: [
        { mimeType:'text/html', body:body('<p>Repeated version</p>') },
        { mimeType:'text/plain', headers:[{name:'Content-Type',value:'text/plain; charset=iso-8859-1'}],
          body:{data:Buffer.from('Träning på fredag','latin1').toString('base64url')} },
      ] },
      { mimeType:'text/plain', filename:'separate.txt', body:body('Private attachment') },
      { mimeType:'text/plain', headers:[{name:'Content-Disposition',value:'attachment'}], body:body('More attachment') },
      { mimeType:'image/png', body:{attachmentId:'remote-id'} },
    ] });
    return message;
  });
  assert.deepEqual(await readGmailMessage('simulated-token', alias, 'selected'), {
    id:'selected', receivedAt:sent, subject:'Game day', text:'Träning på fredag', sender:'Birch Juniors <club@example.org>',
  });
  assert.deepEqual(calls.map(url => url.searchParams.get('format')), ['metadata', 'full']);
});

test('a revoked grant gives a reconnection message without leaking the token or Gmail response', async t => {
  mockApi(t, () => new Response('private response', {status:401}));
  await assert.rejects(listGmailMessages('simulated-token', alias), error =>
    error.status === 401 && /Reconnect Gmail/.test(error.message) && !/private|simulated/.test(error.message));
});

test('on-device checks isolate approved forwards, bound the window and preserve failed pages for retry', async t => {
  const {readAutomaticPage} = await import('../web/gmail-mailbox.js');
  const from = Date.parse(sent), end = from + 60000, opened = [], received = [];
  const samples = {
    self:envelope('self','To',alias,['SENT']), trusted:envelope('trusted','To',alias,['family-label']),
    legacy:envelope('legacy','To',alias,['original-label']),
    old:envelope('old','To',alias,['SENT']), other:envelope('other','To',mailbox,['SENT']),
    spoof:envelope('spoof','To',alias,['INBOX']), changed:envelope('changed','To',alias,['family-label']),
    next:envelope('next','To',alias,['SENT']),
  };
  samples.old.internalDate = String(from-1); samples.next.internalDate = String(end);
  for(const sample of Object.values(samples)) sample.payload.headers.push({name:'From',value:mailbox});
  mockApi(t,url=>{
    if(url.pathname.endsWith('/labels')) return {labels:[
      {name:'Samdag/Auto',id:'family-label'}, {name:'KinDay/Auto',id:'original-label'},
    ]};
    if(url.pathname.endsWith('/messages')) {
      assert.match(url.searchParams.get('q'),new RegExp('after:'+(from/1000-1)+' before:'+end/1000));
      return {messages:Object.keys(samples).map(id=>({id})),nextPageToken:'more'};
    }
    const id = url.pathname.split('/').pop();
    if(url.searchParams.get('format') === 'full') {
      opened.push(id);
      if(id==='changed') return {...samples[id],labelIds:['INBOX']};
    }
    return samples[id];
  });
  const window = {from,end};
  assert.equal(await readAutomaticPage('simulated-token',alias,window,m=>received.push(m.id)),'more');
  assert.deepEqual(opened,['self','trusted','legacy','changed']);
  assert.deepEqual(received,['self','trusted','legacy']);
  await assert.rejects(readAutomaticPage('simulated-token',alias,window,()=>{throw Error('save failed');}),/save failed/);
});
