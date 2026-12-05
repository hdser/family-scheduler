import assert from 'node:assert/strict';
import test from 'node:test';
import { privateData, privateRecord, importPrivateSchedule, migrationMatches, scheduleForMigration } from '../web/private-agenda.js';

test('a forwarding email follows its private profile, is excluded from schedule imports and exports, and can be removed', async () => {
  const header = {collection:'household',id:'settings',data:{name:'Practice family',timezone:'UTC'}};
  let saved;
  const session = {role:'owner', write:async (collection,id,edit) => { saved = edit(saved); }};
  const person = () => ({collection:'people',id:'robin',data:saved});
  await privateRecord(session,'people','robin',{create:true,fields:{name:'Robin',kind:'adult',forwardingEmail:'  Robin@Example.org '}},'POST');
  const rows = [header,person()];
  assert.equal(saved.forwardingEmail,'robin@example.org');
  const owner = privateData(rows,'family',true);
  assert.equal(owner.people[0].forwardingEmail,saved.forwardingEmail);
  const schedule = scheduleForMigration(owner);
  assert.ok(!JSON.stringify([privateData(rows,'family'),schedule]).includes('@example.org'));
  let copy;
  const target = {writeBatch:async changes => { copy = changes[0].edit(null); }};
  await importPrivateSchedule(target,schedule);
  assert.equal(copy.forwardingEmail,undefined);
  await importPrivateSchedule(target,schedule,owner.people);
  assert.ok(migrationMatches(owner,privateData([header,{...person(),data:copy}],'other',true)));
  await assert.rejects(importPrivateSchedule(target,[{...schedule[0],fields:{...schedule[0].fields,forwardingEmail:'unapproved@example.org'}}]));
  await assert.rejects(privateRecord(session,'people','robin',{create:false,fields:{forwardingEmail:null},base:{forwardingEmail:'other@example.org'}},'POST'));
  await privateRecord(session,'people','robin',{create:false,fields:{forwardingEmail:null},base:{forwardingEmail:'robin@example.org'}},'POST');
  assert.equal(saved.forwardingEmail,undefined);
});
