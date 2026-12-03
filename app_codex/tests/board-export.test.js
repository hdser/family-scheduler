import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { chromium, devices } from '@playwright/test';
import { previewHouseholdImport } from '../shared/household-import.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const source = await readFile(join(root, 'board/index.src.html'), 'utf8');
const snapshotScript = source.split('/* ---------- portable board snapshot ---------- */')[1].split('/* ---------- board export controls ---------- */')[0];
const { captureBoardRows, buildBoardExport } = vm.runInNewContext(snapshotScript + '\n;({ captureBoardRows, buildBoardExport })');
const sample = JSON.parse(await readFile(join(root, 'config/sample-db.json'), 'utf8'));
const snapshot = (docs) => ({ docs: Object.entries(docs).map(([id, value]) => ({ id, exists: true, data: () => value })) });
const rows = (source) => Object.fromEntries(Object.entries(source).map(([name, value]) => [name, captureBoardRows(name, snapshot(value))]));
const asJSON = (v) => JSON.parse(JSON.stringify(v));

test('board snapshot preserves original IDs, dated and weekly records and personal schedule choices', () => {
  const data = structuredClone(sample);
  data.events['hidden-party'] = { id: 'human-entered-label', hidden: true, attend: 'going', title: 'Party' };
  data.events['skipped-monday'] = { cancelsRoutine: 'weekly', start: '2027-01-04' };
  data.todos.invoice = { title: 'Fees', done: true };
  data.meta.gcal = { calendarId: 'private-test-calendar', map: { party: 'private-test-event' },
    dismissed: ['ev:hidden-party'], workDismissed: ['w:2026-10-19:0900'] };
  const logos = { v: 2, l: [['handball', ['Fixture HK', 'Fixture U12'], 'image/png', 'AAAA']] };
  const result = asJSON(buildBoardExport(rows(data), {}, logos));
  assert.equal(result.format, 'family-team-sheet');
  assert.equal(result.version, 1);
  for (const key of ['events', 'routine', 'todos', 'timetable', 'breaks', 'clubs'])
    assert.deepEqual(result.records[key], data[key]);
  assert.deepEqual(result.records.meta, { gcal: { dismissed: ['ev:hidden-party'], workDismissed: ['w:2026-10-19:0900'] } });
  assert.deepEqual(result.logos, logos);
});

test('board export distinguishes an empty collection from unavailable schedules and missing logos', () => {
  const empty = Object.fromEntries(Object.keys(sample).map(k => [k, {}]));
  assert.deepEqual(asJSON(buildBoardExport(rows(empty), {}, null).logos), { v: 2, l: [] });
  for (const name of Object.keys(empty)) {
    const partial = { ...empty };
    delete partial[name];
    assert.throws(() => buildBoardExport(rows(partial), {}, null), /Waiting for all schedules/);
  }
});

test('board profiles include only portable family and club fields', () => {
  const cfg = JSON.parse(execFileSync('python3', ['-c', [
    'import json, sys', 'sys.path.insert(0,"scripts")', 'from build_board import js_values',
    'print(js_values(json.load(open("private.example/family.json")))["export_family"])',
  ].join('\n')], { cwd: root, encoding: 'utf8' }));
  assert.deepEqual(Object.keys(cfg).sort(), ['adults', 'board', 'clubs', 'kids']);
  assert.deepEqual(Object.keys(cfg.board).sort(), ['timezone', 'title']);
  for (const p of [...cfg.adults, ...cfg.kids]) assert.deepEqual(Object.keys(p).sort(), ['id','name']);
  for (const c of cfg.clubs) assert.deepEqual(Object.keys(c).sort(), ['id','logo_name','sport']);
});

test('the board downloads a complete JSON file on a phone with and without the host download capability',
  { skip: process.env.TS_BOARD_BROWSER_TEST !== '1' }, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'family-board-test-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const browser = await chromium.launch({ channel: process.env.TS_CHROME_CHANNEL });
    t.after(() => browser.close());
    for (const builtInDownload of [true, false]) {
      execFileSync('python3', ['scripts/build_board.py', '--config', 'private.example/family.json', '--out', dir,
        ...(builtInDownload ? [] : ['--no-logos'])], { cwd: root });
      const preview = join(dir, 'preview.html');
      execFileSync('python3', ['scripts/preview.py', '--data', 'config/sample-db.json', '--page', join(dir, 'index.html'),
        '--out', preview], { cwd: root });
      const context = await browser.newContext(devices['Pixel 7']);
      try {
        const page = await context.newPage();
        if (!builtInDownload) await page.addInitScript(() => {
          let host;
          Object.defineProperty(window, 'claude', { get: () => host, set: (runtime) => {
            host = { use: (name) => name === 'downloads' ? Promise.resolve(null) : runtime.use(name) };
          } });
        });
        await page.goto(pathToFileURL(preview).href + '#overview');
        const file = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Export for Family Team Sheet' }).click();
        if (!builtInDownload) {
          assert.ok(await page.getByText('This board has no club logo images.', { exact: false }).isVisible());
          await page.getByRole('link', { name: 'Download JSON' }).click();
        }
        const download = await file;
        assert.match(download.suggestedFilename(), /^family-team-sheet-\d{4}-\d{2}-\d{2}\.json$/);
        const result = JSON.parse(await readFile(await download.path(), 'utf8'));
        assert.equal(result.family.kids[0].name, 'Alva');
        assert.deepEqual(result.records.timetable, sample.timetable);
        assert.deepEqual(result.records.events, sample.events);
        assert.deepEqual(result.records.clubs, sample.clubs);
        assert.equal(result.logos.l.length > 0, builtInDownload);
        const plan = previewHouseholdImport(result);
        assert.deepEqual(plan.counts, { people: 4, clubs: 4, routine: 5, events: 6, timetable: 14, breaks: 1, todos: 3, teamSymbols: 0 });
        assert.equal(plan.conflicts, 0);
      } finally { await context.close(); }
    }
  });
