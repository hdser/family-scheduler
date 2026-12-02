import { clubBadge, opponents, teamBadge } from '../web/club-symbols.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sample from '../web/icons/fictional-clubs.json' with { type: 'json' };
import {
  parseLogoPack,
  logoPack,
  symbolIndex,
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
