import test from 'node:test';
import assert from 'node:assert/strict';
import { readEmailFile } from '../web/email-file.js';
import { sharedInput } from '../web/email-share.js';

const mailFile = raw => new File([raw.join('\r\n')], 'original.eml', { type: 'message/rfc822' });
test('an original email preserves the sender’s calendar date, decoded subject and quoted-printable body', async () => {
  const sent = 'Thu, 3 Dec 2026 00:20:00 +0200';
  const file = mailFile(['From: Sender <sender@example.org>', 'Subject: =?UTF-8?Q?H=C3=B6stcupen?=',
    'Date: ' + sent, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable',
    '', 'Hej f=C3=B6r=C3=A4ldrar!', 'Samling i morgon kl. 12:=', '30.']);
  assert.equal(await readEmailFile(file), 'From: Sender <sender@example.org>\nSubject: Höstcupen\nDate: ' + sent + '\n\nHej föräldrar!\nSamling i morgon kl. 12:30.');
});

test('multipart mail uses the original plain message, excluding alternative HTML and attachments', async () => {
  const file = mailFile(['Subject: Team lunch', 'Content-Type: multipart/mixed; boundary=outer', '',
    '--outer', 'Content-Type: multipart/alternative; boundary=inner', '',
    '--inner', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    Buffer.from('Team lunch on 22 December at 12:00.').toString('base64'),
    '--inner', 'Content-Type: text/html', '', '<p>Repeated calendar notice</p>', '--inner--',
    '--outer', 'Content-Type: text/plain', 'Content-Disposition: attachment; filename=minutes.txt', '',
    'Unrelated information', '--outer--']);
  assert.equal(await readEmailFile(file), 'Subject: Team lunch\n\nTeam lunch on 22 December at 12:00.');
  await assert.rejects(readEmailFile(new File(['calendar'], 'calendar.ics')), /\.eml/);
  await assert.rejects(readEmailFile({name:'too-big.eml', size:6*1024*1024+1}), /6 MB/);
});

test('share routing accepts original email files and recognisable letters while preserving generic messages, links and photos', () => {
  const form = entries => {
    const data = new FormData();
    for (const [k,v] of entries) data.append(k, v);
    return data;
  };
  const original = mailFile(['Subject: Schedule', '', 'A game']);
  assert.equal(sharedInput(form([['files',original]])).kind, 'email');
  const image = new File(['image'], 'game.png', {type:'image/png'});
  assert.equal(sharedInput(form([['files',image],['text','Hej team!']])).kind, null);
  assert.throws(() => sharedInput(form([['files',original],['files',image]])), /one email/);
  assert.equal(sharedInput(form([['text','Hej alla föräldrar! Cupen närmar sig.']])).kind, 'email');
  assert.equal(sharedInput(form([['title','Club Cup'],['text','Dear parents,\nFirst match on Friday.']])).text,
    'Subject: Club Cup\nDear parents,\nFirst match on Friday.');
  assert.equal(sharedInput(form([['title','Club Cup'],['text','Subject: Cup\nDoors open at 7.']])).text,
    'Subject: Cup\nDoors open at 7.');
  assert.deepEqual(sharedInput(form([['text','Autumn Cup meet 08:15']])), {kind:null,text:'Autumn Cup meet 08:15',files:[]});
  assert.equal(sharedInput(form([['title','Calendar'],['url','https://example.org/']])).kind, null);
});
