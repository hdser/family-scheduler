import assert from 'node:assert/strict';
import test from 'node:test';
import { googleCalendarApi, syncCalendar, writableCalendars } from '../web/google-calendar.js';
import { changeLines, updateTracker } from '../web/schedule-updates.js';
import { planForward } from '../web/forwarded-updates.js';
import { calendarConnectionView } from '../web/calendar-connections-ui.js';

const now = new Date('2026-12-08T07:00:00Z'), zone = 'Europe/Stockholm';
const calendar = {calendarId:'fictional-family',type:'family'};
const event = {id:'cup',title:'Winter Cup',start:'2026-12-12T09:00',end:'2026-12-12T15:00',
  meet:'08:30',place:'North Arena',personIds:['kid'],notes:'Private coaching notes'};
function household() {
  return {household:{id:'test-family',timezone:zone},people:[{id:'kid',name:'Alex'},{id:'parent',name:'Sam'}],
    events:[{...event}],routine:[],timetable:[],todos:[]};
}
function fixtureApi() {
  const rows = new Map(), writes = [], patches = [];
  return {rows,writes,patches,
    async list(path,query) {
      if (query.q) return [...rows.values()].filter(r=>r.description?.includes('[team-sheet:'));
      return [...rows.values()].filter(r=>r.extendedProperties?.private.kindayStream === query.privateExtendedProperty.split('=')[1] && r.status !== 'cancelled');
    },
    async send(path, {method = 'GET',body,etag}) {
      const id = body?.id || path.split('/').at(-1), old = rows.get(id);
      if (method === 'GET') return old;
      if (method === 'POST' && old) throw Object.assign(Error(),{status:409});
      if (method !== 'POST') assert.equal(etag, old.etag);
      writes.push(method);
      if (method === 'PATCH') patches.push(body);
      rows.set(id,method === 'DELETE' ? {id,status:'cancelled'} : {...old,...structuredClone(body),etag:'v'+writes.length});
    }};
}
test('calendar sync creates one practical time, corrects the same entry and cancels only its own copy',async () => {
  const data = household(), api = fixtureApi();
  api.rows.set('personal',{id:'personal',summary:'Other appointment'});
  const sync = () => syncCalendar(api,data,calendar,now);
  assert.equal((await sync()).added,1);
  const copy = [...api.rows.values()].find(r=>r.extendedProperties);
  assert.equal(copy.start.dateTime,'2026-12-12T07:30:00.000Z');
  assert.match(copy.summary,/Alex · Winter Cup/);
  assert.match(copy.description,/Starts 09:00/);
  assert.doesNotMatch(JSON.stringify(copy),/coaching notes|test-family/);
  await sync(); assert.deepEqual(api.writes,['POST']);
  data.events[0].meet = '08:15';
  assert.equal((await sync()).updated,1);
  assert.equal(api.rows.get(copy.id).start.dateTime,'2026-12-12T07:15:00.000Z');
  data.events[0].status = 'cancelled'; assert.equal((await sync()).removed,1);
  assert.equal(api.rows.get('personal').summary,'Other appointment');
  data.events[0].status = 'confirmed'; assert.equal((await sync()).added,1);
  assert.equal((await sync()).added,0);
});
test('the existing board, attendance, all-day dates, and separate work destination',async () => {
  const data = household(), api = fixtureApi();
  api.rows.set('board',{id:'board',description:'Original board <small>[team-sheet:ev:cup]</small>'});
  data.events.push({id:'opt',title:'Extra practice',optional:true,start:'2026-12-14',personIds:['kid']});
  data.timetable = [{id:'shift',kind:'work',person:'parent',date:'2026-12-15',start:'08:00',end:'13:00',label:'Shift'},
    {id:'mtg',kind:'work',person:'parent',date:'2026-12-15',start:'13:00',end:'14:30',label:'Meeting',place:'Central Library'},
    {id:'other',kind:'work',person:'other',date:'2026-12-15',start:'07:00',end:'15:00',label:'Other shift'}];
  assert.deepEqual(await syncCalendar(api,data,calendar,now),{added:0,updated:0,removed:0,board:1});
  data.events[1].attendBy = {kid:'going'};
  assert.equal((await syncCalendar(api,data,calendar,now)).added,1);
  const allDay = [...api.rows.values()].find(r=>r.start);
  assert.deepEqual([allDay.start,allDay.end],[{date:'2026-12-14'},{date:'2026-12-15'}]);
  const work = fixtureApi();
  assert.equal((await syncCalendar(work,data,{type:'work',calendarId:'shifts',personId:'parent'},now)).added,1);
  const [shift] = work.rows.values();
  assert.equal(shift.summary,'Work · Central Library'); assert.equal(shift.colorId,undefined);
  assert.equal(shift.end.dateTime,'2026-12-15T13:30:00.000Z');
});
test('repair existing KinDay colors in place from tagged board sessions and distinguish family-wide activities',async () => {
  const data = household(), api = fixtureApi(), styleCache = {};
  data.people.push({id:'sibling',name:'Charlie',color:'#d50000'});
  data.events.push({...event,id:'practice',title:'Swim lesson',personIds:['sibling']},
    {...event,id:'together',title:'Family walk',personIds:['kid','sibling']},
    {...event,id:'house',title:'Dinner',personIds:[]});
  data.routine = ['kid','sibling'].map(kid=>({id:'weekly-'+kid,kid,label:'Weekly practice',day:2,
    start:'13:00',end:'14:00',to:'2026-12-01'}));
  const sync = () => syncCalendar(api,data,{...calendar,styleCache},now);
  await sync();
  for (const [id,row] of api.rows) {
    delete row.colorId;
    if (row.summary.endsWith('Dinner')) row.summary = 'Dinner';
    row.reminders = {useDefault:true}; row.etag = 'old-'+id;
  }
  const ids = [...api.rows.keys()];
  const past = ['kid','sibling'].map((kid,i)=>({description:'[team-sheet:r:weekly-'+kid+':2026-12-01]',colorId:['11','10'][i]}));
  const originalList = api.list; let historicalReads = 0;
  api.list = async (path,q) => {
    if (q.q && q.timeMax === now.toISOString()) { historicalReads++; return past; }
    if (q.q) return [{description:'[team-sheet:ev:foreign]',colorId:'5'}];
    assert.match(q.fields,/colorId/);
    return originalList(path,q);
  };
  const newSession = {...calendar,styleCache:{}};
  assert.equal((await syncCalendar(api,data,newSession,now)).updated,4);
  assert.deepEqual([...api.rows.keys()],ids);
  const colors = Object.fromEntries([...api.rows.values()].map(row=>[row.summary,row.colorId]));
  assert.deepEqual(colors,{'Alex · Winter Cup':'11','Charlie · Swim lesson':'10','Family · Family walk':'8','Family · Dinner':'8'});
  assert.ok(api.patches.every(fields => Object.keys(fields).every(k=>['colorId','summary'].includes(k))));
  assert.deepEqual(await syncCalendar(api,data,newSession,now),{added:0,updated:0,removed:0,board:0});
  assert.equal(historicalReads,1);
  data.people[0].color = '#039be5';
  data.people[0].useProfileColor = true;
  assert.deepEqual(await syncCalendar(api,data,newSession,now),{added:0,updated:1,removed:0,board:0});
  assert.deepEqual(api.patches.at(-1), {colorId:'7'});
  assert.deepEqual([...api.rows.keys()],ids);
  assert.equal([...api.rows.values()].find(r => r.summary === 'Charlie · Swim lesson').colorId,'10');
  assert.equal((await syncCalendar(api,data,newSession,now)).updated,0);
});
test('first-time family calendars map a custom profile color and honor the artifact household color',async () => {
  const data = household(), api = fixtureApi();
  data.people[0].colour = '#0b8043';
  data.events.push({...event,id:'joint',personIds:[]},{...event,id:'other',title:'Club picnic',personIds:[]});
  api.rows.set('board',{id:'board',description:'[team-sheet:ev:joint]',colorId:'3'});
  await syncCalendar(api,data,calendar,now);
  assert.equal([...api.rows.values()].find(r=>r.summary==='Alex · Winter Cup').colorId,'10');
  assert.equal([...api.rows.values()].find(r=>r.summary==='Family · Club picnic').colorId,'3');
  assert.deepEqual(api.rows.get('board'),{id:'board',description:'[team-sheet:ev:joint]',colorId:'3'});
});
test('work sync lists only people with shifts and restores the chosen worker without silently reassigning a removed profile',() => {
  const s = {...household(), mode:'firebase',role:'owner',googleCalendarAvailable:true,
    googleCalendar:{connected:true,calendars:[{value:'dest',name:'Staff calendar'}],saved:{work:'dest',person:'second'}}};
  s.people.push({id:'second',name:'Robin'});
  s.timetable = [{kind:'work',person:'second'},{kind:'work',person:'parent'},{kind:'school',person:'kid'}];
  const form = () => calendarConnectionView(s)[1].split('id="work-destination"')[1].split('</fieldset>')[0];
  assert.match(form(),/value="second" selected>Robin/);
  assert.match(form(),/value="parent">Sam/);
  assert.doesNotMatch(form(),/Alex/);
  s.people = s.people.filter(p => p.id !== 'second');
  assert.match(form(),/Choose a person/);
  assert.doesNotMatch(form(),/value="parent" selected/);
});
test('chooser paginates writable calendars and never stores a raw ID in a choice value',async () => {
  const queries = [];
  const api = googleCalendarApi('fictional-token',new AbortController().signal,async (url,options) => {
    assert.equal(url.origin,'https://www.googleapis.com'); assert.equal(options.headers.Authorization,'Bearer fictional-token');
    queries.push(url.searchParams.get('pageToken'));
    return Response.json(queries.length === 1 ? {items:[{id:'read',accessRole:'reader'}],nextPageToken:'next'} :
      {items:[{id:'editable@example.invalid',summary:'Family calendar',accessRole:'writer'}]});
  });
  const calendars = await writableCalendars(api);
  assert.deepEqual(queries,[null,'next']); assert.equal(calendars.length,1); assert.match(calendars[0].value,/^[a-f0-9]{64}$/);
});
test('retry recovers the original event ID and a concurrent edit is retried on a later check',async () => {
  const api = fixtureApi(), data = household();
  await syncCalendar(api,data,calendar,now);
  const send = api.send;
  const missingFromList = {...api,list:async()=>[]};
  assert.equal((await syncCalendar(missingFromList,data,calendar,now)).added,0);
  assert.deepEqual(api.writes,['POST']);
  data.events[0].place = 'New venue';
  api.send = async (path,options) => {
    if (options.method === 'PATCH') throw Object.assign(Error('Changed concurrently'),{status:412});
    return send(path,options);
  };
  await assert.rejects(syncCalendar(api,data,calendar,now),{status:412});
  assert.deepEqual(api.writes,['POST']);
  api.send = send;
  assert.equal((await syncCalendar(api,data,calendar,now)).updated,1);
});
const context = {today:'2026-12-08',people:household().people,timezone:zone};
const invite = 'Subject: Volleyball training\nDate: 2026-12-08\n\nOptional volleyball training for Alex on 12 December at 10:30–12:00 at North Hall.\nReply by 12 December at 10:30.';
test('a family forward can add an optional event and its linked RSVP, and replay uses the same IDs',async () => {
  const data = household(), rows = await planForward(invite,context,data);
  assert.equal(rows.length,2);
  const [e,t] = rows;
  assert.equal(e.fields.optional,true); assert.equal(t.fields.eventId,e.id); assert.deepEqual(t.fields.personIds,['kid']);
  assert.equal(t.fields.due,'2026-12-12T10:30');
  data.events.push({...e.fields,id:e.id}); data.todos.push({...t.fields,id:t.id,done:true});
  const repeat = await planForward(invite,context,data);
  assert.equal(repeat[0].exists,true); assert.equal(repeat[1].id,t.id);
  assert.equal(await planForward(invite.replace('Optional','Moved optional'),context,data),null);
  assert.deepEqual(await planForward('Thanks for ordering a shirt.',context,data),[]);
});
test('uncertain or conflicting forwards stay for review; a clear AI reply deadline generates a linked task',async () => {
  const data = household(), make = f => [{collection:'events',fields:f,warnings:[]}];
  const fields = {title:'Winter Cup',start:event.start,place:'South Arena',personIds:['kid']};
  assert.equal(await planForward('Cup invitation',context,data,make(fields)),null);
  assert.equal(await planForward('Cup invitation',context,data,[{...make(fields)[0],warnings:['Check who']}]),null);
  const rows = await planForward('New invitation',context,data,make({...fields,title:'Holiday cup',rsvpBy:'2026-12-10'}));
  assert.equal(rows[1].fields.eventId,rows[0].id);
  assert.equal(rows[1].fields.due,'2026-12-10');
});
test('update summaries coalesce the event and reply, report changed fields and ignore revisions and replay', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const batches = [], tracker = updateTracker(batch=>batches.push(batch)), data = household();
  const rows = await planForward(invite,context,data);
  for (const {collection} of rows) tracker.observe(collection,[],data.people);
  for (const {collection,id,fields} of rows) tracker.observe(collection,[{id,...fields}],data.people);
  t.mock.timers.tick(500); assert.equal(batches.length,1); assert.equal(batches[0].count,2);
  assert.match(batches[0].lines[0].detail,/Alex.*North Hall/); assert.match(batches[0].lines[1].detail,/Due/);
  for (const {collection,id,fields} of rows) tracker.observe(collection,[{id,...fields,revision:9}],data.people);
  t.mock.timers.tick(500); assert.equal(batches.length,1);
  const before = new Map([['cup',event]]), after = new Map([['cup',{...event,meet:'08:15'}]]);
  assert.match(changeLines('events',before,after,data.people)[0].detail,/Meeting.*30.*→.*15/);
  tracker.reset();
  tracker.observe('events',[event],data.people); t.mock.timers.tick(500); assert.equal(batches.length,1);
});

test('opted-in Google reminders follow a corrected meeting on the same event, restore defaults and disappear on cancellation',async () => {
  const data = household(), api = fixtureApi();
  const sync = reminderChoice => syncCalendar(api,data,{...calendar,reminderChoice},now);
  await sync();
  const [id] = api.rows.keys();
  assert.equal(api.rows.get(id).reminders,undefined);
  await sync('kinday');
  const times = () => api.rows.get(id).reminders.overrides.map(r=>r.minutes);
  assert.deepEqual(times(),[810,60]);
  await sync('kinday'); assert.equal(api.writes.length,2);
  data.events[0].meet = '08:15';
  await sync('kinday'); assert.deepEqual(times(),[795,60]); assert.equal(api.rows.size,1);
  await sync('defaults'); assert.deepEqual(api.rows.get(id).reminders,{useDefault:true});
  data.events[0].status = 'cancelled';
  await sync('kinday'); assert.equal(api.rows.get(id).status,'cancelled');
});

test('a translated meeting reuses the linked Google copy and either board ID prevents a second Google entry',async () => {
  const data = household(), api = fixtureApi(), start = '2026-12-14T18:00';
  data.events = [{id:'original',title:'Birch HC volunteer training meeting',club:'birch',personIds:['kid'],start,end:'2026-12-14T20:30'}];
  const sync = () => syncCalendar(api,data,calendar,now);
  assert.equal((await sync()).added,1);
  data.events.push({id:'invite',title:'Utbildningsmötet för Birch HC-föräldrar',club:'birch',personIds:['parent'],
    start,end:'2026-12-14T19:30',place:'Teams'});
  assert.equal((await sync()).added,0);
  assert.equal(api.rows.size,1);
  const [copy] = api.rows.values();
  assert.match(copy.description,/19:30 \/ 20:30/);
  const writes = api.writes.length;
  await sync();
  assert.equal(writes,api.writes.length);
  api.rows.set('board',{id:'board',description:'[team-sheet:ev:original]'});
  const result = await sync();
  assert.equal(result.board,1);
  assert.equal(result.removed,1);
  assert.equal(api.rows.get('board').status,undefined);
});

test('own responses stay quiet while edits from other people still reach schedule updates', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const batches = [], tracker = updateTracker(batch=>batches.push(batch)), people = household().people;
  let cup = {...event}, task = {id:'bag',title:'Pack the bag'};
  const observe = () => {
    tracker.observe('events',[cup],people);
    tracker.observe('todos',[task],people);
    t.mock.timers.tick(500);
  };
  observe();
  tracker.response('first',{group:'events',id:'cup',person:'kid',value:'going'});
  tracker.response('second',{group:'events',id:'cup',person:'kid',value:'maybe'});
  tracker.response('done',{group:'todos',id:'bag',value:true});
  cup = {...cup,attendBy:{kid:'maybe'}};
  task = {...task,done:true};
  observe();
  assert.equal(batches.length,0);
  // A later response from another device can legitimately equal the superseded choice.
  cup = {...cup,attendBy:{kid:'going'}};
  observe();
  assert.equal(batches.length,1);
  tracker.response('reply',{group:'events',id:'cup',person:'kid',value:'not'});
  tracker.response('reopen',{group:'todos',id:'bag',value:false});
  cup = {...cup,place:'New venue',attendBy:{parent:'going',kid:'not'}};
  task = {...task,done:false};
  observe();
  assert.equal(batches.at(-1).count,1);
  assert.match(batches.at(-1).lines[0].detail,/Venue .*New venue/);
  tracker.response('again',{group:'events',id:'cup',person:'kid',value:'maybe'});
  cup = {...cup,attendBy:{kid:'maybe',parent:'not'}};
  observe();
  assert.equal(batches.length,3);
  assert.equal(batches.at(-1).lines[0].id,'cup');
  tracker.response('failed',{group:'todos',id:'bag',value:true});
  tracker.response('failed',null);
  task = {...task,done:true};
  observe();
  assert.equal(batches.at(-1).lines[0].title,'Completed · Pack the bag');
});

test('notification history expires older batches and coalesces the same delivery across two windows', async () => {
  const {recentNotifications,addNotification} = await import('../web/notification-history.js');
  const now = Date.now(), batch = {id:'a',at:now,source:'tab A',count:1,lines:[{title:'School concert',group:'events',id:'concert'}]};
  const copy = {...batch,id:'b',at:now+50,source:'tab B'};
  assert.deepEqual(addNotification([batch],copy),[batch]);
  assert.equal(addNotification([batch],{...copy,lines:[{...batch.lines[0],id:'second-concert'}]}).length,2);
  assert.equal(addNotification([batch],{...batch,id:'later',at:now+20000}).length,2);
  assert.equal(recentNotifications([{...batch,at:now-7*86400000}],now).length,0);
  assert.equal(recentNotifications(Array.from({length:35},(_,i)=>({...batch,at:now-i})),now).length,30);
});

test('fixing a multi-day camp rewrites its Google copy, adds three sessions and is idempotent',async () => {
  const data = household(), api = fixtureApi();
  const camp = {id:'camp',title:'Birch Camp',personIds:['kid'],start:'2027-02-22T09:00',end:'2027-02-25T15:00'};
  const previous = {...camp,rsvpBy:'2026-12-11T12:00'};
  data.events = [camp];
  const sync = () => syncCalendar(api,data,calendar,new Date('2027-02-10T12:00Z'));
  assert.equal((await sync()).added,1);
  const oldId = [...api.rows.keys()][0];
  Object.assign(camp,{dailyHours:true,registrationOpens:previous.rsvpBy});
  const result = await sync();
  assert.equal(result.updated,1);
  assert.equal(result.added,3);
  assert.equal(api.rows.get(oldId).end.dateTime,'2027-02-22T14:00:00.000Z');
  assert.equal([...api.rows.values()].filter(r=>r.start.dateTime.slice(0,10) === r.end.dateTime.slice(0,10)).length,4);
  assert.deepEqual(await sync(),{added:0,updated:0,removed:0,board:0});
  const [line] = changeLines('events',new Map([['camp',previous]]),new Map([['camp',camp]]),data.people);
  assert.match(line.detail,/Feb 22.+Feb 25.+each day/);
  assert.match(line.detail,/Registration opens/);
});
