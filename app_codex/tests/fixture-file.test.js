import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixturePacket, createVolleyballLogoPack } from '../tools/fixture-file.mjs';
import { readFixtureFile } from '../shared/fixture-source.js';
import { parseLogoPack } from '../shared/club-symbols.js';

const link = 'https://handbollplay.se/example-junior-league/games/event/example-junior-league';
const crest = 'https://edg01.solidtango.com/cache/media_file/resize64x64/ab12-f3.png?cb=789a';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9muBEAAAAASUVORK5CYII=', 'base64');
const now = Date.UTC(2026, 11, 4);
const json = data => new Blob([JSON.stringify(data)], { type: 'application/json' });
function game(id, name, url = crest) {
  return { type: 'game', ident: String(id), title: name + ' – South', start_at: now / 1000, end_at: now / 1000 + 3600,
    home_team: { name, club_name: name + ' HC', badge_image: { md: url, private: 'unused' }, contact: 'unused' },
    away_team: { name: 'South' }, location: { name: 'Town Hall', phone: 'unused' }, stream: 'unused' };
}

test('fixture files filter and deduplicate league pages before fetching embedded crests', async () => {
  const reads = [];
  const packet = await createFixturePacket(link, { team:'north', now, readFile: async (raw, limit) => {
    reads.push(raw);
    if (raw === crest) {
      assert.equal(limit, 130000);
      return new Blob([png], { type:'image/png' });
    }
    const url = new URL(raw);
    assert.equal(url.origin,'https://solidsport.com');
    assert.equal(url.searchParams.get('company'),'example-junior-league');
    return json(url.searchParams.get('page') === '1' ? Array.from({length:100}, (_,i) => game(i, i ? 'Other' : 'North')) :
      [game(0,'North'),game(101,'North',crest.replace('edg01','edg02')),game(102,'North',crest.replace('://','://user@')),game(103,'North','https://foreign.example/logo.png')]);
  } });
  assert.equal(packet.fixtures.length,4);
  assert.equal(reads.length,3);
  assert.equal(packet.sport,'Handball');
  assert.equal(packet.timezone,'Europe/Stockholm');
  assert.equal(packet.fixtures[0].start,'2026-12-04T01:00');
  assert.match(packet.fixtures[0].homeImage,/^data:image\/png;base64,/);
  assert.equal(packet.fixtures[1].homeImage,packet.fixtures[0].homeImage);
  assert.equal(packet.fixtures.at(-1).homeImage,'');
  assert.doesNotMatch(JSON.stringify(packet), /unused|https:/);
  const converted = await readFixtureFile(JSON.stringify(packet),'America/New_York');
  assert.equal(converted.fixtures[0].start,'2026-12-03T19:00');
  assert.equal(converted.fixtures[0].homeImage,packet.fixtures[0].homeImage);
});

test('unknown links and empty matches produce no packet, and invalid image bytes do not block dates', async () => {
  const forbidden = async () => { throw Error('A network request was made'); };
  await assert.rejects(createFixturePacket('https://elsewhere.example/games',{readFile:forbidden}),/Choose a Handboll/);
  await assert.rejects(createFixturePacket(link,{team:'Missing',readFile:async()=>json([game(1,'Team')])}),/No fixtures match/);
  await assert.rejects(createFixturePacket(link,{readFile:async()=>json([])}),/no dated fixtures/i);
  const pack = await createFixturePacket(link,{readFile:async raw=>raw===crest ? new Blob(['not a PNG'],{type:'image/png'}) : json([game(1,'Team')])});
  assert.equal(pack.fixtures[0].homeImage,'');
  assert.match(pack.note,/crest/);
});

test('a very large league and crest catalogue are bounded before preparing a local file', async () => {
  let pages = 0;
  const packet = await createFixturePacket(link, {readFile:async () => {
    pages++;
    return json(Array.from({length:100}, (_,i) => game(pages * 100 + i,'North','')));
  }});
  assert.equal(pages,12);
  assert.equal(packet.fixtures.length,1200);
  let requests = 0;
  const large = await createFixturePacket(link, {readFile:async raw => {
    requests++;
    if (new URL(raw).hostname !== 'solidsport.com') return new Blob([png],{type:'image/png'});
    return json(Array.from({length:65}, (_,i) => game(i,'North',crest.replace('ab12-f3',String(i)))));
  }});
  assert.equal(requests,65);
  assert.equal(large.fixtures.length,65);
  assert.equal(large.fixtures.filter(row=>row.homeImage).length,64);
  assert.match(large.note,/team filter/);
});

test('a volleyball club file supplies only published team names and valid crests in the existing logo-library format', async () => {
  const host = 'https://www.lundsvk.se', image = host+'/wp-content/uploads/2026/01/north.png';
  const readFile = async raw => {
    if (raw === image) return new Blob([png],{type:'image/png'});
    const url = new URL(raw);
    if (url.pathname.endsWith('/events')) return json({ status:200,body:[{ id:1,date_gmt:'2026-12-10T09:00:00',teams:[1,2],venues:[] }] });
    if (url.pathname.endsWith('/teams')) return json([1,2].map(id=>({id,title:{rendered:'Team ' + id},featured_media:id})));
    if (url.pathname.endsWith('/media')) return json([{id:1,source_url:image},{id:2,source_url:host+'/private/other.png'}]);
    throw Error('Unexpected public URL');
  };
  const pack = await createVolleyballLogoPack({now,readFile});
  assert.deepEqual(parseLogoPack(pack),[{sport:'Volleyball',names:['Team 1'],image:'data:image/png;base64,'+png.toString('base64')}]);
});
