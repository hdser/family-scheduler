import test from 'node:test';
import assert from 'node:assert/strict';
import {taskHistoryFor} from '../shared/task-status.js';

const history = (events, local, person) => taskHistoryFor({events}, local, person);
const now = '2026-12-10T18:00';
const game = {id:'game',start:'2026-12-12T10:00',end:'2026-12-12T11:00',personIds:['a','b'],
  attendBy:{a:{v:'going'},b:'maybe'},rsvpUrl:'https://example.org/reply/12'};
const task = {eventId:'game',title:'RSVP · December game'};
test('skipping one weekly practice retires only that occurrence’s to-do', () => {
  const reason = taskHistoryFor({
    routine:[{id:'practice',kid:'a',label:'Basketball',day:6,start:'10:00',end:'11:00'}],
    events:[{id:'skip',start:'2026-12-12T10:00',cancelsRoutine:'practice'}],
  }, now);
  assert.equal(reason({title:'Pack shoes',eventId:'r:practice:2026-12-12'}),'Event skipped');
  assert.equal(reason({title:'Pack shoes',eventId:'r:practice:2026-12-19'}),'');
});
test('task history respects the household day and distinguishes a passed deadline from completion', () => {
  const reason = history([],now);
  assert.equal(reason({due:'2026-12-10'}),'');
  assert.equal(reason({due:'2026-12-10T17:59'}),'Deadline passed');
  assert.equal(reason({due:'2026-12-09'}),'Deadline passed');
  assert.equal(reason({due:'2026-12-09',done:true}),'Completed');
  assert.equal(reason({}),'');
});
test('attendance resolves the relevant reply while packing and undecided siblings stay actionable', () => {
  assert.equal(history([game],now)(task),'');
  assert.equal(history([game],now,'a')(task),'Attendance decided');
  assert.equal(history([game],now)({...task,personIds:['a']}),'Attendance decided');
  const reason = history([{...game,attend:'going',attendBy:{}}],now);
  assert.equal(reason({...task,eventId:undefined,url:game.rsvpUrl}),'Attendance decided');
  assert.equal(reason({...task,title:'Pack a kit'}),'');
  assert.equal(history([game,{...game,id:'other'}],now)({...task,eventId:undefined,url:game.rsvpUrl}),'');
  assert.equal(history([{...game,attendBy:{}}],now)(task),'');
});
test('cancelled and finished event tasks move out of Open and reflect later schedule changes', () => {
  assert.equal(history([{...game,status:'cancelled'}],now)({...task,title:'Pack a kit'}),'Event cancelled');
  assert.equal(history([{...game,attendBy:{a:'not',b:'not'}}],now)(task),'Not going');
  assert.equal(history([game],'2026-12-12T11:00')(task),'Event ended');
  assert.equal(history([game],'2026-12-12T11:00')({...task,title:'Pay entry fee',due:'2026-12-15'}),'');
  assert.equal(history([{...game,start:'2026-12-10',end:'2026-12-10'}],now)(task),'');
  assert.equal(history([game],now)(task),'');
});

test('correcting a registration opening retires its generated reply task and keeps personal tasks', () => {
  const camp = {...game,title:'Birch camp',registrationOpens:'2026-12-11T12:00'};
  const reason = history([camp],now);
  const reply = {eventId:camp.id,due:camp.registrationOpens,title:'Reply · Birch camp'};
  assert.equal(reason(reply),'Registration opening');
  assert.equal(reason({...reply,title:'Register when booking opens'}),'');
});
