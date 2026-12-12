import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiModels, extractSchedule, testClaudeAccess } from '../shared/ai-extract.js';
import {
  clearReader,
  personalRows,
  readWithAi,
  readerFor,
  readerOptionsView,
  selectReader,
} from '../web/import-reader.js';
import { hostedProviders } from '../functions/ai-config.js';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const school = {
  collection: 'timetable',
  certain: true,
  fields: { label: 'Art', person: 'p1', day: 2, start: '08:15', end: '09:45', kind: 'school' },
};
const holiday = {
  collection: 'breaks',
  certain: true,
  fields: { label: 'Winter break', from: '2026-12-18', to: '2027-01-06', who: ['p1'] },
};
const party = {
  collection: 'events',
  certain: true,
  fields: {
    title: 'Birthday party',
    start: '2026-12-06T17:00',
    end: '2026-12-06T20:00',
    place: 'Maple Hall',
    personIds: ['p1'],
  },
};
function response(provider, candidates) {
  return Response.json(
    provider === 'anthropic'
      ? {
          stop_reason: 'tool_use',
          content: [{ type: 'tool_use', name: 'suggest_schedule', input: { candidates } }],
        }
      : {
          status: 'completed',
          output: [
            { type: 'function_call', name: 'suggest_schedule', arguments: JSON.stringify({ candidates }) },
          ],
        },
  );
}
const family = {
  mode: 'firebase',
  spark: true,
  role: 'owner',
  user: { uid: 'example-user' },
  household: { id: 'example-family', timezone: 'Europe/Stockholm' },
  people: [
    { id: 'secret-id', kind: 'child', name: 'Ava Example', forwardingEmail: 'hidden@example.invalid' },
  ],
  now: '2026-12-05T13:00:00Z',
};

for (const provider of ['openai', 'anthropic'])
  test(
    provider +
      ' sends the photo and minimal profile context, validates output and keeps the key session-only',
    async () => {
      selectReader(family, 'personal-' + provider, 'fictional-test-key', false);
      let called = false;
      const rows = await personalRows(
        family,
        { text: 'Please read this timetable.', images: [{ mediaType: 'image/png', data: png }] },
        null,
        async (url, opts) => {
          called = true;
          const body = JSON.parse(opts.body);
          assert.equal(
            url,
            provider === 'openai'
              ? 'https://api.openai.com/v1/responses'
              : 'https://api.anthropic.com/v1/messages',
          );
          assert.equal(body.model, aiModels[provider]);
          assert.match(opts.body, /Ava/);
          for (const hidden of ['secret-id', 'Example', 'hidden@example', 'fictional-test-key'])
            assert.ok(!opts.body.includes(hidden));
          assert.ok(opts.body.includes(png));
          if (provider === 'openai') assert.equal(body.store, false);
          else assert.equal(opts.headers['anthropic-dangerous-direct-browser-access'], 'true');
          assert.equal(opts.redirect, 'error');
          return response(provider, [school, holiday, party]);
        },
      );
      assert.ok(called);
      assert.deepEqual(
        rows.map((row) => row.selected),
        [true, true, true],
      );
      assert.equal(rows[0].fields.person, 'secret-id');
      assert.equal(rows[1].fields.to, '2027-01-06');
      assert.equal(rows[2].fields.end, '2026-12-06T20:00');
      assert.ok(!readerOptionsView(family, {}).join('').includes('fictional-test-key'));
      assert.equal(readerFor({ ...family, household: { id: 'different' } }).mode, 'rules');
      clearReader();
      assert.equal(readerFor(family).mode, 'rules');
    },
  );

test('missing dates, cancelled events and unknown people require review', async () => {
  selectReader(family, 'personal-openai', 'test-key', false);
  const uncertain = [
    { ...party, certain: false, fields: { title: 'Cup' } },
    { ...party, fields: { ...party.fields, status: 'cancelled' } },
    { ...school, fields: { ...school.fields, person: 'unknown-person' } },
  ];
  const rows = await personalRows(family, { text: 'Mixed dates' }, null, () => response('openai', uncertain));
  assert.ok(rows.every((row) => !row.selected && row.warnings.length));
  clearReader();
});

test('a club camp uses enrolled profiles as context and an unaddressed invitation needs an audience', async () => {
  const {planForward} = await import('../web/forwarded-updates.js');
  const s = {...family,clubs:[{id:'secret-club',name:'Birch HC',team:'Juniors',kids:['secret-id'],contact:'hidden@club.example'}],events:[]};
  selectReader(s,'personal-anthropic','fixture',false);
  const camp = {collection:'events',intent:'add',certain:true,fields:{title:'Birch HC spring camp',start:'2027-02-25'}};
  const run = candidate => personalRows(s,{text:'Birch HC spring camp'},null,(_url,opts) => {
    const sent = JSON.parse(JSON.parse(opts.body).messages[0].content[0].text);
    assert.deepEqual(sent.context.clubs,[{name:'Birch HC',team:'Juniors',members:['p1']}]);
    assert.doesNotMatch(opts.body,/secret-id|secret-club|hidden@club/);
    return response('anthropic',[candidate]);
  });
  try {
    const [unknown] = await run(camp);
    assert.equal(unknown.needsAudience,true);
    assert.equal(await planForward('Birch HC spring camp',{},s,[unknown]),null);
    const [named] = await run({...camp,fields:{...camp.fields,personIds:['p1']}});
    assert.deepEqual(named.fields.personIds,['secret-id']);
    assert.equal(named.selected,true);
    const [household] = await run({...camp,wholeHousehold:true});
    assert.equal(household.selected,true);
  } finally { clearReader(); }
});

test('the Claude access test uses a fictional prompt and distinguishes credential and workspace failures',async () => {
  const credentials = {key:'fixture-api-key',model:'claude-haiku-5-5'};
  for (const [status,message,expected] of [
    [401,'invalid x-api-key',/authenticate.*API key.*401/],
    [401,'CORS requests are not allowed for this Organization because of its settings',/direct browser requests.*401/],
    [403,'permission denied',/denied access to claude-haiku-5-5.*403/],
    [404,'unknown model',/find model claude-haiku-5-5.*404/],
    [402,'payment',/billing.*402/],
  ]) await assert.rejects(testClaudeAccess(credentials,() => Response.json({error:{message}},{status})),expected);
  await testClaudeAccess(credentials,(url,init) => {
    const body = JSON.parse(init.body);
    assert.equal(url,'https://api.anthropic.com/v1/messages');
    assert.equal(init.headers['x-api-key'],credentials.key);
    assert.equal(body.model,credentials.model);
    assert.deepEqual(body.messages,[{role:'user',content:[{type:'text',text:'Connection test.'}]}]);
    return Response.json({stop_reason:'tool_use',content:[{type:'tool_use',name:'check_connection',input:{ok:true}}]});
  });
});

test('provider failures and partial reads never become schedule rows', async () => {
  for (const [result, message] of [
    [new Response(null, { status: 401 }), /key/],
    [new Response(null, { status: 429 }), /usage limit/],
    [Response.json({ status: 'incomplete', output: [] }), /incomplete/],
    [
      response('openai', [{ collection: 'people', certain: true, fields: { name: 'New child' } }]),
      /incomplete/,
    ],
  ]) {
    await assert.rejects(
      extractSchedule({
        provider: 'openai',
        key: 'test',
        input: { text: 'Try' },
        context: {},
        request: () => result,
      }),
      message,
    );
  }
  assert.deepEqual(
    await extractSchedule({
      provider: 'anthropic',
      key: 'test',
      input: { text: 'Thanks' },
      context: {},
      request: () => response('anthropic', []),
    }),
    [],
  );
});

test('hosted route uses the deployed providers and sends the chosen provider without a personal key', async () => {
  assert.deepEqual(hostedProviders(), ['anthropic']);
  assert.throws(() => selectReader(family, 'hosted-openai', '', false), /available/);
  const state = { ...family, spark: false, settings: { aiProviders: ['openai'] } };
  selectReader(state, 'hosted-openai', '', false);
  let opened;
  await readWithAi(
    {
      s: state,
      store: {
        action: async (name, body) => {
          assert.equal(name, 'submitImport');
          assert.deepEqual(body, { text: 'Cup', provider: 'openai' });
          return { id: 'inbox-1' };
        },
      },
      m: {},
      open: (m) => {
        opened = m;
      },
    },
    { text: 'Cup' },
  );
  assert.deepEqual(opened, { name: 'review', id: 'inbox-1' });
  clearReader();
  assert.throws(
    () => selectReader({ ...family, deviceOnly: true }, 'personal-openai', 'test', false),
    /available/,
  );
});

test('image guidance is distinct from the original message and never required', async () => {
  const { imageDescriptionFor } = await import('../shared/ai-extract.js');
  const images = [{ mediaType: 'image/png', data: png }];
  for (const [imageDescription, expected] of [['', undefined], ['  Only Ava’s game  ', 'Only Ava’s game']]) {
    const input = { text:'Forwarded chat', images, imageDescription };
    for (const provider of ['openai','anthropic']) {
      const result = await extractSchedule({provider, bearerToken:'short-lived', context:{}, input, request:async (_, options) => {
        assert.equal(options.headers.Authorization, 'Bearer short-lived');
        assert.equal(options.headers['x-api-key'], undefined);
        const body = JSON.parse(options.body);
        const content = provider === 'openai' ? body.input[0].content : body.messages[0].content;
        assert.equal(JSON.parse(content[0].text).imageDescription, expected);
        assert.equal(JSON.parse(content[0].text).notice, 'Forwarded chat');
        return response(provider, []);
      }});
      assert.deepEqual(result, []);
    }
  }
  assert.throws(() => imageDescriptionFor({images:[], imageDescription:'No photo'}), /Choose an image/);
  assert.throws(() => imageDescriptionFor({images, imageDescription:'x'.repeat(1001)}), /1,000/);
});

test('a newly invited editor uses the household reader without a key and can choose local rules', async () => {
  const full = { ...family, role:'adult', spark:false, settings:{aiProviders:['anthropic','openai']} };
  const funded = {...full, spark:true, settings:{...full.settings,fundedImports:true}};
  clearReader();
  assert.equal(readerFor(full).provider, 'anthropic');
  assert.equal(readerFor(family).mode,'rules');
  assert.equal(readerFor({...funded,role:'viewer'}).mode,'rules');
  assert.equal(readerFor({...funded,privateFamily:true}).mode,'rules');
  assert.doesNotMatch(readerOptionsView(funded,{})[1],/name="apiKey"/);
  const review = [];
  for (const input of [{text:'A match'}, {text:'',images:[{mediaType:'image/png',data:png}]}]) {
    await readWithAi({s:funded, m:{}, open:value => review.push(value), store:{action:async (name,body) => {
      assert.equal(name,'fundedImport');
      assert.equal(body.input.provider,'anthropic');
      assert.deepEqual(body.context.people,[{id:'secret-id',kind:'child',name:'Ava'}]);
      assert.equal(JSON.stringify(body).includes('forwardingEmail'),false);
      return [];
    }}},input);
  }
  assert.deepEqual(review.map(r=>r.name),['ai-review','ai-review']);
  selectReader(funded, 'rules', '', false);
  assert.equal(readerFor(funded).mode, 'rules');
  clearReader();
});

test('a conflicting image suggestion requires review and an echoed parent description stays out of notes', async () => {
  const hint = 'Only Ava’s swim session.';
  selectReader(family, 'personal-anthropic', 'fictional-key', false);
  try {
    const [row] = await personalRows(family, { imageDescription: hint, images: [{ mediaType: 'image/png', data: png }] }, null,
      () => response('anthropic', [{ ...party, certain: true, reviewIssue: 'conflict', fields: { ...party.fields, notes: hint } }]));
    assert.equal(row.selected, false);
    assert.match(row.warnings[0], /disagree/);
    assert.equal(row.fields.notes, undefined);
  } finally { clearReader(); }
});

test('a personal model applies to foreground mail and clears with the key', async () => {
  selectReader(family, 'personal-anthropic', 'fictional-key', true, 'claude-sonnet-4-6');
  selectReader(family, 'personal-anthropic', '', true, 'custom-vision-model');
  assert.equal(readerFor(family).automatic, true);
  assert.throws(() => selectReader(family, 'personal-anthropic', '', true, 'bad model'), /model ID/);
  const rows = await personalRows(family, { text: 'Family party' }, null, (_url, init) => {
    assert.equal(JSON.parse(init.body).model, 'custom-vision-model');
    assert.equal(init.headers['x-api-key'], 'fictional-key');
    return response('anthropic', [party]);
  });
  assert.equal(rows.length, 1);
  assert.match(readerOptionsView(family, {}).join(''), /custom-vision-model/);
  assert.doesNotMatch(readerOptionsView(family, {}).join(''), /fictional-key/);
  clearReader();
  assert.equal(readerFor(family).model, undefined);
  assert.equal(readerFor(family).key, undefined);
});

test('Claude receives the sender and whole selected email and resolves the issuing club on this device', async () => {
  const clubs = ['50','59'].map(n => ({id:'club-' + n, short:'BB' + n, name:'Birch Basketball ' + n, sport:'Basketball'}));
  const state = {...family, clubs};
  const subject = 'Subject: Training', body = 'Ava, meet at 16:45 for training at 17:00.\nBring a water bottle.';
  const issuer = 'BB 59 – Juniors <notices@platform.example>';
  const cases = [
    {sender:issuer, text:subject + '\n\n' + body},
    {sender:'Parent <parent@example.org>', text:'Subject: Fwd: Training\n\n---------- Forwarded message ----------\nFrom: ' + issuer + '\n' + subject + '\n\n' + body},
  ];
  try {
    selectReader(state,'personal-anthropic','fictional-test-key',true);
    for (const {sender,text} of cases) {
      let received;
      const [row] = await personalRows(state,{text},null,(_url, init) => {
        received = JSON.parse(JSON.parse(init.body).messages[0].content[0].text);
        return response('anthropic',[{collection:'events', intent:'add', certain:true, issuingClub:'BB 59', fields:{
          title:'Training',start:'2026-12-15T17:00',meet:'16:45',personIds:['p1'],
        }}]);
      },sender);
      assert.equal(received.mailSender,sender);
      assert.equal(received.notice,text);
      assert.equal(row.fields.club,'club-59');
      assert.equal(row.fields.meet,'16:45');
      assert.doesNotMatch(JSON.stringify(row.fields),/platform\.example|parent@example|fictional-test-key/);
    }
  } finally { clearReader(); }
});

test('Claude sees the scheduled practice and its reply stays linked to that Thursday occurrence', async () => {
  const {planForward} = await import('../web/forwarded-updates.js');
  const state = {...family,clubs:[{id:'secret-club',short:'BB50',name:'Birch Basketball'}],
    routine:[{id:'secret-routine',kid:'secret-id',club:'secret-club',label:'Basket',
      day:4,start:'17:00',end:'18:00',place:'Maple Hall B',note:'Private coaching notes'}],
    events:[{id:'secret-other-event',title:'Private appointment',start:'2026-12-18T12:00'}]};
  const sender = 'BB50 Juniors <club@example.org>';
  const text = 'Subject: Kallelse till Träning, tors 17 dec.\nDate: 2026-12-10\n\nAva är kallad till träning 17:00 (Samling 17:00). Plats: Maple Hall B.';
  const invitation = {collection:'events',certain:true,intent:'add',scheduledItem:'s1',issuingClub:'BB50',
    fields:{title:'Träning – BB50',personIds:['p1'],start:'2026-12-17T17:00',end:'2026-12-17',meet:'17:00',place:'Maple Hall B',
      rsvpUrl:'https://example.org/club-reply'}};
  selectReader(state,'personal-anthropic','fictional-test-key',true);
  try {
    const read = item => personalRows(state,{text},'2026-12-10',(_url, init) => {
      const sent = JSON.parse(JSON.parse(init.body).messages[0].content[0].text);
      assert.equal(sent.mailSender,sender);
      assert.equal(sent.context.scheduled.length,1);
      const slot = sent.context.scheduled[0];
      assert.deepEqual([slot.id,slot.title,slot.start,slot.end,slot.club,slot.personIds],
        ['s1','Basket','2026-12-17T17:00','2026-12-17T18:00','Birch Basketball',['p1']]);
      assert.doesNotMatch(JSON.stringify(sent),/secret-|Private coaching|Private appointment/);
      return response('anthropic',[item]);
    },sender);
    const rows = await read(invitation), occurrence = 'r:secret-routine:2026-12-17';
    assert.deepEqual(rows[0].warnings,[]);
    assert.equal(rows[0].matchedId,occurrence);
    assert.equal(rows[0].fields.end,undefined);
    const [existing,reply] = await planForward(text,{sender},state,rows);
    assert.equal(existing.exists,true);
    assert.equal(existing.id,occurrence);
    assert.equal(reply.fields.eventId,occurrence);
    assert.equal(reply.fields.url,invitation.fields.rsvpUrl);
    const replay = await planForward(text,{sender},{...state,todos:[{...reply.fields,title:'Answer club',done:true,id:reply.id}]},rows);
    assert.ok(replay.every(row => row.exists));
    const [confirmation] = await read({collection:'events',certain:true,intent:'confirm',scheduledItem:'s1',fields:{}});
    assert.deepEqual(confirmation.warnings,[]);
    assert.deepEqual(confirmation.fields.personIds,['secret-id']);
    assert.equal(confirmation.fields.title,'Basket');
    assert.equal(confirmation.fields.start,'2026-12-17T17:00');
    const invalid = await read({collection:'events',certain:true,intent:'confirm',fields:{}});
    assert.equal(await planForward(text,{sender},state,invalid),null);
    const wrongAlias = await read({...invitation,scheduledItem:'s100'});
    assert.equal(await planForward(text,{sender},state,wrongAlias),null);
  } finally { clearReader(); }
});

test('fresh mail can confirm a club briefing filed under the child even when the reader identifies the parent',async()=>{
  const {planForward} = await import('../web/forwarded-updates.js');
  const start='2026-12-14T18:00', sender='Birch HC <mail@club.example>';
  const state={...family,people:[{id:'secret-child',name:'Ava',kind:'child'},{id:'secret-parent',name:'Robin',kind:'adult'}],
    clubs:[{id:'secret-club',name:'Birch HC',short:'BHC'}],events:[{id:'secret-meeting',club:'secret-club',
      title:'BHC volunteer training',personIds:['secret-child'],start,optional:true}]};
  const text='Subject: Utbildningsmöte för BHC-föräldrar 14 december\n\nRobin, välkommen kl 18 till genomgången för cupens funktionärer.';
  selectReader(state,'personal-anthropic','fictional-test-key',true);
  try {
    const rows = await personalRows(state,{text},'2026-12-10',(_url,{body})=>{
      const sent=JSON.parse(JSON.parse(body).messages[0].content[0].text);
      const [slot]=sent.context.scheduled;
      assert.equal(slot.title,'BHC volunteer training');
      assert.doesNotMatch(JSON.stringify(sent),/secret-/);
      return response('anthropic',[{collection:'events',intent:'confirm',scheduledItem:slot.id,certain:true,
        sharedClubMeeting:true,issuingClub:'BHC',fields:{title:'BHC parent briefing',start,personIds:['p2']}}]);
    },sender);
    assert.deepEqual(rows[0].warnings,[]);
    const [existing]=await planForward(text,{sender},state,rows);
    assert.equal(existing.id,'secret-meeting');
    assert.equal(existing.exists,true);
    assert.deepEqual(state.events[0].personIds,['secret-child']);
  } finally {clearReader();}
});

test('Claude 5.5 presets accept one validated tool response and respect an existing model selection',async()=>{
  for (const model of ['claude-haiku-5-5','claude-sonnet-5-5','claude-opus-5-5','claude-sonnet-4-6']) {
    selectReader(family,'personal-anthropic','fixture-key',true,model);
    try {
      const [row] = await personalRows(family,{text:'Family party'},null,(_url,init)=>{
        const body = JSON.parse(init.body);
        assert.equal(body.model,model);
        assert.equal(body.tool_choice.type,model.endsWith('5-5') ? 'auto' : 'tool');
        return response('anthropic',[party]);
      });
      assert.equal(row.fields.title,party.fields.title);
      assert.match(readerOptionsView(family,{}).join(''),new RegExp(model));
    } finally {clearReader();}
  }
});

test('a class bulletin uses its delivery date and the locally matched child in both readers', async () => {
  const {planGmailRows} = await import('../web/forwarded-updates.js');
  const {emailDates} = await import('../shared/email-dates.js');
  const {approvedDirectNotice} = await import('../shared/gmail-approval.js');
  const state = {...family,people:[...family.people,{id:'sibling-id',name:'Max',kind:'child'}],
    clubs:[{id:'maple',short:'School',team:'Ava 5C · Max 3B',notes:'Private school contact'}],events:[],timetable:[
      {id:'private-slot',kind:'school',day:5,label:'PE',person:'secret-id',start:'08:10',end:'09:10',note:'Private kit notes'},
      {id:'sibling-slot',kind:'school',day:5,label:'Sibling music',person:'sibling-id',start:'08:20',end:'09:20'}]};
  const context = {today:'2026-12-10',timezone:state.household.timezone,people:state.people};
  const sender = '"Teacher, A" <notice@school.example>';
  const mail = {labelIds:['INBOX'],payload:{headers:[{name:'From',value:sender},{name:'To',value:'undisclosed-recipients:;'},
    {name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=school.example'}]}};
  assert.ok(approvedDirectNotice(mail,['notice@school.example']));
  assert.equal(approvedDirectNotice(mail,['teacher@reply.example']),false);
  const text = 'Subject: Weekly letter\nDate: 2026-12-10\n\nSent to: 5A, 5B, 5C\n' +
    'To reply use this link. (If the link fails, please copy and paste the email address as the recipient instead: teacher@reply.example )\nWe open a door every day. Tomorrow we celebrate Lucia at school. ' +
    'We have a later start and start the day at 8.30. At 9.30 we watch the procession. There are no sports for anyone this day. Students need their Chromebook.\n' +
    'On Tuesday an author will visit. On Friday the 18th we play padel instead of the usual sports. ' +
    'On the last day we finish early.';
  const cases = [text, text.replace('Sent to','Skickat till').replace('Tomorrow we celebrate Lucia at school. We have a later start and start the day at 8.30.',
    'Imorgon firar vi Lucia på skolan. Vi tar sovmorgon och börjar dagen 8.30.')];
  for (const body of cases) {
    const {rows,reason} = await planGmailRows(body,context,state);
    assert.equal(reason,'otherDetails');
    assert.equal(rows.length,1);
    const [{fields,id}] = rows;
    assert.deepEqual([fields.title,fields.start,fields.end,fields.personIds],['Lucia celebration at school','2026-12-11T08:30',null,['secret-id']]);
    assert.equal(fields.notes,'School starts at 08:30. Procession at 09:30. No PE. Bring a Chromebook.');
    const omitted = await planGmailRows(body,context,state,[]);
    assert.equal(omitted.reason,'otherDetails');
    assert.deepEqual(omitted.rows.map(row => row.fields),[fields]);
    const repeated = await planGmailRows(body,context,{...state,events:[{...fields,id}]},[]);
    assert.deepEqual(repeated.rows.map(row => [row.id,row.exists]),[[id,true]]);
    const usual = {collection:'events',intent:'add',fields:{...fields,title:'School'}};
    assert.deepEqual((await planGmailRows(body,context,state,[usual])).rows.map(r => r.fields.title),[fields.title]);
    for (const other of [
      {...fields,title:'Class concert',start:fields.start},
      {...fields,start:'2026-12-11T09:30'},
    ]) {
      const conflict = await planGmailRows(body,context,state,[{collection:'events',intent:'add',fields:other}]);
      assert.equal(conflict.rows,undefined);
    }
    const replay = await planGmailRows(body,context,{...state,events:[{...fields,id}]});
    assert.equal(replay.rows[0].exists,true);
  }
  assert.equal((await planGmailRows(text.replace('5A, 5B, 5C','2A'),context,state)).rows,undefined);
  assert.equal((await planGmailRows(text + '\nThe celebration was cancelled.',context,state)).rows,undefined);
  for (const phrase of ['Friday the 18th','fredag den 18:e'])
    assert.deepEqual(emailDates(phrase,context.today).dates,['2026-12-18']);
  assert.deepEqual(emailDates('Thursday the 18th',context.today).dates,['']);
  const ceremony = {collection:'events',intent:'add',certain:true,fields:{title:'School celebration',kind:'school',personIds:['p1'],start:'2026-12-11T08:30',notes:'Procession at 09:30. Bring Chromebook.'}};
  selectReader(state,'personal-anthropic','fixture-key',true);
  try {
    const extracted = await personalRows(state,{text},'2026-12-10T18:00:00Z',(_url,{body}) => {
      const request = JSON.parse(body), message = JSON.parse(request.messages[0].content[0].text);
      assert.deepEqual(message.context.schoolRecipients,['p1']);
      assert.equal(message.context.today,context.today);
      assert.ok(message.context.schoolTimetable.some(row => row.title === 'PE' && row.start === '2026-12-11T08:10'));
      assert.doesNotMatch(body,/sibling-slot|Sibling music|Private kit notes|private-slot/);
      assert.doesNotMatch(body,/sibling-id|Private school contact|Ava 5C/);
      return response('anthropic',[ceremony,{collection:'events',intent:'add',certain:false,reviewIssue:'date',
        fields:{title:'Last day of term',kind:'school',personIds:['p1']}}]);
    },sender);
    const {rows,reason} = await planGmailRows(text,context,state,extracted);
    assert.equal(reason,'otherDetails');
    assert.equal(rows.length,1);
    assert.equal(rows[0].fields.start,'2026-12-11T08:30');
    assert.deepEqual(rows[0].fields.personIds,['secret-id']);
    assert.equal(rows[0].fields.end,undefined);
    const pe = {collection:'events',intent:'cancel',fields:{title:'PE',start:'2026-12-11T08:10',personIds:['secret-id']}};
    const mixed = await planGmailRows(text,context,state,[...extracted,pe]);
    assert.deepEqual(mixed.rows.map(row => row.fields.title),['School celebration']);
    const separateCancellation = {collection:'events',intent:'cancel',fields:{start:'2026-12-18T08:30',personIds:['secret-id']}};
    assert.equal((await planGmailRows(text,context,state,[...extracted,separateCancellation])).rows.length,1);
    assert.equal((await planGmailRows(text,context,state,[...extracted,{collection:'events',intent:'cancel',fields:{}}])).rows,undefined);
  } finally { clearReader(); }
});

test('Claude camp proposals distinguish daily hours, overnight stays and registration opening', async () => {
  selectReader(family,'personal-anthropic','fixture-key',false);
  try {
    const fields = {...party.fields,start:'2027-02-22T09:00',end:'2027-02-25T15:00'};
    const read = async (text,timePattern,extra={}) => (await personalRows(family,{text},null,
      () => response('anthropic',[{...party,timePattern,fields:{...fields,...extra}}])))[0];
    const swedish = 'Fyra dagars handbollsaktiviteter kl. 09.00–15.00 (mån – tors). Anmälan öppnar fredag 11 december kl. 12:00.';
    const daily = await read(swedish,undefined,{rsvpBy:'2026-12-11T12:00'});
    assert.equal(daily.fields.dailyHours,true);
    assert.equal(daily.selected,true);
    assert.equal(daily.fields.registrationOpens,'2026-12-11T12:00');
    assert.equal(daily.fields.rsvpBy,undefined);
    assert.equal((await read(swedish,'continuous')).selected,false);
    assert.equal((await read('Day camp 09:00–15:00 each day except Tuesday.','daily')).selected,false);
    assert.equal((await read('Meet at the lodge on Monday and stay until Thursday.','continuous')).selected,true);
    assert.equal((await read('Camp from Monday to Thursday.',undefined)).selected,false);
    assert.equal((await read('Camp from Monday to Thursday.','continuous')).selected,false);
    assert.equal((await read('Camp daily 09:00–15:00. Reply by Friday 11 December.','daily',{rsvpBy:'2026-12-11'})).fields.rsvpBy,'2026-12-11');
  } finally { clearReader(); }
});

test('a reader returning the raw club invitation as an all-day household event reuses the timed training', async () => {
  const {planGmailRows} = await import('../web/forwarded-updates.js');
  const subject = 'Kallelse U12: Extra träning med U13 2026-12-12 10:30 för Ava Example';
  const text = 'Subject: ' + subject + '\n\nDatum: 2026-12-12';
  const saved = {id:'training',title:'Extra volleyball training (U13)',kind:'training',club:'volley',kid:'secret-id',
    start:'2026-12-12T10:30',end:'2026-12-12T12:00',attendBy:{'secret-id':'going'}};
  const state = {...family,clubs:[{id:'volley',name:'Birch Volley'}],events:[saved]};
  const sender = 'Birch Volley <club@example.org>';
  selectReader(state,'personal-anthropic','fixture-key',false);
  try {
    const rows = await personalRows(state,{text},null,()=>response('anthropic',[{collection:'events',certain:true,intent:'add',
      fields:{title:subject,kind:'training',start:'2026-12-12',personIds:[]}}]),sender);
    const plan = await planGmailRows(text,{today:'2026-12-12',people:state.people,sender},state,rows);
    assert.deepEqual(plan.rows.map(r=>[r.id,r.exists]),[[saved.id,true]]);
  } finally { clearReader(state); }
});
