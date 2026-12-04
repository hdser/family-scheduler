import assert from 'node:assert/strict';
import test from 'node:test';
import { readVolleyballSource } from '../web/volleyball-source.js';

const root = 'https://www.lundsvk.se';
const context = { timezone:'Europe/Stockholm', now:Date.UTC(2026,11,4) };
const sample = { id:42, date_gmt:'2026-12-05T16:30:00', teams:[8,9], venues:[3] };
function source(rows = [sample], missingCrests = false) {
  return async value => {
    const url = new URL(value), query = url.searchParams;
    assert.equal(url.origin, root);
    if (url.pathname.endsWith('/teams') && query.has('slug')) return '[{"id":8}]';
    if (url.pathname.endsWith('/events')) return JSON.stringify({ status:200, headers:{'X-WP-TotalPages':'1'}, body:rows });
    if (url.pathname.endsWith('/venues')) return '[{"id":3,"name":"East Hall"}]';
    if (url.pathname.endsWith('/teams')) return '[{"id":8,"title":{"rendered":"Blue &amp; Gold"},"featured_media":12},{"id":9,"title":{"rendered":"Westside"},"featured_media":13}]';
    if (missingCrests) throw Error('Image source offline');
    return JSON.stringify([{id:12, source_url:root + '/wp-content/uploads/crest.png'}, {id:13,source_url:'https://elsewhere.invalid/unrelated.png'}]);
  };
}
test('volleyball team pages keep the selected team, household time and published crest', async () => {
  const result = await readVolleyballSource(new URL(root + '/team/blue/'), {
    ...context, readText:source([sample,{...sample,id:43,teams:[12,13]}]) });
  assert.equal(result.fixtures.length,1);
  assert.deepEqual(result.fixtures[0],{key:'lundsvk:match:42',home:'Blue & Gold',away:'Westside',title:'Blue & Gold – Westside',
    start:'2026-12-05T17:30',place:'East Hall',homeLogo:root+'/wp-content/uploads/crest.png',awayLogo:''});
});
test('single volleyball match links use the same event ID and survive missing images', async () => {
  for (const path of ['/sport-event/42/','/?post_type=sp_event&p=42']) {
    const result = await readVolleyballSource(new URL(root+path),{...context,readText:source([sample],true)});
    assert.equal(result.fixtures[0].key,'lundsvk:match:42');
    assert.equal(result.fixtures[0].homeLogo,'');
  }
});
test('a team with no posted fixtures stays empty and an unrelated club page falls through', async () => {
  await assert.rejects(readVolleyballSource(new URL(root+'/team/empty/'),{...context,readText:source([])}),/no published fixtures/);
  assert.equal(await readVolleyballSource(new URL(root+'/news/'),context),null);
  assert.equal(await readVolleyballSource(new URL('https://example.com/'),context),null);
});
