import { clubBadge, gridBadges, opponents, teamBadge } from '../web/club-symbols.js';
import { timePlanner } from '../web/calendar.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sample from '../web/icons/fictional-clubs.json' with { type: 'json' };
import {
  parseLogoPack,
  logoPack,
  symbolIndex,
  fixtureTeamNames,
  withAssignedSymbols,
  isClubImage,
} from '../shared/club-symbols.js';
import { symbolArchive, rasterFile } from '../web/symbol-archive.js';
import { cleanFields } from '../functions/domain.js';

const rows = parseLogoPack(sample),
  image = rows[0].image;
test('original three-field and inlined four-field logo packs preserve aliases, sport and image bytes', () => {
  const [, type, base64] = /^data:(.*);base64,(.*)$/.exec(image);
  assert.deepEqual(logoPack(rows), sample);
  assert.deepEqual(parseLogoPack({ v: 2, l: [[rows[0].sport, rows[0].names, type, base64]] }), [rows[0]]);
  const match = symbolIndex([
    { sport: 'basketball', names: ['Fjäll Basketklubb'], image },
    { sport: 'handball', names: ['Fjäll HK'], image },
  ]);
  assert.equal(match('Fjall HK Röd 2', 'handball').sport, 'handball');
  assert.equal(match('Fjäll IF', 'basketball').sport, 'basketball');
  assert.equal(match('Missing name', 'basketball'), undefined);
});
test('the calendar uses the requested sport for a shared name and leaves unmatched badges empty', () => {
  const hand = {sport:'Handball', names:['Birch HK'],image};
  const hoops = {sport:'Basketball', names:['Birch Basket'],image:rows[1].image};
  const match = symbolIndex([hand,hoops],{strict:true});
  assert.equal(match('Birch', 'basketboll'),hoops);
  assert.equal(match('Birch', 'handboll'),hand);
  assert.equal(match('Birch', 'volleyboll'),undefined);
  assert.equal(match('Birch'),undefined);
});
test('age groups can precede a squad nickname, with exact and unambiguous club names taking priority', () => {
  const cove = { sport: 'basketball', names: ['Cove Basket'], image };
  const coveHandball = { sport: 'handball', names: ['Cove HK'], image };
  const ownSquad = { sport: 'basketball', names: ['Cove P12 Eagles'], image };
  const matched = symbolIndex([cove, coveHandball, ownSquad]);
  assert.equal(matched('Cove P12 Eagles', 'Basketball'), ownSquad);
  assert.equal(matched('Cove 2 P12 Falcons Vit', 'basketball'), cove);
  assert.equal(matched('Cove Basket (DK)', 'basketball'), cove);
  assert.equal(matched('Cove P15 Falcons'), undefined);
  assert.equal(matched('Unknown P14 City Vit', 'basketball'), undefined);
});
test('fixture titles, programmes and clubless calendar imports retain team names without parsing ordinary agenda titles', () => {
  const known = name => ['Birch HK', 'Bay IF'].includes(name);
  assert.deepEqual(fixtureTeamNames({games:[{home:'Birch HK', away:'Bay IF'}, {home:'Bay IF', away:'Birch HK'}]}), ['Birch HK', 'Bay IF']);
  assert.deepEqual(fixtureTeamNames({kind:'match', title:'Birch HK – Harbour, junior cup · Court 2'}), ['Birch HK', 'Harbour']);
  assert.deepEqual(fixtureTeamNames({kind:'match', title:'Match vs. Bay IF'}), ['Bay IF']);
  assert.deepEqual(fixtureTeamNames({title:'Alva: Birch HK – Bay IF'}, known), ['Birch HK', 'Bay IF']);
  assert.deepEqual(fixtureTeamNames({title:'Open cup', notes:'Lunch\n10:00 · Birch HK – Bay IF · Court 2'}, known), ['Birch HK', 'Bay IF']);
  assert.deepEqual(fixtureTeamNames({title:'Pick up – Bay IF'}, known), []);
  assert.deepEqual(fixtureTeamNames({kind:'work', title:'Birch HK – Bay IF'}, known), []);
});
test('club uploads validate raster bytes and retain unassigned library entries on export', () => {
  assert.equal(cleanFields('clubs', { symbol: image }).symbol, image);
  for (const bad of [
    'https://example.test/a',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:image/png;base64,SGVsbG8=',
  ]) {
    assert.equal(isClubImage(bad), false);
    assert.throws(() => cleanFields('clubs', { symbol: bad }));
  }
  const all = withAssignedSymbols(rows, [{ name: 'Tigers', short: 'Tig', symbol: image }]);
  assert.equal(all.length, 7);
  assert.ok(all[6].names.includes('Tigers'));
  assert.deepEqual(all[0], rows[0]);
  assert.ok(!rows[0].names.includes('Tigers'));
  assert.deepEqual(all[5], rows[5]);
});
test('home and opposing clubs keep distinct identities when assigned the same crest', () => {
  const shared = rows[3].image;
  const schedule = {
    mode: 'demo',
    household: { id: 'example' },
    clubs: [
      { id: 'north', name: 'Northside HK', sport: 'handball', symbol: shared },
      { id: 'other', name: 'Another Club', sport: 'handball', symbol: shared },
    ],
  };
  // The program uses a team-suffixed alias and lists the home club as the away team in the second game.
  const fixture = {
    club: 'north',
    kind: 'match',
    games: [
      { home: 'Northside HF 1', away: 'Westbay HK' },
      { home: 'Another Club', away: 'Northside HF 1' },
    ],
  };
  assert.ok(clubBadge(schedule, 'north').includes(shared));
  assert.ok(teamBadge(schedule, 'Northside HF 1', fixture).includes(shared));
  assert.ok(teamBadge(schedule, 'Another Club', fixture).includes(shared));
  const rivalList = opponents(schedule, fixture);
  assert.ok(rivalList.includes('Westbay HK') && rivalList.includes('Another Club'));
  assert.ok(!rivalList.includes('Northside HF 1'));
  const names = withAssignedSymbols(rows, schedule.clubs)
    .filter((r) => r.image === shared)
    .map((r) => r.names);
  assert.deepEqual(names, [['Westbay HK'], ['Northside HK'], ['Another Club']]);
});
test('ZIP includes all original image payloads and an importable v2 manifest', async () => {
  const bytes = Buffer.from(await symbolArchive(rows).arrayBuffer()),
    files = new Map();
  let n = 0;
  while (bytes.readUInt32LE(n) === 0x04034b50) {
    const size = bytes.readUInt32LE(n + 18),
      end = n + 30 + bytes.readUInt16LE(n + 26);
    files.set(bytes.toString('utf8', n + 30, end), bytes.subarray(end, end + size));
    n = end + size;
  }
  assert.equal(bytes.readUInt32LE(n), 0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), 7);
  assert.deepEqual(JSON.parse(files.get('logos.json').toString('utf8')), sample);
  for (const [i, row] of rows.entries()) {
    const f = rasterFile(row);
    assert.deepEqual(
      files.get('icons/' + String(i + 1).padStart(3, '0') + '-' + f.name),
      Buffer.from(f.bytes),
    );
  }
});

test('calendar titles resolve both clubs without a club ID and preserve ordinary appointments', () => {
  const state = { mode: 'demo', clubs: [{ id: 'hoops', name: 'River Hoops', sport: 'basketball' }] };
  const neutral = { title: 'Westbay HK – Lakeside IF' };
  const grid = gridBadges(state, neutral);
  for (const team of [rows[3], rows[4]]) {
    assert.ok(grid.includes(team.image));
    assert.ok(opponents(state, neutral).includes(team.image));
  }
  const single = { club: 'hoops', kind: 'match', title: 'vs Eastside BK' };
  const singleGrid = gridBadges(state, single);
  assert.ok(singleGrid.includes(rows[1].image));
  assert.ok(singleGrid.includes(rows[5].image));
  assert.ok(opponents(state, single).includes('Eastside BK'));
  assert.equal(gridBadges(state, { title: 'Work – Home' }), '');
  assert.equal(opponents(state, { title: 'Work – Home' }), '');
});

test('all-day fixtures keep both squads visible when they use the same club artwork', () => {
  const date = '2026-10-24';
  const fixture = { id: 'derby', title: 'Northside HF 1 vs Northside HF 2', club: 'north',
    kind: 'match', team: 'Northside HF 1', date, start: date, end: '2026-10-25', allDay: true,
    collection: 'events', personIds: [] };
  const state = { mode: 'demo', people: [], household: { timezone: 'Europe/Stockholm' },
    clubs: [{ id: 'north', name: 'Northside HK', sport: 'handball' }] };
  const html = timePlanner({ s: state, u: { period: 'day', person: 'all' }, dates: [date],
    rows: [fixture], status: () => [] });
  assert.ok(html.includes('class="all-day-block'));
  assert.equal(html.split(rows[0].image).length - 1, 2);
  const opponentsLine = opponents(state, fixture);
  assert.ok(opponentsLine.includes('Northside HF 2'));
  assert.ok(!opponentsLine.includes('Northside HF 1'));
});

test('club picker searches offline PNG/WebP aliases, accents, partial words and youth team names', async () => {
  const { crestMatches } = await import('../web/crest-picker.js');
  const { default: publicRows } = await import('../web/club-crests.json', { with: { type:'json' } });
  for (const row of publicRows) {
    assert.ok(isClubImage(row.image), row.names[0]);
    assert.match(row.source, /^https:\/\//);
  }
  for (const [typed, expected] of [['THW Kiel F11','THW Kiel'], ['flob vk','Floby VK'], ['EOS Lund','IK Eos Lund'],
    ['malmo ff','Malmö FF'], ['Thw Kie','THW Kiel']])
    assert.equal(crestMatches(publicRows,typed)[0]?.names[0],expected);
  assert.deepEqual(crestMatches(publicRows,'Xylophone Valley'),[]);
  assert.deepEqual(crestMatches(publicRows,''),[]);
  const twoClubs = [
    {names:['Maple'],sport:'Volleyball',image},
    {names:['Maple'],sport:'Handball',image},
  ];
  assert.equal(crestMatches([...twoClubs,twoClubs[0]],'maple','handball')[0],twoClubs[1]);
  assert.equal(crestMatches(twoClubs,'maple').length,2);
});
