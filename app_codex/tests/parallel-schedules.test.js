import test from 'node:test';
import assert from 'node:assert/strict';
import { compareScheduleExport } from '../shared/household-import.js';
import { householdImportView, submitHouseholdImport } from '../web/household-import.js';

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
  assert.match(html,/Only in export/); assert.match(html,/Only in Samdag/);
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
