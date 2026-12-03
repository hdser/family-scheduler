import test from 'node:test';
import assert from 'node:assert/strict';
import icons from '../web/icons/fictional-clubs.json' with { type: 'json' };
import { parseLogoPack } from '../shared/club-symbols.js';
import { missingTeamSymbols } from '../shared/schedule-symbols.js';
import { validateScheduleRecords } from '../shared/schedule-persistence.js';

test('only matching scheduled teams need shared artwork, including title-only opponents on older imports', async () => {
  const [home, guest, unused] = parseLogoPack(icons);
  const catalog = [home, guest, unused].map((row, i) => ({ ...row, sport: 'handball', names: [['Lake HK'], ['Elm HK'], ['Pine HK']][i] }));
  const clubs = [{ id: 'lake', name: 'Lake HK', sport: 'handball', symbol: home.image }];
  const events = [
    { title: 'League cup', club: 'lake', games: [{ home: 'Lake HK', away: 'Elm HK P12' }] },
    { title: 'Lake HK – Elm HK P12', club: 'lake' },
    { title: 'League cup', club: 'lake', games: [{ away: 'Unknown HK' }] },
    { title: 'School – Pine HK', kind: 'school' },
  ];
  const rows = await missingTeamSymbols(events, clubs, catalog);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].fields, { name: 'Elm HK P12', sport: 'handball', symbol: guest.image });
  assert.equal(validateScheduleRecords(rows)[0].id, rows[0].id);
  assert.equal((await missingTeamSymbols(events.slice().reverse(), clubs, catalog))[0].id, rows[0].id);
  assert.deepEqual(await missingTeamSymbols(events, clubs, catalog, [rows[0].fields]), []);
});
