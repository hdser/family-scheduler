import test from 'node:test';
import assert from 'node:assert/strict';
import { parseImageNotice } from '../shared/image-notice.js';

const context = { today:'2026-12-08', timezone:'Europe/Stockholm',
  people:[{ id:'kid', name:'Alva' }, { id:'other', name:'Alvar' }] };
const invite = 'Team chat · 5:08 PM\nto me\nAlva Lind är kallad till:\nTräning, tis 15 dec kl. 17:00 (Samling: 16:45)\nPlats: Ängshallen C\nKan du närvara? Svara på:\nwww.example.org/reply/ABC12';
test('Swedish club notice separates event time, meeting, recipient, place and reply action', () => {
  const [row] = parseImageNotice(invite, context);
  assert.deepEqual(row.fields, {title:'Träning',personIds:['kid'],place:'Ängshallen C', start:'2026-12-15T17:00',
    meet:'16:45', kind:'training', rsvpUrl:'https://www.example.org/reply/ABC12'});
  assert.deepEqual(row.needsReview, []);
});
test('incomplete or conflicting notice leaves missing fields for review', () => {
  for (const original of [invite.replace('tis 15 dec', 'mån 15 dec'), invite.replace('tis 15 dec','')]) {
    const [row] = parseImageNotice(original.replace('Alva Lind','Robin Lind'), context);
    assert.equal(row.fields.start, '');
    assert.equal(row.startTime, '17:00');
    assert.deepEqual(row.fields.personIds, []);
    assert.ok(row.needsReview.length >= 2);
  }
  const [missingTime] = parseImageNotice(invite.replace(' kl. 17:00',''), context);
  assert.equal(missingTime.fields.start, '2026-12-15');
  assert.equal(missingTime.fields.meet, '16:45');
  assert.ok(missingTime.needsReview.length);
});
test('missing accents can use an unambiguous household spelling and ambiguous people stay unselected', () => {
  const text = invite.replace('Träning', 'Traning').replace('Ängshallen', 'Angshallen').replace('Alva Lind', 'Alva och Alvar');
  const [known] = parseImageNotice(text, {...context, places:['Ängshallen C']});
  assert.equal(known.fields.title, 'Träning');
  assert.equal(known.fields.kind, 'training');
  assert.equal(known.fields.place, 'Ängshallen C');
  assert.deepEqual(known.fields.personIds, []);
  assert.ok(known.needsReview.length);
  const [uncertain] = parseImageNotice(text, {...context, places:['Ångshallen C','Ängshallen C']});
  assert.equal(uncertain.fields.place, 'Angshallen C');
});
test('independent invitations, an English notice and a non-event', () => {
  const two = parseImageNotice(invite + '\n' + invite.replace('Alva Lind','Alvar').replace('15 dec','22 dec'), context);
  assert.deepEqual(two.map(r => [r.fields.personIds[0],r.fields.start]), [['kid','2026-12-15T17:00'],['other','2026-12-22T17:00']]);
  assert.equal(parseImageNotice('Swimming practice on December 18 at 18:30 at North Pool', context)[0].fields.start,'2026-12-18T18:30');
  assert.deepEqual(parseImageNotice('Thanks everyone!',context), []);
});
