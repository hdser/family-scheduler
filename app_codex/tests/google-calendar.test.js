import assert from 'node:assert/strict';
import test from 'node:test';
import { googleCalendarApi, syncCalendar, writableCalendars } from '../web/google-calendar.js';
import { changeLines, updateTracker } from '../web/schedule-updates.js';
import { planForward } from '../web/forwarded-updates.js';

const now = new Date('2026-12-08T07:00:00Z'), zone = 'Europe/Stockholm';
const calendar = {calendarId:'fictional-family',type:'family'};
const event = {id:'cup',title:'Winter Cup',start:'2026-12-12T09:00',end:'2026-12-12T15:00',
  meet:'08:30',place:'North Arena',personIds:['kid'],notes:'Private coaching notes'};
function household() {
  return {household:{id:'test-family',timezone:zone},people:[{id:'kid',name:'Alex'},{id:'parent',name:'Sam'}],
    events:[{...event}],routine:[],timetable:[],todos:[]};
}
function fixtureApi() {
  const rows = new Map(), writes = [];
  return {rows,writes,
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
    {id:'mtg',kind:'work',person:'parent',date:'2026-12-15',start:'13:00',end:'14:30',label:'Meeting'},
    {id:'other',kind:'work',person:'other',date:'2026-12-15',start:'07:00',end:'15:00',label:'Other shift'}];
  assert.deepEqual(await syncCalendar(api,data,calendar,now),{added:0,updated:0,removed:0,board:1});
  data.events[1].attendBy = {kid:'going'};
  assert.equal((await syncCalendar(api,data,calendar,now)).added,1);
  const allDay = [...api.rows.values()].find(r=>r.start);
  assert.deepEqual([allDay.start,allDay.end],[{date:'2026-12-14'},{date:'2026-12-15'}]);
  const work = fixtureApi();
  assert.equal((await syncCalendar(work,data,{type:'work',calendarId:'shifts',personId:'parent'},now)).added,1);
  const [shift] = work.rows.values();
  assert.match(shift.summary,/Sam/); assert.equal(shift.end.dateTime,'2026-12-15T13:30:00.000Z');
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
