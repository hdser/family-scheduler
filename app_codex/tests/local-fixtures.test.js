import test from 'node:test';
import assert from 'node:assert/strict';
import { localFixtureHandler } from '../tools/local-fixtures.mjs';

const path = '/local-fixtures/handbollplay/example/team';
const request = { method:'GET', socket:{remoteAddress:'127.0.0.1'},
  headers:{host:'127.0.0.1:4173','sec-fetch-site':'same-origin'} };
function response() {
  return { writeHead(code, headers) { this.code = code; this.headers = headers; }, end(text) { this.data = JSON.parse(text); } };
}
test('local preview reads a recognized Handboll Play competition for its own page', async () => {
  const run = localFixtureHandler({host:'127.0.0.1',port:4173,makePacket: async url => ({url})});
  const res = response();
  assert.equal(await run(request,res,path),true);
  assert.equal(res.code,200);
  assert.equal(res.data.url,'https://handbollplay.se/example/games/event/team');
  assert.equal(res.headers['Cache-Control'],'no-store');
});
test('the preview adapter ignores remote browsers, unrecognized providers and nonlocal listeners', async () => {
  const makePacket = () => { throw Error('Unexpected public read'); };
  for (const [req,host,url,expected] of [
    [{...request,headers:{...request.headers,'sec-fetch-site':'cross-site'}},'127.0.0.1',path,403],
    [{...request,socket:{remoteAddress:'192.0.2.1'}},'127.0.0.1',path,403],
    [request,'0.0.0.0',path,403],
    [request,'127.0.0.1','/local-fixtures/handbollplay/example/../../site',404],
  ]) {
    const res = response(); await localFixtureHandler({host,port:4173,makePacket})(req,res,url); assert.equal(res.code,expected);
  }
});
