import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClubNotice, noticeClub } from '../shared/club-notice.js';
import { planForward } from '../web/forwarded-updates.js';

const clubs = [
  {id:'hoops',name:'Birch Basketball',short:'BB50',sport:'Basketball',kids:['max']},
  {id:'hand',name:'Birch Handball',short:'BHC',sport:'Handball',kids:['mira']},
];
const context = {today:'2026-12-08',timezone:'Europe/Stockholm',people:[{id:'max',name:'Max'},{id:'mira',name:'Mira'}],clubs};
const notice = 'Subject: BB50 – Pojkar 2015\nDate: 2026-12-08\n\nMax Andersson är kallad till:\nTräning, tis 15 dec kl. 17:00 (Samling: 16:45)\nPlats: Maple Hall C\nKan du närvara? Svara på:\nwww.example.org/reply';
test('a Swedish club invitation keeps its child, crest, meeting, game time, venue and external reply',async()=>{
  const [row] = parseClubNotice(notice,context);
  assert.deepEqual(row.fields,{title:'Träning',start:'2026-12-15T17:00',meet:'16:45',place:'Maple Hall C',
    kind:'training',personIds:['max'],rsvpUrl:'https://www.example.org/reply',club:'hoops'});
  const data = {...context,household:{timezone:context.timezone},events:[],routine:[],todos:[],timetable:[],breaks:[]};
  const [created] = await planForward(notice,context,data);
  assert.deepEqual(created.fields,row.fields);
  assert.equal((await planForward(notice,context,{...data,events:[{id:created.id,...created.fields}]}))[0].exists,true);
});

test('club matching needs unambiguous household evidence and does not use another team mentioned as an opponent',()=>{
  const basketball = {title:'Basketball practice',personIds:['max']};
  assert.equal(noticeClub(basketball,clubs),'hoops');
  assert.equal(noticeClub(basketball,clubs,'Subject: Training','BB 59 Juniors <club@example.org>'),'');
  assert.equal(noticeClub({title:'Training',personIds:['max']},clubs),'');
  assert.equal(noticeClub(basketball,[...clubs,{...clubs[0],id:'second',name:'Other team'}]),'');
  assert.equal(noticeClub({title:'Game vs BB50',personIds:['mira']},clubs),'');
  assert.equal(noticeClub({title:'Concert',personIds:['max']},clubs,'Subject: Weekly newsletter\n\nOld mails from BB50'), '');
});

test('the selected AI reader uses the same local club mapping and linked deadline crest',async()=>{
  const data = {...context,household:{timezone:context.timezone},events:[],routine:[],todos:[],timetable:[],breaks:[]};
  const result = await planForward(notice,context,data,[{collection:'events',fields:{title:'Practice',start:'2026-12-15T17:00',rsvpBy:'2026-12-14',personIds:['max']}}]);
  assert.equal(result[0].fields.club,'hoops');
  assert.equal(result[1].fields.club,'hoops');
  assert.equal(result[1].fields.eventId,result[0].id);
});

test('AI classifies the meaning of a notice independently of the keyword reader',async()=>{
  const text = 'Subject: Training\nThe coach changed her email signature. Training on 15 December is at 17:00.';
  const data = {...context,household:{timezone:context.timezone},events:[],routine:[],todos:[],timetable:[],breaks:[]};
  const event = {collection:'events',intent:'add',fields:{title:'Training',start:'2026-12-15T17:00',personIds:['max']}};
  assert.equal(await planForward(text,context,data),null);
  assert.equal((await planForward(text,context,data,[event])).length,1);
  assert.equal(await planForward('Subject: New venue',context,data,[{...event,intent:'update'}]),null);
  assert.equal(await planForward('Subject: No session',context,data,[{...event,intent:'cancel'}]),null);
  assert.deepEqual(await planForward(text,context,data,[]),[]);
});

test('reviewing a meeting change patches the original event, preserving attendance, start time and tasks',async()=>{
  const {saveMailChange} = await import('../web/mail-change.js');
  const original = {id:'practice',title:'Junior practice',club:'hoops',meet:'08:30',start:'2026-12-15T09:00',attendBy:{max:'going'}};
  const m = {proposal:{intent:'update',fields:{meet:'08:15',title:'New meeting time',club:'hoops'}},original,user:'u',household:'h',forwardedId:'mail',onlyRow:true};
  const s = {events:[original],clubs,role:'owner',user:{uid:'u'},household:{id:'h'}};
  const form = new FormData(); form.set('mailChangeTarget','practice'); form.append('apply','meet');
  const patches = [];
  await saveMailChange({s,m,store:{patchFromMail:(...args)=>patches.push(args)},open:()=>{},notify:()=>{}},form);
  assert.deepEqual(patches,[['mail','practice',{meet:'08:15'},{meet:'08:30'},true]]);
  assert.equal(original.attendBy.max,'going');
});

test('changing camp participants only patches an explicit, current profile selection on the identified event',async () => {
  const {changeFields,changeTarget} = await import('../web/mail-change.js');
  const camp = {id:'camp',title:'Spring camp – Juniors',start:'2027-02-25',kid:'both',attendBy:{mira:'going'}};
  const similar = {...camp,id:'other',title:'Juniors spring camp'};
  const s = {events:[similar,camp],people:context.people};
  const proposal = {intent:'update',changeParticipants:true,fields:{title:'Spring camp - Juniors',personIds:['mira']}};
  assert.equal(changeTarget(s,proposal),camp);
  assert.deepEqual(changeFields(camp,proposal,clubs,s.people),{personIds:['mira']});
  assert.deepEqual(changeFields(camp,{...proposal,changeParticipants:false},clubs,s.people),{});
  assert.deepEqual(changeFields(camp,{...proposal,unresolvedPerson:true},clubs,s.people),{});
  assert.deepEqual(changeFields(camp,proposal,clubs,[]),{});
  assert.deepEqual(changeFields({...camp,kid:'mira'},proposal,clubs,s.people),{});
  s.events.push({...camp,start:'2027-02-26',id:'second'});
  assert.equal(changeTarget(s,{...proposal,matchedId:'camp'}),undefined);
  assert.equal(changeTarget(s,{...proposal,previousDate:'2027-02-25'}),camp);
});

test('a different numbered club using the same mail platform keeps its own team label', async () => {
  const data = {...context, clubs:[{...clubs[0],contact:'platform@example.org'}],household:{timezone:context.timezone},events:[],routine:[],todos:[],timetable:[],breaks:[]};
  const sender = 'BB 59 Juniors <platform@example.org>';
  const [event] = await planForward('Subject: Invitation',{...context,sender},data,[
    {collection:'events',intent:'add',fields:{title:'Basketball practice',start:'2026-12-15T17:00',personIds:['max']}},
  ]);
  assert.equal(event.fields.club,undefined);
  assert.equal(event.fields.team,'BB59');
});

test('translated optional invitations keep the original activity, attendance and linked tasks', async () => {
  const {emailCopies,matchNoticeEvent} = await import('../web/notice-matches.js');
  const start = '2026-12-12T10:30', end = '2026-12-12T12:00', place = 'Birch Hall';
  const original = {id:'extra-juniors',title:'Extra volleyball training (U16)',personIds:['mira'],start,end,place,
    club:'volley',optional:true,attendBy:{mira:'going'},notes:'Bring knee pads.'};
  const proposed = {title:'F15: Extra träning med F16',personIds:['mira'],start,end,place,club:'volley'};
  const s = {...context,household:{timezone:context.timezone},events:[original],
    clubs:[...clubs,{id:'volley',name:'Birch Volley',kids:['mira']}],todos:[{id:'answered',eventId:original.id,done:true}]};
  const row = {collection:'events',intent:'add',matchedId:original.id,fields:proposed};
  const [result] = await planForward('Subject: Invitation',context,s,[row]);
  assert.equal(result.exists,true);
  assert.equal(result.id,original.id);
  assert.equal(original.attendBy.mira,'going');
  assert.equal(original.optional,true);
  assert.equal(s.todos[0].done,true);
  assert.equal(matchNoticeEvent(s,{...row,matchedId:undefined}).id,original.id);
  assert.equal(matchNoticeEvent(s,{fields:{title:'Junior session',start,personIds:['mira']}}),null);
  assert.equal(matchNoticeEvent(s,{...row,fields:{...proposed,place:'South Hall'}}),null);
  assert.equal(matchNoticeEvent(s,{...row,fields:{...proposed,personIds:['max']}}),null);
  assert.equal(matchNoticeEvent(s,{...row,fields:{...proposed,club:'hand'}}),null);
  assert.equal(matchNoticeEvent(s,{...row,matchedId:undefined,fields:{...proposed,personIds:['max']}}),undefined);
  assert.equal(matchNoticeEvent({...s,events:[original,{...original,id:'another'}]},row),null);
  assert.equal(matchNoticeEvent({...s,events:[{...original,status:'cancelled'}]},row),null);
  const copy = {...proposed,id:'email-' + 'e'.repeat(64)};
  const calendar = {...s,events:[original,copy,{...copy,id:'email-' + 'f'.repeat(64),club:'hand'}]};
  assert.deepEqual(emailCopies(calendar).map(p=>[p.copy.id,p.original.id]),[[copy.id,original.id]]);
  copy.hidden = true;
  assert.equal(emailCopies(calendar)[0].original.id,original.id);
  assert.equal(original.notes,'Bring knee pads.');
});

test('two weekly invitations and a translated extra practice keep the family entries',async()=>{
  const {emailCopies,invitationPair} = await import('../web/notice-matches.js');
  const {eligiblePair} = await import('../web/mail-reconciliation.js');
  const {compareMailCopies} = await import('../shared/ai-extract.js');
  const weekly = (id,day,place) => ({id,day,place,label:'Basket',start:'17:00',end:'18:00',personIds:['max'],club:'hoops'});
  const dates = ['2026-12-15T17:00','2026-12-17T17:00','2026-12-12T10:30'];
  const events = dates.map((start,i) => ({id:'email-' + String(i).repeat(64),start,
    title:['Träning – BB50 Pojkar','*Träning','F15: Extra träning med F16'][i],
    personIds:[i < 2 ? 'max' : 'mira'],place:['Birch Hall C','Birch Hall B',''][i],club:i < 2 ? 'hoops' : 'volley'}));
  const canonical = {id:'extra',start:dates[2],end:'2026-12-12T12:00',title:'Extra volleyball training (U16)',
    personIds:['mira'],optional:true,club:'volley',attendBy:{mira:'going'},place:'Birch Hall'};
  const s = {...context,household:{timezone:context.timezone},events:[...events,canonical],routine:[weekly('tue',2,'Birch Hall C'),weekly('thu',4,'Birch Hall B')]};
  const pairs = emailCopies(s);
  assert.deepEqual(pairs.map(p=>p.original.occurrenceId),['r:tue:2026-12-15','r:thu:2026-12-17','extra']);
  assert.ok(pairs.every(eligiblePair));
  const reader = {provider:'anthropic',key:'test',model:'claude-haiku-5-5'};
  const fake = decisions => async(_url,options) => {
    const body = JSON.parse(options.body), name = body.tools[0].name;
    assert.equal(name,'compare_schedule_invitations');
    const sent = JSON.parse(body.messages[0].content[0].text);
    assert.deepEqual(sent.pairs.map(p=>p.scheduled.source),['weekly practice','weekly practice','family calendar event']);
    assert.ok(!JSON.stringify(sent).includes('attendBy'));
    return Response.json({stop_reason:'tool_use',content:[{type:'tool_use',name,input:{decisions}}]});
  };
  const prompts = pairs.map(p=>invitationPair(s,p));
  assert.deepEqual(await compareMailCopies(reader,prompts,undefined,fake([{pair:3,outcome:'same'},{pair:1,outcome:'same'},{pair:2,outcome:'separate'}])),['same','separate','same']);
  await assert.rejects(compareMailCopies(reader,prompts,undefined,fake([{pair:1,outcome:'same'}])),/could not finish/);
  const [first] = pairs;
  for (const edit of [{meet:'16:30'},{place:'West Hall'},{attendBy:{max:'not'}},{hidden:false,mailDuplicateOf:'kept'},{end:'2026-12-15T19:00'}])
    assert.equal(eligiblePair({...first,copy:{...first.copy,...edit}}),false);
  for (const {copy,original} of pairs) {
    const [planned] = await planForward('Training invitation',context,s,[{collection:'events',intent:'confirm',matchedId:original.occurrenceId,fields:copy}]);
    assert.equal(planned.exists,true); assert.equal(planned.id,original.occurrenceId);
  }
  assert.equal(canonical.attendBy.mira,'going');
});

test('a late match from a previous family or a changed venue cannot hide a current event',async()=>{
  const {mailReconciliation} = await import('../web/mail-reconciliation.js');
  const start = '2026-12-17T17:00', copy = {id:'email-'+'0'.repeat(64),title:'Training',start,place:'Birch Hall',personIds:['max']};
  const keeper = {...copy,id:'original',title:'Basket'};
  const state = {...context,household:{timezone:context.timezone},events:[copy,keeper]};
  const reader = {provider:'anthropic',automatic:true};
  let connected = true, archived = 0, saved = 0;
  for (const change of ['venue','switch']) {
    keeper.place = copy.place; connected = true;
    const started = Promise.withResolvers(), decision = Promise.withResolvers();
    const reconciler = mailReconciliation({state,session:() => connected ? {scope:'one',reader} : null,
      load:async()=>({}),save:async()=>{ saved++; },archive:async()=>{ archived++; },changed:()=>{},
      compare:async()=>{ started.resolve(); return decision.promise; }});
    reconciler.select(); await started.promise;
    if (change === 'venue') keeper.place = 'South Hall';
    else { connected = false; reconciler.select(); }
    decision.resolve(['same']);
    await new Promise(resolve=>setTimeout(resolve,30));
    connected = false; reconciler.select();
  }
  assert.equal(archived,0);
  assert.equal(saved,1);
});

test('one club volunteer meeting can be filed under a parent, a child or the whole family',async()=>{
  const {emailCopies,invitationPair} = await import('../web/notice-matches.js');
  const start = '2026-12-14T18:00', keeper = {id:'club-meeting',title:'Birch HC volunteer training',
    personIds:['mira'],club:'hand',kind:'fan',optional:true,start};
  const copy = {id:'email-'+'4'.repeat(64),title:'Utbildningsmötet för Birch HC-föräldrar inför vintercupen',
    personIds:['adult'],club:'hand',start};
  const other = {id:'keepers',title:'Goalkeeper practice',club:'hand',personIds:['mira'],start};
  const data = {...context,household:{timezone:context.timezone},people:[...context.people,{id:'adult',kind:'adult',name:'Alex'}],
    events:[copy,keeper,other],todos:[]};
  for (const assignments of [['adult'],[]]) {
    const notice = {...copy,personIds:assignments};
    const s = {...data,events:[notice,keeper,other]};
    const pairs = emailCopies(s);
    assert.deepEqual(pairs.map(p=>p.original.id).sort(),['club-meeting','keepers']);
    const pair = invitationPair(s,pairs.find(p=>p.original.id===keeper.id));
    assert.equal(pair.differentProfiles,true);
    assert.equal(pair.scheduled.end,undefined);
    assert.doesNotMatch(JSON.stringify(pair),/Alex|mira|email-444/);
    const message = {collection:'events',intent:'confirm',matchedId:keeper.id,sharedClubMeeting:true,fields:notice};
    const [existing] = await planForward('Subject: Parents and volunteers',context,s,[message]);
    assert.equal(existing.id,keeper.id);
    assert.equal(existing.exists,true);
    assert.equal(await planForward('Subject: Training',context,s,[{...message,sharedClubMeeting:false}]),null);
  }
  assert.equal(keeper.optional,true);
  assert.deepEqual(keeper.personIds,['mira']);
});

test('cross-profile matching requires an explicit shared meeting and checks every alternative before hiding a copy',async()=>{
  const {mailReconciliation} = await import('../web/mail-reconciliation.js');
  const {compareMailCopies} = await import('../shared/ai-extract.js');
  const start = '2026-12-14T18:00', copy = {id:'email-'+'d'.repeat(64),title:'Birch HC föräldramöte',start,personIds:['parent'],club:'hand'};
  const base = {title:'Birch HC volunteer training',start,club:'hand',personIds:['mira']};
  const competing = Array.from({length:12},(_,i)=>({...base,title:'Group '+i,id:'other'+i}));
  const state = {...context,household:{timezone:context.timezone},events:[copy,...competing,{...base,id:'meeting'}]};
  const reader = {provider:'anthropic',key:'test',model:'claude-haiku-5-5'};
  for (const [result,expected] of [['sharedMeeting',['meeting']],['twoMatches',[]],['same',[]],['uncertain',[]]]) {
    let connected = true, batches = 0, cache = {}, hidden = [];
    const done = Promise.withResolvers();
    const flow = mailReconciliation({state,session:()=>connected ? {scope:'one',reader} : null,
      load:async()=>cache, save:async(_k,outcomes)=>Object.assign(cache,outcomes),
      compare:(r,pairs,signal)=>compareMailCopies(r,pairs,signal,async(_url,options)=>{
        const body = JSON.parse(options.body), {pairs:items} = JSON.parse(body.messages[0].content[0].text);
        batches++;
        return Response.json({stop_reason:'tool_use',content:[{type:'tool_use',name:body.tools[0].name,input:{
          decisions:items.map(p=>({pair:p.pair,outcome:result==='twoMatches' ?
            ([base.title,'Group 0'].includes(p.scheduled.title) ? 'sharedMeeting' : 'separate') :
            (p.scheduled.title===base.title ? result : 'separate')}))}}]});
      }),
      archive:async p=>{assert.equal(batches,2);hidden.push(p.original.id);},
      changed:status=>{if(status.classifications && batches===2)done.resolve();},
    });
    flow.select(); await done.promise; connected=false; flow.select();
    assert.deepEqual(hidden,expected);
  }
  assert.equal(await planForward('Training',context,state,[{collection:'events',intent:'add',fields:copy}]),null);
});

test('two legacy email entries can describe one shared meeting with two stated finish times', async () => {
  const {emailCopies} = await import('../web/notice-matches.js');
  const {mailReconciliation} = await import('../web/mail-reconciliation.js');
  const start = '2026-12-14T18:00';
  const notice = {id:'old-mail',source:'email',hidden:false,title:'Föräldramöte för cupen',personIds:['adult'],
    club:'hand',start,end:'2026-12-14T19:30'};
  const meeting = {id:'email-'+'4'.repeat(64),title:'Club volunteer training',personIds:['mira'],club:'hand',
    optional:true,start,end:'2026-12-14T20:30'};
  const practice = {id:'practice',title:'Junior goalkeeper practice',club:'hand',personIds:['mira'],start};
  const s = {...context, events:[notice,meeting,practice]};
  for (const decision of ['sharedMeeting','same','uncertain','separate']) {
    const pair = emailCopies(s).find(p => p.emailPeer);
    assert.equal(pair.copy.id,notice.id);
    assert.equal(pair.original.id,meeting.id);
    const archived = [], done = Promise.withResolvers(), reader = {provider:'anthropic'};
    let active = true;
    const flow = mailReconciliation({state:s, session:()=>active ? {scope:'one',reader} : null,
      load:async()=>({}),save:async()=>{},compare:async(_reader,pairs)=>pairs.map(p =>
        p.scheduled.title === practice.title ? 'separate' : decision),
      archive:async pair=>archived.push(pair.copy.id),
      changed:s=>{if(s.classifications) done.resolve();}});
    flow.select(); await done.promise; active=false; flow.select();
    assert.deepEqual(archived,decision === 'sharedMeeting' ? [notice.id] : []);
  }
  assert.equal(meeting.end,'2026-12-14T20:30');
  assert.equal(notice.end,'2026-12-14T19:30');
  const unmarked = {...s, events:[{...notice,source:'manual'},{...meeting,id:'original',source:'manual'}]};
  assert.equal(emailCopies(unmarked).length,0);
  assert.equal(emailCopies(unmarked,undefined,'2026-12-14',true)[0].original.id,'original');
  // The artifact's stable ID survives older schedule imports which set source to manual.
  const legacy = {...unmarked,events:[unmarked.events[0],{...unmarked.events[1],id:'ev-20261214-hand-volunteers'},practice]};
  assert.deepEqual(emailCopies(legacy).map(p=>[p.copy.id,p.original.id]),[['old-mail','ev-20261214-hand-volunteers']]);
});

test('saved bilingual meeting notices appear once without a Gmail or model session and retain conflicting details', async () => {
  const {entries} = await import('../web/screens.js');
  const {itemFor} = await import('../web/flows.js');
  const date = '2026-12-14', start = date+'T18:00';
  const briefing = {id:'brief',title:'Birch HC volunteer training meeting for Vintercupen',source:'manual',personIds:['child'],
    club:'hand',optional:true,start,end:date+'T20:30'};
  const invite = {id:'notice',title:'Utbildningsmötet – Birch HC-föräldrar inför Vintercupen 2026',source:'manual',personIds:['adult'],
    club:'hand',place:'Microsoft Teams (online)',start,end:date+'T19:30'};
  const swim = {id:'swim',title:'Swimming',start:date+'T19:30',end:date+'T20:15',personIds:['child']};
  const practice = {...swim,id:'practice',title:'Practice',start};
  const s = {...context,events:[briefing,invite,swim,practice]};
  const rows = () => entries(s,date,date);
  const meeting = rows().find(r=>r.meetingNotices);
  assert.deepEqual(meeting.meetingNotices.map(r=>r.id).sort(),['brief','notice']);
  assert.equal(meeting.differentEnds,true);
  assert.equal(meeting.eligible,true);
  assert.equal(rows().length,3);
  assert.equal(itemFor(s,'brief').id,'brief');
  assert.equal(itemFor(s,'notice').id,'notice');
  assert.deepEqual(entries(s,date,date,'adult').map(r=>r.id),['notice']);
  assert.deepEqual(entries(s,date,date,'child').map(r=>r.id).sort(),['brief','practice','swim']);
  const incoming = {collection:'events',intent:'confirm',fields:{...invite}};
  const baseline = {...s,events:[briefing,practice,swim]};
  assert.equal(await planForward('Club meeting',context,baseline,[incoming]),null);
  const sameTimes = {...incoming,fields:{...invite,place:'',end:briefing.end}};
  const [confirmation] = await planForward('Club meeting',context,baseline,[sameTimes]);
  assert.equal(confirmation.exists,true);
  assert.equal(confirmation.id,briefing.id);
  s.events[0] = {...briefing,hidden:false,mailDuplicateOf:'notice'};
  assert.equal(rows().length,4);
  s.events[0] = briefing;
  s.events.push({...invite,id:'second'});
  assert.equal(rows().length,5);
  s.events.pop();
  s.events[0] = {...briefing,team:'Team A'};
  s.events[1] = {...invite,team:'Team B'};
  assert.equal(rows().length,4);
  s.events[0] = {...briefing,title:'Birch HC volunteer training meeting for Sommarcupen'};
  assert.equal(rows().length,4);
});

test('the event correction picker limits results and searches beyond the first eight', async () => {
  const {mailChangeOptions} = await import('../web/mail-change.js');
  const events = Array.from({length:137},(_,i)=>({id:'e'+i,title:'Piano lesson '+i,start:'2026-12-11T09:00'}));
  const s = {events,people:[]}, m = {proposal:{fields:{title:'Piano lesson'}}};
  assert.equal((mailChangeOptions(s,m).match(/<option/g) || []).length,9);
  assert.match(mailChangeOptions(s,{...m,search:'lesson 136'}),/value="e136"/);
  assert.doesNotMatch(mailChangeOptions(s,{...m,search:'rugby'}),/value="e\d+"/);
});

test('a date-only body and a timed personal invitation subject resolve to the existing training', async () => {
  const subject = 'Kallelse U12: Extra träning med U13 2026-12-12 10:30 för Mira Example';
  const text = 'Ämne: ' + subject + '\n\nDatum: 2026-12-12';
  const activity = {id:'training',title:'Extra volleyball training (U13)',kid:'mira',kind:'training',club:'volley',
    start:'2026-12-12T10:30',end:'2026-12-12T12:00',optional:true,attendBy:{mira:'going'}};
  const data = {...context,household:{timezone:context.timezone},events:[activity],clubs:[{id:'volley',name:'Birch Volley'}]};
  const sender = {...context,sender:'Birch Volley <club@example.org>'};
  const [parsed] = parseClubNotice(text,sender);
  assert.deepEqual([parsed.fields.title,parsed.fields.start,parsed.fields.personIds,parsed.needsReview],
    ['U12: Extra träning med U13',activity.start,['mira'],[]]);
  const [result] = await planForward(text,sender,data);
  assert.equal(result.exists,true);
  assert.equal(result.id,activity.id);
  for (const unclear of [text.replace('Mira Example','Another Child'),text.replace('Datum: 2026-12-12','Träning den 12 december kl. 12:30')]) {
    assert.equal(await planForward(unclear,sender,data),null);
  }
  const [other] = await planForward('Subject: Tournament\n\nCup on December 13.',sender,data);
  assert.equal(other.fields.start,'2026-12-13');
});

test('incomplete session emails stay in review across translations, weekly schedules and repeat scans', async () => {
  const {planGmailRows} = await import('../web/forwarded-updates.js');
  const {automaticMailRows} = await import('../shared/mail-import.js');
  const {matchNoticeEvent} = await import('../web/notice-matches.js');
  const date = '2026-12-15', document = 'Ämne: Inbjudan till extra träning\n\nTräning den 15 december.';
  const state = {...context,household:{timezone:context.timezone},events:[],
    routine:[{id:'weekly',day:2,label:'Volleyball practice',kind:'training',club:'volley',personIds:['mira'],start:'10:30',end:'12:00'}]};
  const fields = {title:'Extra träning',kind:'training',club:'volley',personIds:[],start:date};
  const proposed = [{collection:'events',intent:'add',fields}];
  assert.equal(matchNoticeEvent(state,proposed[0]),null);
  for (const schedule of [state,{...state,routine:[]}]) {
    const expected = {reason:'details'};
    assert.deepEqual(await planGmailRows(document,context,schedule),expected);
    assert.deepEqual(await planGmailRows(document,context,schedule,proposed),expected);
  }
  assert.deepEqual(automaticMailRows(document,context),[]);
  assert.deepEqual(await planGmailRows(document,context,{...state,routine:[]},[{...proposed[0],fields:{...fields,start:date+'T10:30'}}]),{reason:'details'});
  const invented = [{...proposed[0],fields:{...fields,title:'All-day training',personIds:['mira']}}];
  assert.deepEqual(await planGmailRows(document,context,{...state,routine:[]},invented),{reason:'details'});
  const wholeDay = 'All-day training for Mira on December 15.';
  const [genuine] = await planForward(wholeDay,context,{...state,routine:[]},[{...proposed[0],fields:{...fields,personIds:['mira']}}]);
  assert.equal(genuine.fields.start,date);
  const [other] = await planForward('Training for Max at 15:00',context,state,[{...proposed[0],
    fields:{...fields,personIds:['max'],start:date+'T15:00'}}]);
  assert.equal(other.exists,undefined);
  assert.equal(other.fields.start,date+'T15:00');
});
