import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../google-reader/runner.js';
import { scriptReader } from '../web/script-reader.js';

test('Spark editor can review a funded Claude import with only a Firebase login', async t => {
  const token = 'sample.' + Buffer.from('{"sub":"adult"}').toString('base64url') + '.fixture';
  const properties = new Map([['ANTHROPIC_API_KEY','operator-fixture'],['FUNDED_HOUSEHOLDS','home']]);
  let role = 'adult', closing = false, calls = 0, locked = false;
  function service(name, value) {
    globalThis[name] = value;
    t.after(() => { delete globalThis[name]; });
  }
  service('Utilities',{base64DecodeWebSafe:s => Buffer.from(s,'base64url'),newBlob:b => ({getDataAsString:() => b.toString()}),
    formatDate:() => '2026-12'});
  service('PropertiesService',{getScriptProperties:() => ({getProperty:key => properties.get(key),setProperty:(key,value) => {
    assert.ok(locked); properties.set(key,value);
  }})});
  service('LockService',{getScriptLock:() => ({waitLock:() => { assert.equal(locked,false); locked = true; },
    releaseLock:() => { locked = false; }})});
  const result = (code,body) => ({getResponseCode:() => code,getContentText:() => JSON.stringify(body)});
  service('UrlFetchApp',{fetch:(url,req) => {
    if (url.startsWith('https://firestore.googleapis.com/')) {
      assert.equal(req.headers.Authorization,'Bearer ' + token);
      if (url.endsWith('/members/adult')) return result(200,{fields:{role:{stringValue:role}}});
      if (url.endsWith('/accountClosures/adult')) return result(closing ? 200 : 404,{});
      assert.ok(url.endsWith('/households/home'));
      return result(200,{fields:{timezone:{stringValue:'Europe/Stockholm'}}});
    }
    assert.equal(url,'https://api.anthropic.com/v1/messages');
    assert.equal(req.headers['x-api-key'],'operator-fixture');
    assert.doesNotMatch(req.payload,/private-profile-id|operator-fixture|Bearer /);
    calls++;
    return result(200,{stop_reason:'tool_use',content:[{type:'tool_use',name:'suggest_schedule',input:{
      candidates:[{collection:'events',certain:true,intent:'add',fields:{title:'School concert',start:'2026-12-11T09:00',personIds:['p1']}}]}}]});
  }});
  const request = async (url,opt) => {
    assert.equal(url,'https://script.google.com/macros/s/test/exec'); assert.equal(opt.credentials,'omit');
    return Response.json({data:handle('demo-samdag',JSON.parse(opt.body))});
  };
  const send = body => scriptReader('test','home',token,body,request);
  assert.equal((await send({action:'settings'})).fundedImports,true);
  const input = {action:'read',input:{text:'School concert on December 11'},context:{today:'2026-12-10',timezone:'Europe/Stockholm',
    people:[{id:'private-profile-id',name:'Sam Example',kind:'child'}]}};
  assert.deepEqual((await send(input))[0].fields.personIds,['private-profile-id']);
  assert.equal((await send({action:'settings'})).usage.count,1);
  properties.set('usage.home',JSON.stringify({month:'2026-12',count:40}));
  await assert.rejects(send(input),/40 AI imports/);
  role = 'viewer';
  assert.equal((await send({action:'settings'})).fundedImports,false);
  await assert.rejects(send(input),/does not have funded AI access/);
  role = 'owner'; closing = true;
  await assert.rejects(send(input),/does not have funded AI access/);
  closing = false; properties.set('FUNDED_HOUSEHOLDS','another-household');
  await assert.rejects(send(input),/does not have funded AI access/);
  assert.equal(calls,1);
});
