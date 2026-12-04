import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanFixtures, fixtureId, gamesPage, handballFixtures, handballPage, publicUrl, readFixtureFile, savedFixture, teamMatches } from '../shared/fixture-source.js';
import { fixtureImportView, makeFixtureRecords } from '../web/fixture-import.js';
import { validateScheduleRecords } from '../shared/schedule-persistence.js';

const league = 'https://handbollplay.se/sample-league/games/event/junior-cup';
const badge = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==';
const row = {type:'game',ident:'game-01',title:'Maple HK 1 – Berry HK',start_at:1796569200,end_at:1796572800,
  location:{name:'Maple Hall'},home_team:{name:'Maple HK 1',club_name:'Maple HK',badge_image:{md:'https://public.example.org/maple.png'}},away_team:{name:'Berry HK'}};
const zone='Europe/Stockholm';

test('league URLs resolve to bounded public fixture pages; links cannot carry a password', () => {
  const parsed = handballPage(publicUrl(league));
  assert.deepEqual(parsed,{company:'sample-league',event:'junior-cup'});
  assert.equal(gamesPage(parsed,2),'https://solidsport.com/api/play_v1/events/event/junior-cup/games/upcoming?company=sample-league&page=2&per_page=100');
  assert.equal(publicUrl('webcal://sport.example.org/cal').protocol,'https:');
  for(const url of ['https://me:password@example.org/','https://127.0.0.1/','http://sport.example.org/','javascript:void(0)']) assert.throws(()=>publicUrl(url));
});
test('the league file and portable packet retain source identity, club aliases and the household clock', async () => {
  const file=await readFixtureFile(JSON.stringify([row,row]),zone), [fixture]=file.fixtures;
  assert.equal(file.fixtures.length,1);
  assert.equal(fixture.key,'solidsport:game-01');
  assert.equal(fixture.homeLogo,'https://public.example.org/maple.png');
  assert(teamMatches(fixture,'Maple')); assert(!teamMatches(fixture,'Green'));
  const packet={ format:'kinday-fixtures', version:1, timezone:zone, fixtures:[{...fixture,homeImage:badge}] };
  const copied=await readFixtureFile(JSON.stringify(packet),'America/New_York');
  assert.equal(copied.fixtures[0].start,handballFixtures([row],'America/New_York')[0].start);
  assert.equal(copied.fixtures[0].homeImage,badge);
  assert.equal(await fixtureId(copied.fixtures[0].key),await fixtureId(fixture.key));
});
test('normal calendars skip cancelled fixtures, preserve all-day dates, timezone, places and stable identities', async()=>{
  const vevent=(id,lines)=>['BEGIN:VEVENT','UID:'+id,...lines,'END:VEVENT'].join('\r\n');
  const text=['BEGIN:VCALENDAR','VERSION:2.0',vevent('round1',['DTSTART:20270102T150000Z','SUMMARY:Maple vs Berry','LOCATION:Youth Hall']),
    vevent('reserve',['DTSTART;VALUE=DATE:20270104','SUMMARY:Cup day']),vevent('cancel',['DTSTART;VALUE=DATE:20270103','SUMMARY:Cancelled match','STATUS:CANCELLED']),'END:VCALENDAR'].join('\r\n');
  const {fixtures}=await readFixtureFile(text,zone);
  assert.equal(fixtures.length,2); assert.equal(fixtures[0].start,'2027-01-02T16:00');
  assert.equal(fixtures[0].away,'Berry'); assert.equal(fixtures[0].place,'Youth Hall'); assert.equal(fixtures[1].start,'2027-01-04');
});
test('possible matches, confirmed board programmes and crest-only reimports keep existing choices', async()=>{
  const fixture={...handballFixtures([row],zone)[0],homeImage:badge,awayImage:badge};
  const input={person:'alva',clubName:'Maple HK',sport:'Handball',query:'Maple'};
  const state={clubs:[],events:[],teamSymbols:[]};
  const result=await makeFixtureRecords(state,[fixture],input);
  validateScheduleRecords(result.records);
  const club=result.records.find(r=>r.collection==='clubs'), event=result.records.find(r=>r.collection==='events');
  assert.equal(club.fields.symbol,badge); assert.equal(event.fields.club,club.id);
  assert.equal(event.fields.status,'tentative'); assert.deepEqual(event.fields.personIds,['alva']);
  assert.equal(event.fields.games[0].away,'Berry HK');
  const old={...event.fields,id:'board-export-1',title:'Confirmed match',attendBy:{alva:'going'},status:'confirmed'};
  assert.equal(savedFixture([old],fixture,event.id),old);
  const retried=await makeFixtureRecords({...state,clubs:[{id:club.id,...club.fields}],events:[old]},[fixture],input);
  assert.equal(retried.records.filter(r=>r.collection==='events').length,0);
  assert.equal(old.attendBy.alva,'going'); assert(retried.logos.length);
});
test('Local offers the file flow and viewers see a read-only explanation',()=>{
  const view=(role,deviceOnly)=>fixtureImportView({role,deviceOnly},{name:'fixture-import'})[1];
  assert.match(view('owner',true),/offline phone/i); assert.doesNotMatch(view('owner',true),/name="url"/);
  assert.match(view('owner',false),/name="url"/); assert.doesNotMatch(view('viewer',false),/<form/);
  assert.throws(()=>cleanFixtures({fixtures:Array(1201)}),/1,200/);
});

test('a blocked official link gives the Mac helper only to loopback pages; hosted imports stay in the browser',async(t)=>{
  const {loadFixtureLink}=await import('../web/fixture-links.js');
  const requests=[];
  t.mock.method(globalThis,'fetch',async target=>{
    const url=String(target); requests.push(url);
    if (url.startsWith('https:')) throw new TypeError('Cross-origin response unavailable.');
    return Response.json({error:'This competition is too large.'},{status:502});
  });
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'location');
  const set=(url)=>Object.defineProperty(globalThis,'location',{configurable:true,value:new URL(url)});
  t.after(()=>descriptor?Object.defineProperty(globalThis,'location',descriptor):delete globalThis.location);
  set('https://kin.example.org');
  await assert.rejects(loadFixtureLink(publicUrl(league),zone),/Cross-origin/);
  assert.equal(requests.length,1);
  set('http://127.0.0.1:4173');
  await assert.rejects(loadFixtureLink(publicUrl(league),zone),/too large or slow/);
  assert.equal(requests.at(-1),'/local-fixtures/handbollplay/sample-league/junior-cup');
});
