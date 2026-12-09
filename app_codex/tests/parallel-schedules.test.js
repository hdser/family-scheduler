import test from 'node:test';
import assert from 'node:assert/strict';
import { compareScheduleExport } from '../shared/household-import.js';
import { comparisonSummary } from '../shared/schedule-comparison.js';
import { changeTrialEntry, readTrialEntry } from '../web/trial-journal.js';
import { householdImportView, reviewComparison, submitHouseholdImport } from '../web/household-import.js';

const household = {id:'home',name:'Birch family',timezone:'Europe/Stockholm'};
const original = {title:'Cup',start:'2026-12-12T09:40',end:'2026-12-12T13:30',meet:'09:00',club:'basket'};
const previous = {format:'family-team-sheet',version:1,family:{kids:[{id:'p',name:'Mira'}]},
  records:{events:{cup:{...original,kid:'p'}},todos:{}}};
const state = {household,mode:'firebase',role:'owner',user:{uid:'editor'},people:[{id:'mira',name:'Mira',kind:'child'}],
  events:[{id:'cup',...original,personIds:['mira'],status:'confirmed',optional:false}],todos:[]};

test('a baseline with remapped profiles and a renamed independent ID still compares equally', () => {
  for (const id of ['cup','independent']) {
    const result = compareScheduleExport(previous,{...state,events:[{...state.events[0],id}]});
    assert.deepEqual([result.matched,result.changed.length,result.fileOnly.length,result.familyOnly.length],[1,0,0,0]);
  }
});

test('a subsequent export exposes field corrections, additions and absences without modifying the family', async () => {
  const updated = structuredClone(previous);
  Object.assign(updated.records.events.cup,{title:'County cup',meet:'08:45',club:'other'});
  updated.records.events.second = {title:'Lunch',start:'2026-12-13'};
  const s = {...state,todos:[{id:'reply',title:'Reply',done:true}]};
  const before = structuredClone(s);
  const file = new File([JSON.stringify(updated)], 'latest.json');
  let modal;
  await submitHouseholdImport({s,m:{},open:m => {modal=m;}},{dataset:{form:'compare-schedule'},elements:{file:{files:[file]}}});
  const [title,html] = householdImportView(s,modal);
  assert.equal(title,'Compare schedules');
  assert.match(html,/08:45/); assert.match(html,/09:00/);
  assert.match(html,/Only in export/); assert.match(html,/Only in KinDay/);
  assert.doesNotMatch(html,/apply-schedule-import/);
  assert.deepEqual(modal.report.changed[0].fields.sort(),['club','meet','title']);
  assert.deepEqual(s,before);
});

test('similar fixtures do not collapse into one match and absent file collections are outside the comparison', () => {
  const events = ['one','two'].map(id=>({...state.events[0],id}));
  const file = structuredClone(previous); delete file.records.todos;
  const r = compareScheduleExport(file,{...state,events,todos:[{id:'t',title:'Bring kit'}]});
  assert.deepEqual([r.matched,r.changed.length,r.fileOnly.length,r.familyOnly.length],[0,0,1,2]);
  assert.throws(()=>compareScheduleExport({v:2,l:[]},state),/schedule items/);
});

test('independent matching events keep their linked RSVP and human attendance comparable', () => {
  const file = structuredClone(previous);
  file.records.events.cup.attendBy = {p:{v:'going',at:'2026-12-01'}};
  file.records.todos.reply = {title:'Reply',due:'2026-12-10',eventId:'cup'};
  const other = {...state,events:[{...state.events[0],id:'match',attendBy:{mira:'going'}}],
    todos:[{id:'separate-reply',title:'Reply',due:'2026-12-10',eventId:'match'}]};
  assert.equal(compareScheduleExport(file,other).matched,2);
});

const independentFile = {family:{kids:[{id:'p',name:'Mira'}]},events:{
  board:{kid:'p',title:'River Hoops match vs Lions',start:'2026-12-12T10:00',meet:'09:00',club:'hoops'}
},todos:{request:{title:'Reply to club',eventId:'board',due:'2026-12-10'}}};
const independentFamily = {...state,events:[
  {id:'app',personIds:['mira'],title:'Match: River Hoops – Lions',start:'2026-12-12T10:00',meet:'09:15',club:'other'}
],todos:[{id:'task',title:'RSVP for Saturday',eventId:'app',due:'2026-12-10'}]};
const eventPair = {group:'events',fileId:'board',familyId:'app'};

test('independent titles produce an explained suggestion, then show the actual field differences and linked reply', () => {
  const before = structuredClone(independentFamily);
  const review = compareScheduleExport(independentFile,independentFamily);
  assert.equal(review.changed.length,0);
  assert.deepEqual(review.suggestions.map(p=>[p.group,p.fileId,p.familyId]),[['events','board','app']]);
  assert.match(review.suggestions[0].reason,/time/i);
  const paired = compareScheduleExport(independentFile,independentFamily,[eventPair]);
  assert.deepEqual(paired.changed[0].fields.sort(),['club','meet','title']);
  assert.deepEqual(paired.suggestions.map(p=>[p.group,p.fileId,p.familyId]),[['todos','request','task']]);
  const tasks = compareScheduleExport(independentFile,independentFamily,[eventPair,paired.suggestions[0]]);
  assert.deepEqual(tasks.changed[1].fields,['title']);
  assert.deepEqual(independentFamily,before);
});

test('same-day lookalikes, a moved date and unrelated children require a parent decision', () => {
  const other = independentFamily.events[0];
  for (const events of [[other,{...other,id:'doubleheader'}],[{...other,personIds:['someone']}],
    [{...other,start:'2026-12-13T10:00'}]]) {
    const report = compareScheduleExport(independentFile,{...independentFamily,events});
    assert.equal(report.suggestions.length,0);
  }
  const moved = {...independentFamily,events:[{...other,start:'2026-12-13T10:00'}]};
  assert.ok(compareScheduleExport(independentFile,moved,[eventPair]).changed[0].fields.includes('start'));
});

test('both known children and legacy attendance compare by person, retaining a different individual answer', () => {
  const people = [...state.people,{id:'max',name:'Max',kind:'child'},{id:'parent',name:'Parent',kind:'adult'}];
  const file = {family:{kids:[{id:'p',name:'Mira'},{id:'q',name:'Max'}]},events:{
    cup:{kid:'both',...original,attend:'going'}
  }};
  const cup = {...original,id:'cup',personIds:['mira','max'],attendBy:{mira:'going',max:'going'}};
  assert.equal(compareScheduleExport(file,{...state,people,events:[cup]}).matched,1);
  const different = {...cup,attendBy:{...cup.attendBy,max:'not'}};
  assert.deepEqual(compareScheduleExport(file,{...state,people,events:[different]}).changed[0].fields,['attendBy']);
  const wholeHousehold = {...cup,personIds:[]};
  assert.ok(compareScheduleExport(file,{...state,people,events:[wholeHousehold]}).changed[0].fields.includes('personIds'));
});

test('a summary contains only counts and field names, and a different household cannot pair entries', async () => {
  const file = new File([JSON.stringify(independentFile)],'private-family.json');
  let modal;
  await submitHouseholdImport({s:independentFamily,m:{},open:m=>{modal=m;}},
    {dataset:{form:'compare-schedule'},elements:{file:{files:[file]}}});
  await assert.rejects(reviewComparison({...independentFamily,household:{...household,id:'other'}},modal,'compare-pair','events/board','app'));
  await reviewComparison(independentFamily,modal,'compare-pair','events/board','app');
  await reviewComparison(independentFamily,modal,'compare-pair','todos/request','task');
  const summary = comparisonSummary(modal.report);
  assert.deepEqual(summary.differingFields,{title:2,meet:1,club:1});
  assert.equal(summary.pairedByParent,2);
  assert.doesNotMatch(JSON.stringify(summary),/River|hoops|Mira|09:|family.json|board|RSVP/i);
  await reviewComparison(independentFamily,modal,'compare-unpair','events/board','app');
  assert.equal(modal.report.pairs.length,0);
  assert.equal(modal.report.suggestions.length,0);
  assert.equal(modal.report.fileOnly.length,2);
});

test('a journal entry accepts only specified observations, includes actual instants and guards concurrent edits', () => {
  const form = new Map(Object.entries({source:'Family forward',eligibility:'Both systems',expected:'Update',
    artifact:'Updated',kinday:'Sent to review',reader:'Device rules',connection:'Open and connected',
    received:'2026-12-11T09:00',phone:'2026-12-11T09:15',minutes:'2',duplicates:'0',subject:'Private invitation'}));
  const fields = readTrialEntry(form,'Europe/Stockholm');
  assert.equal(new Date(fields.received).toISOString(),'2026-12-11T08:00:00.000Z');
  assert.equal(fields.phone-fields.received,15*60*1000);
  assert.equal(fields.duplicates,0);
  assert.equal(fields.subject,undefined);
  const added = changeTrialEntry({next:1,rows:[]},null,fields);
  const edited = changeTrialEntry(added,added.rows[0],{...fields,minutes:3});
  assert.equal(edited.rows[0].number,1);
  assert.throws(()=>changeTrialEntry(edited,added.rows[0],fields),/changed/);
  assert.deepEqual(changeTrialEntry(edited,edited.rows[0],null),{next:2,rows:[]});
  form.set('phone','2026-12-11T08:15');
  assert.throws(()=>readTrialEntry(form,'Europe/Stockholm'),/earlier/);
  form.set('received','2026-03-29T02:10');
  assert.throws(()=>readTrialEntry(form,'Europe/Stockholm'),/does not exist/);
});

test('a flat export preserves the original both selection without assigning unknown children to a renamed row', () => {
  const people = [...state.people,{id:'max',name:'Max',kind:'child'}];
  const file = {events:{cup:{kid:'both',...original}}};
  assert.equal(compareScheduleExport(file,{...state,people,events:[{id:'cup',kid:'both',...original}]}).matched,1);
  const family = {...state,people,events:[{id:'different',personIds:['mira','max'],...original}]};
  const r = compareScheduleExport(file,family);
  assert.deepEqual([r.matched,r.suggestions.length],[0,0]);
});
