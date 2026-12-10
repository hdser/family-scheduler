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
