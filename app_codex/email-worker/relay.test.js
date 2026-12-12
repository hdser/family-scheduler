import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker, { authenticatedFrom, sourceInstant } from './index.js';

const from = { key: 'from', value: 'Coach <coach@example.org>' };
const result = (value) => ({ key: 'authentication-results', value });
test('only the receiving MX’s first authentication result can qualify an automatic import', () => {
  assert(
    authenticatedFrom([
      from,
      result('mx.cloudflare.net; dkim=pass (2048-bit key); dmarc=pass header.from=example.org'),
    ]),
  );
  assert(
    !authenticatedFrom([from, result('other.invalid; dmarc=pass'), result('mx.cloudflare.net; dmarc=pass')]),
  );
  assert(
    !authenticatedFrom([from, result('mx.cloudflare.net; dkim=pass (comment; dmarc=pass); dmarc=fail')]),
  );
  assert(!authenticatedFrom([from, result('mx.cloudflare.net; reason="other; dmarc=pass"; spf=pass')]));
  assert(!authenticatedFrom([from, from, result('mx.cloudflare.net; dmarc=pass')]));
});
test('multipart email is MIME-decoded and signed over the exact payload', async (t) => {
  const key = 'fictional-local-key',
    to = 'family+example@example.net';
  let received;
  t.mock.method(globalThis, 'fetch', async (_url, opts) => {
    received = opts;
    return new Response('{}');
  });
  const raw =
    'Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=example.org\r\nDate: Tue, 20 Oct 2026 09:00:00 +0200\r\nFrom: Coach <coach@example.org>\r\nTo: ' +
    'parent@example.org' +
    '\r\nMessage-ID: <fixture@example.org>\r\nSubject: Practice notice\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\nUHJhY3RpY2UgYXQgMDg6MzA=\r\n';
  await worker.email(
    { rawSize: raw.length, raw: new Blob([raw]).stream(), to, setReject: assert.fail },
    { INBOUND_URL: 'https://example.net/api/inbound', INBOUND_HMAC_SECRET: key },
  );
  const body = JSON.parse(received.body);
  assert.equal(body.to, to);
  assert.equal(body.authenticated, true);
  assert.equal(body.sentAt, '2026-10-20T07:00:00.000Z');
  assert.equal(body.from, 'coach@example.org');
  assert.equal(body.fromName, 'Coach');
  assert.equal(body.text.trim(), 'Practice at 08:30');
  const expected = createHmac('sha256', key)
    .update(received.headers['X-Mail-Timestamp'] + '.' + received.body)
    .digest('hex');
  assert.equal(received.headers['X-Mail-Signature'], expected);
});

test('original date is unavailable for forwarded wrappers, missing zones, or repeated Date fields', () => {
  const header = { key: 'date', value: 'Tue, 20 Oct 2026 09:00:00 +0200' };
  const mail = {
    headers: [header],
    date: '2026-10-20T07:00:00.000Z',
    subject: 'Practice',
    text: 'When to meet',
  };
  assert.equal(sourceInstant(mail), mail.date);
  assert.equal(sourceInstant({ ...mail, subject: 'Fwd: Practice' }), null);
  assert.equal(sourceInstant({ ...mail, headers: [header, header] }), null);
  assert.equal(sourceInstant({ ...mail, headers: [] }), null);
});
