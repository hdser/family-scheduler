import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { runPage, delivery } from '../google-sync/runner.js';
import { openVault, createVaultKey } from '../shared/private-vault.js';
import { automaticMailRows } from '../shared/mail-import.js';

// Apps Script byte arrays are signed. Exercise their conversion in both directions.
globalThis.Utilities = {
  newBlob: (s) => ({
    getBytes: () => Array.from(new Int8Array(Buffer.from(s))),
    getDataAsString: () => Buffer.from(s).toString(),
  }),
  computeHmacSha256Signature: (value, key) =>
    Array.from(new Int8Array(createHmac('sha256', Buffer.from(key)).update(Buffer.from(value)).digest())),
  base64EncodeWebSafe: (arr) => Buffer.from(arr).toString('base64url'),
  base64DecodeWebSafe: (str) => [...Buffer.from(str, 'base64url')],
  formatDate: (d) => d.toISOString().slice(0, 10),
};
const config = {
  deliveryKey: createVaultKey(),
  householdId: 'a'.repeat(32),
  address: 'parent+teamsheet-123@gmail.com',
  timezone: 'Europe/Stockholm',
  people: [{ name: 'Alva', id: 'alva' }],
};
const text = 'Basketball practice for Alva on 2031-02-04 from 16:00 to 18:00 at Maple Hall.';
const when = Date.UTC(2031, 0, 1);
function mockMail(id, to, labels, contents = text) {
  return {
    id,
    labelIds: labels,
    internalDate: String(when),
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'To', value: to },
        { name: 'From', value: 'Parent <parent@gmail.com>' },
      ],
      body: { data: Buffer.from(contents).toString('base64url') },
    },
  };
}

test('timer checks exact recipients and approval before opening a message, replays identical encrypted changes and preserves its search window', async () => {
  const messages = [
    mockMail('self', config.address, ['SENT']),
    mockMail('house', config.address, ['approved']),
    mockMail('ordinary', 'parent@gmail.com', ['SENT']),
    mockMail('spoof', '"' + config.address + '" <other@gmail.com>', ['approved']),
    mockMail('unapproved', config.address, ['INBOX']),
    mockMail('spam', config.address, ['SPAM', 'approved']),
    mockMail('correction', config.address, ['SENT'], 'The basketball practice moved to 18:00 on 2031-02-04.'),
  ];
  const opened = [],
    posts = [],
    queries = [];
  const gmail = {
    list(q, token) {
      queries.push(q);
      return token ? {} : { messages, nextPageToken: 'two' };
    },
    label: () => 'approved',
    get(id, format) {
      if (format === 'full') opened.push(id);
      return messages.find((m) => m.id === id);
    },
  };
  const first = { from: when / 1000 - 1 };
  const cursor = runPage(config, first, when + 1000, gmail, (item) => posts.push(item));
  assert.deepEqual(opened, ['self', 'house', 'correction']);
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[0], posts[1]);
  const row = await openVault({
    key: config.deliveryKey,
    householdId: config.householdId + '_' + posts[0].id,
    revision: 1,
    envelope: posts[0].envelope,
  });
  assert.equal(row.fields.place, 'Maple Hall');
  assert.deepEqual(row.fields.personIds, ['alva']);
  assert.deepEqual(Object.keys(row).sort(), ['collection', 'fields']);
  assert.deepEqual(
    runPage(config, cursor, when + 900000, gmail, () => assert.fail()),
    { from: (when + 1000) / 1000 },
  );
  assert.equal(queries[0], queries[1]);
  assert.throws(
    () =>
      runPage(config, first, when + 1000, gmail, () => {
        throw Error('offline');
      }),
    /offline/,
  );
});
test('undated, recurring, tentative and cancelled notices stay in Gmail for review', () => {
  for (const sample of [
    'Basketball practice at Maple Hall, date to follow.',
    'Possible basketball practice on 2031-02-04 at 16:00.',
    'Practice every Tuesday at 16:00.',
    'Practice cancelled on 2031-02-04.',
  ])
    assert.deepEqual(
      automaticMailRows(sample, { today: '2031-01-01', timezone: config.timezone, people: [] }),
      [],
      sample,
    );
  const input = { collection: 'events', fields: { title: 'Lunch', start: '2031-03-01', personIds: [] } };
  assert.notDeepEqual(delivery(config, input), delivery({ ...config, deliveryKey: createVaultKey() }, input));
});
