import fictionalSymbols from '../web/icons/fictional-clubs.json' with { type: 'json' };
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';

// Run through real Firebase Auth, Firestore Rules, hosted HTTPS routes, Storage and the import trigger.
// This integration suite refuses live projects and external hosts.
const enabled = process.env.TS_BACKEND_EMULATOR_TEST === '1';
test(
  'two households, caregiver access, import replay, field conflicts, revocable calendar and widget',
  { skip: !enabled, timeout: 140000 },
  async () => {
    const project = 'demo-team-sheet',
      origin = 'http://localhost:15000',
      authOrigin = 'http://127.0.0.1:19099';
    process.env.GCLOUD_PROJECT = project;
    process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:19099';
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:18080';
    const { auth, db, family } = await import('../functions/store.js');
    const unique = randomUUID();
    async function account(name) {
      const email = name + '-' + unique + '@example.com',
        password = 'Test-password-123';
      const user = await auth.createUser({ email, password, emailVerified: true });
      const r = await fetch(
        authOrigin + '/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, password, returnSecureToken: true }),
        },
      );
      assert.equal(r.status, 200);
      return { ...user, uid: user.uid, email, token: (await r.json()).idToken };
    }
    async function api(path, token, body, expected = 200) {
      const r = await fetch(origin + '/api/' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await r.text();
      assert.equal(r.status, expected, path + ' ' + text.slice(0, 200));
      return text ? JSON.parse(text) : {};
    }
    const [parent, second, outsider] = await Promise.all(['parent', 'viewer', 'outsider'].map(account));
    const house = await api('households', parent.token, {
      name: 'Fixture household',
      timezone: 'Europe/Stockholm',
      people: [{ id: 'kid', name: 'Child', kind: 'child' }],
    });
    const prefix = 'households/' + house.householdId + '/';
    await api(prefix + 'board', outsider.token, undefined, 403);
    const familyB = await api('households', outsider.token, {
      name: 'Other household',
      timezone: 'America/Toronto',
    });
    assert.notEqual(house.householdId, familyB.householdId);
    const readURL =
      'http://127.0.0.1:18080/v1/projects/' +
      project +
      '/databases/(default)/documents/households/' +
      house.householdId;
    assert.equal(
      (await fetch(readURL, { headers: { Authorization: 'Bearer ' + outsider.token } })).status,
      403,
    );
    await api(prefix + 'invite', parent.token, { email: parent.email }, 409);
    await api(prefix + 'invite', parent.token, { email: second.email, role: 'owner' }, 400);
    const earlier = await api(prefix + 'invite', parent.token, { email: second.email, role: 'adult' });
    const invite = await api(prefix + 'invite', parent.token, { email: second.email, role: 'viewer' });
    assert.equal(invite.url, origin + '/?invite=' + invite.token);
    await api('invites/accept', second.token, { token: earlier.token }, 403);
    await api('invites/accept', outsider.token, { token: invite.token }, 403);
    await api('invites/accept', second.token, { token: invite.token });
    const funding = db.collection('samdagAiHouseholds').doc(house.householdId);
    async function fundedRead(token, action) {
      const response = await fetch('http://127.0.0.1:15001/' + project + '/europe-west1/householdReader', {
        method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + token},
        body:JSON.stringify({data:{householdId:house.householdId, action,
          input:{text:'Fixture: Autumn Cup, 2026-10-17 at 09:00, meet 08:30 at North Arena.',provider:'anthropic'},
          context:{people:[],today:'2026-10-01'}}}),
      });
      return {status:response.status, data:(await response.json()).result};
    }
    assert.equal((await fundedRead(parent.token,'read')).status,403);
    await funding.set({enabled:true});
    assert.equal((await fundedRead(second.token,'read')).status,403);
    assert.equal((await fundedRead(outsider.token,'read')).status,403);
    await api(prefix + 'invite', parent.token, { email: second.email }, 409);
    await api('invites/accept', second.token, { token: invite.token }, 403);
    assert.equal((await api(prefix + 'board', second.token)).household.id, house.householdId);
    await api(
      prefix + 'records/events/cup',
      second.token,
      { fields: { title: 'Cup', start: '2026-12-12' } },
      403,
    );
    await api(prefix + 'members', parent.token, { uid: second.uid, role: 'adult' });
    assert.equal((await fundedRead(second.token,'settings')).data.fundedImports,true);
    const imported = await fundedRead(second.token,'read');
    assert.equal(imported.status,200);
    assert.equal(imported.data[0].fields.title,'Autumn Cup');
    await funding.update({count:39});
    const lastSlot = await Promise.all([parent,second].map(u => fundedRead(u.token,'read')));
    assert.deepEqual(lastSlot.map(r => r.status).sort(),[200,429]);
    await funding.update({enabled:false});
    assert.equal((await fundedRead(second.token,'read')).status,403);
    const training = { label: 'Winter training', kind: 'training', club: 'Fjord HC', personIds: ['kid'],
      day: 1, start: '16:00', end: '18:30', from: '2026-10-19', to: '2027-02-28' };
    const seriesPath = prefix + 'records/routine/winter-training';
    await api(seriesPath, parent.token, { fields: training });
    await api(seriesPath, second.token, { fields: { to: '2026-10-18' } }, 400);
    const persisted = (await api(prefix + 'board', second.token)).routine.find(r => r.id === 'winter-training');
    for (const key of Object.keys(training)) assert.deepEqual(persisted[key], training[key]);
    await api('delete-account', parent.token, {}, 409);
    const patch = (user, fields, base, expected) =>
      api(prefix + 'records/events/cup', user.token, { fields, base }, expected);
    await patch(second, { title: 'Cup', start: '2026-12-12T10:00', place: 'Arena' });
    await patch(parent, { place: 'New arena' }, { place: 'Arena' });
    await patch(second, { place: 'Other' }, { place: 'Arena' }, 409);
    await patch(parent, { 'attendBy.kid': 'going' }, { 'attendBy.kid': null });
    await patch(second, { 'attendBy.kid': 'not' }, { 'attendBy.kid': null }, 409);
    assert.equal(
      (await api(prefix + 'board', second.token)).events.find((x) => x.id === 'cup').attendBy.kid,
      'going',
    );
    const input = {
      text: 'Fixture: Autumn Cup, 2026-10-17 at 09:00, meet 08:30 at North Arena.',
      images: [{ mediaType: 'image/png', data: fictionalSymbols.l[0][2].split(',')[1] }],
      personId: 'kid',
    };
    const { importContent } = await import('../functions/imports.js');
    assert.deepEqual(importContent(input).hint, { personId: 'kid' });
    assert.equal(importContent({ ...input, kind: 'work' }).hint.kind, 'work');
    assert.equal(importContent({ ...input, imageDescription:' Only the cup ' }).imageDescription, 'Only the cup');
    assert.deepEqual(importContent({ ...input, imageDescription:' ' }), importContent(input));
    assert.throws(() => importContent({ text:'A notice', imageDescription:'missing photo' }), /Choose an image/);
    assert.throws(() => importContent({ ...input, imageDescription:'x'.repeat(1001) }), /1,000/);
    input.imageDescription = 'Only add the cup.';
    const created = await api(prefix + 'imports', second.token, input, 202);
    const duplicate = await api(prefix + 'imports', parent.token, input, 202);
    assert.equal(created.id, duplicate.id);
    let item;
    for (let i = 0; i < 60; i++) {
      item = (await api(prefix + 'board', parent.token)).inbox.find((x) => x.id === created.id);
      if (['review', 'failed'].includes(item?.status)) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert.equal(item?.status, 'review', item?.error);
    assert.equal(item.candidates[0].fields.meet, '08:30');
    await api(prefix + 'inbox/' + item.id + '/review', second.token, {
      decisions: [{ index: 0, action: 'add' }],
    });
    await api(prefix + 'inbox/' + item.id + '/review', parent.token, {
      decisions: [{ index: 0, action: 'add' }],
    });
    assert.equal(
      (await api(prefix + 'board', parent.token)).events.filter((x) => x.title === 'Autumn Cup').length,
      1,
    );
    assert.equal((await api(prefix + 'settings', parent.token)).usage.count, 1);
    const alias = await api(prefix + 'alias', parent.token, {});
    assert.match(alias.address, /^family\+[a-z0-9_-]+@/);
    async function inbound(raw, expected = 200) {
      const body = JSON.stringify({ ...raw, to: alias.address }),
        stamp = String(Date.now());
      const signature = createHmac('sha256', 'local-demo-mail-only')
        .update(stamp + '.' + body)
        .digest('hex');
      const r = await fetch(origin + '/api/inbound', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-mail-timestamp': stamp,
          'x-mail-signature': signature,
        },
        body,
      });
      const result = await r.json();
      assert.equal(r.status, expected, JSON.stringify(result));
      return result;
    }
    async function finished(id) {
      for (let attempt = 0; attempt < 60; attempt++) {
        const data = await api(prefix + 'board', parent.token),
          row = data.inbox.find((x) => x.id === id);
        if (['applied', 'review', 'ignored', 'failed'].includes(row?.status)) return { data, row };
        await new Promise((r) => setTimeout(r, 500));
      }
      assert.fail('Import did not finish.');
    }
    const sender = 'coach@example.org';
    await api(prefix + 'sources', parent.token, { email: sender, trusted: true });
    const oldSent = new Date(Date.now() - 86400000).toISOString(),
      newSent = new Date(Date.now() - 60000).toISOString();
    const first = {
      from: sender,
      authenticated: true,
      messageId: unique + '-first',
      sentAt: oldSent,
      subject: 'Practice notice',
      text: 'Fixture: Winter Cup, 2026-12-17 at 09:00 at North Arena.',
    };
    const added = await inbound(first);
    let applied = await finished(added.id);
    assert.equal(applied.row.status, 'applied', applied.row.error);
    const existing = applied.data.events.find((x) => x.title === 'Winter Cup');
    await api(prefix + 'records/events/' + existing.id, second.token, {
      fields: { 'attendBy.kid': 'going' },
    });
    const change = {
      ...first,
      messageId: unique + '-move',
      sentAt: newSent,
      text: 'Fixture: Winter Cup moved from 2026-12-17 to 2026-12-18 at 10:00 at South Arena.',
    };
    const updated = await inbound(change);
    applied = await finished(updated.id);
    assert.equal(applied.row.status, 'applied', applied.row.error);
    const revised = applied.data.events.find((x) => x.id === existing.id);
    assert.equal(revised.start, '2026-12-18T10:00');
    assert.equal(revised.attendBy.kid, 'going');
    assert.equal(revised.lastChange.before.start, '2026-12-17T09:00');
    assert.equal((await inbound(first)).duplicate, true);
    assert.equal(
      (await api(prefix + 'board', parent.token)).events.find((x) => x.id === existing.id).start,
      revised.start,
    );
    assert.equal(
      (
        await finished(
          (await inbound({ ...first, authenticated: false, messageId: unique + '-untrusted' })).id,
        )
      ).row.status,
      'review',
    );
    const stale = await inbound({
      ...first,
      messageId: unique + '-late-old-notice',
      sentAt: oldSent,
      text: 'Fixture: Winter Cup, 2026-12-18 at 09:00 at Old Arena.',
    });
    const late = await finished(stale.id);
    assert.equal(late.row.status, 'review');
    assert.equal(late.data.events.find((r) => r.id === existing.id).start, revised.start);
    const group = {
      ...first,
      messageId: unique + '-multiple',
      sentAt: newSent,
      text: 'Fixture: April Cup April 2 at 10:00 RSVP March 28, and April training April 3 at 18:00.',
    };
    const many = await finished((await inbound(group)).id);
    assert.equal(many.row.status, 'applied', many.row.error);
    const cup = many.data.events.find((r) => r.title === 'April Cup');
    assert(many.data.events.some((r) => r.title === 'April training'));
    assert.equal(many.data.todos.find((t) => t.eventId === cup.id)?.due, '2027-03-28');
    const noDate = await finished(
      (await inbound({ ...group, sentAt: null, messageId: unique + '-no-original-sent' })).id,
    );
    assert.equal(noDate.row.status, 'review');
    const privateConfirmation = {
      from: 'forwarding-noreply@google.com',
      authenticated: true,
      messageId: unique + '-verify',
      subject: 'Forwarding confirmation',
      text: 'Confirmation code: 12345678',
    };
    assert.equal((await inbound(privateConfirmation)).verification, true);
    assert.equal((await api(prefix + 'settings', parent.token)).verification.code, '12345678');
    assert.equal((await api(prefix + 'settings', second.token)).verification, null);
    assert(!JSON.stringify(await api(prefix + 'board', parent.token)).includes('12345678'));
    // Exercise the scheduled dispatcher's production claim/recheck logic against Firestore, substituting
    // only the final transport. This test never contacts FCM or uses production credentials.
    process.env.FUNCTIONS_EMULATOR = 'true';
    const { scheduleHousehold, deliver } = await import('../functions/delivery.js');
    const { digest } = await import('../functions/domain.js');
    const { wallKey, instant, addDays, dayKey } = await import('../shared/schedule.js');
    const nowMinute = Math.floor(Date.now() / 60000) * 60000;
    const start = wallKey(nowMinute + 3600000, 'Europe/Stockholm').slice(0, 16);
    const device = await api(prefix + 'devices', parent.token, {
      token: 'dummy-local-device-' + unique,
      enabled: true,
    });
    for (const life of ['active', 'cancelled', 'moved', 'expired']) {
      const recordId = 'reminder-' + life;
      await api(prefix + 'records/events/' + recordId, parent.token, {
        fields: { title: 'Fixture reminder ' + life, kind: 'training', status: 'confirmed', start },
      });
      await scheduleHousehold(family(house.householdId));
      const notice = db
        .collection('reminderQueue')
        .doc(digest([house.householdId, recordId, nowMinute].join('|')));
      assert((await notice.get()).exists);
      if (life === 'cancelled')
        await api(prefix + 'records/events/' + recordId, parent.token, {
          fields: { status: 'cancelled', statusByHand: true },
        });
      if (life === 'moved')
        await api(prefix + 'records/events/' + recordId, parent.token, {
          fields: { start: wallKey(nowMinute + 7200000, 'Europe/Stockholm').slice(0, 16) },
        });
      const dispatchTime = life === 'expired' ? nowMinute + 16 * 60000 : nowMinute;
      await deliver(notice, dispatchTime);
      await deliver(notice, dispatchTime);
      const sent = (await notice.get()).get('completed.' + device.id);
      assert.equal(Boolean(sent), life === 'active');
      if (sent) assert.equal(sent.synthetic, true);
    }
    const today = dayKey(nowMinute, 'Europe/Stockholm'),
      deadlineAlert = +instant(today + 'T18:00', 'Europe/Stockholm');
    for (const completed of [false, true]) {
      const tid = 'deadline-' + completed;
      await api(prefix + 'records/todos/' + tid, parent.token, {
        fields: { title: 'Reply to club', due: addDays(today, 1), done: false },
      });
      await scheduleHousehold(family(house.householdId), deadlineAlert);
      const ref = db
        .collection('reminderQueue')
        .doc(digest([house.householdId, 'todo:' + tid, deadlineAlert].join('|')));
      if (completed) await api(prefix + 'records/todos/' + tid, parent.token, { fields: { done: true } });
      await deliver(ref, deadlineAlert);
      const receipt = (await ref.get()).get('completed.' + device.id);
      if (completed) assert(!receipt);
      else assert(receipt.url.endsWith('&task=' + tid));
    }
    await api(prefix + 'records/clubs/river', parent.token, { fields: { name: 'River Club' } });
    const crest = fictionalSymbols.l[1][2];
    await api(prefix + 'records/clubs/river', second.token, { fields: { symbol: crest }, base: { symbol: null } });
    assert.equal((await api(prefix + 'board', parent.token)).clubs.find((club) => club.id === 'river').symbol, crest);
    await api(prefix + 'records/clubs/river', second.token, { fields: { symbol: 'https://example.test/crest' } }, 400);
    const matches = [
      ['season', 'Season final', 'river', 'Blue', addDays(today, 150)],
      ['near', 'Early fixture', 'river', 'Red', addDays(today, 1)],
      ['other', 'Other club fixture', 'lakeside', 'Blue', addDays(today, 2)],
    ];
    for (const [key, title, club, team, start] of matches)
      await api(prefix + 'records/events/' + key, parent.token, {
        fields: { title, kind: 'match', club, team, start, status: 'tentative' },
      });
    const matchesFeed = await api(prefix + 'feeds', parent.token, { type: 'matches', club: 'river', team: 'Blue' });
    const readCalendar = async (url) => {
      assert.equal(new URL(url).origin, origin);
      const response = await fetch(url);
      assert.equal(response.status, 200);
      return (await response.text()).replace(/\r\n /g, '');
    };
    const tentative = await readCalendar(matchesFeed.url);
    assert.match(tentative, /X-WR-CALNAME:Matches · River Club · Blue/);
    assert.match(tentative, /SUMMARY:Season final/);
    assert.match(tentative, /STATUS:TENTATIVE/);
    assert.match(tentative, /SEQUENCE:1/);
    assert.equal(tentative.match(/BEGIN:VEVENT/g)?.length, 1);
    const uid = tentative.match(/^UID:(.+)$/m)[1];
    for (const [status, sequence] of [['confirmed', 2], ['cancelled', 3]]) {
      await api(prefix + 'records/events/season', parent.token, { fields: { status }, base: { status: sequence === 2 ? 'tentative' : 'confirmed' } });
      const next = await readCalendar(matchesFeed.url);
      assert.equal(next.match(/^UID:(.+)$/m)[1], uid);
      assert(next.includes('STATUS:' + status.toUpperCase()));
      assert(next.includes('SEQUENCE:' + sequence));
    }
    const allTeamsFeed = await api(prefix + 'feeds', second.token, { type: 'matches', club: 'river' });
    const allTeams = await readCalendar(allTeamsFeed.url);
    assert.match(allTeams, /SUMMARY:Early fixture/);
    assert.match(allTeams, /SUMMARY:Season final/);
    assert.doesNotMatch(allTeams, /SUMMARY:Other club fixture/);
    const allClubsFeed = await api(prefix + 'feeds', second.token, { type: 'matches', team: 'Blue' });
    const allClubs = await readCalendar(allClubsFeed.url);
    assert.match(allClubs, /SUMMARY:Other club fixture/);
    assert.doesNotMatch(allClubs, /SUMMARY:Early fixture/);
    // Already-stored possible events must appear before a parent edits them.
    const events = family(house.householdId).collection('events');
    const trip = events.doc('school-trip');
    await trip.set({ kind: 'school', title: 'Museum visit', club: 'river', team: 'Blue', start: addDays(today, 30), status: 'possible' });
    await api(prefix + 'records/events/ordinary', parent.token, {
      fields: { title: 'Established family plan', start: addDays(today, 5), status: 'confirmed' },
    });
    const proposalsFeed = await api(prefix + 'feeds', parent.token, { type: 'possible' });
    const allProposals = await readCalendar(proposalsFeed.url);
    assert.match(allProposals, /X-WR-CALNAME:Possible events/);
    assert.match(allProposals, /SUMMARY:Museum visit/);
    assert.match(allProposals, /SUMMARY:Other club fixture/);
    assert.doesNotMatch(allProposals, /SUMMARY:Established family plan/);
    const uidTrip = 'UID:' + house.householdId + '-ev%3Aschool-trip@familyteamsheet';
    const tripEntry = (body) => body.split('BEGIN:VEVENT').find((entry) => entry.includes(uidTrip))?.split('END:VEVENT')[0];
    assert.match(tripEntry(allProposals), /STATUS:TENTATIVE/);
    for (const [status, date] of [['confirmed', addDays(today, 31)], ['cancelled', addDays(today, 31)]]) {
      await api(prefix + 'records/events/school-trip', parent.token, { fields: { status, start: date } });
      const updates = await readCalendar(proposalsFeed.url);
      assert.match(tripEntry(updates), new RegExp('STATUS:' + status.toUpperCase()));
      assert(tripEntry(updates).includes('DTSTART;VALUE=DATE:' + date.replaceAll('-', '')));
      assert.doesNotMatch(updates, /SUMMARY:Established family plan/);
      assert.doesNotMatch(await readCalendar(matchesFeed.url), /SUMMARY:Museum visit/);
    }
    await api(prefix + 'feeds/revoke', parent.token, { id: proposalsFeed.id });
    assert.equal((await fetch(proposalsFeed.url)).status, 404);
    await api(prefix + 'feeds/revoke', second.token, { id: matchesFeed.id }, 403);
    await api(prefix + 'feeds/revoke', parent.token, { id: matchesFeed.id });
    assert.equal((await fetch(matchesFeed.url)).status, 404);
    const feed = await api(prefix + 'feeds', parent.token, { type: 'family' });
    const familyEvents = await readCalendar(feed.url);
    assert.match(familyEvents, /BEGIN:VCALENDAR/);
    assert.doesNotMatch(familyEvents, /SUMMARY:Early fixture/);
    await api(prefix + 'feeds/revoke', parent.token, { id: feed.id });
    assert.equal((await fetch(feed.url)).status, 404);
    await api(prefix + 'records/people/worker', parent.token, { fields: { name: 'Shift worker', kind: 'adult' } });
    await api(prefix + 'records/timetable/shift', parent.token, {
      fields: { label: 'Test work shift', kind: 'work', person: 'worker', date: addDays(today, 3), start: '08:00', end: '12:00' },
    });
    const workFeed = await api(prefix + 'feeds', parent.token, { type: 'work', personId: 'worker' });
    const workEvents = await readCalendar(workFeed.url);
    assert.match(workEvents, /SUMMARY:Test work shift/);
    assert.doesNotMatch(workEvents, /SUMMARY:(Early fixture|Season final|Other club fixture)/);
    const pair = await api('widget/pair', null, {});
    await api('widget/exchange', null, pair, 202);
    await api(prefix + 'widget/approve', second.token, { code: pair.code });
    const paired = await api('widget/exchange', null, pair);
    assert.equal((await api('widget/agenda', paired.token)).householdId, house.householdId);
    const phoneA = randomUUID(),
      phoneB = randomUUID();
    const pairFor = async (installationId, exchange) => {
      const p = await api('widget/pair', null, {});
      await api(prefix + 'widget/approve', second.token, { code: p.code, installationId });
      return { p, credential: exchange ? (await api('widget/exchange', null, p)).token : null };
    };
    await api(prefix + 'device-signout', second.token, { installationId: 'not-a-uuid' }, 400);
    const [activePhone, pendingPhone, otherPhone] = await Promise.all([
      pairFor(phoneA, true),
      pairFor(phoneA, false),
      pairFor(phoneB, true),
    ]);
    const tokenA = 'test-phone-a-' + unique,
      tokenB = 'test-phone-b-' + unique;
    await api(prefix + 'devices', second.token, { token: tokenA, installationId: phoneA, enabled: true });
    await api(prefix + 'devices', second.token, { token: tokenB, installationId: phoneB, enabled: true });
    const foreign = await api(prefix + 'device-signout', parent.token, {
      installationId: phoneA,
      token: tokenA,
    });
    assert.deepEqual([foreign.widgets, foreign.pairs, foreign.devices], [0, 0, 0]);
    const signedOut = await api(prefix + 'device-signout', second.token, {
      installationId: phoneA,
      token: tokenB,
    });
    assert.deepEqual([signedOut.widgets, signedOut.pairs, signedOut.devices], [1, 2, 1]);
    await api('widget/exchange', null, pendingPhone.p, 410);
    await api('widget/exchange', null, activePhone.p, 410);
    await api('widget/agenda', activePhone.credential, undefined, 401);
    assert.equal((await api('widget/agenda', otherPhone.credential)).householdId, house.householdId);
    assert(!(await db.collection('pushDevices').doc(digest(tokenA)).get()).exists);
    assert((await db.collection('pushDevices').doc(digest(tokenB)).get()).exists);
    await api(prefix + 'schedule-reset', second.token, undefined, 403);
    const reset = await api(prefix + 'schedule-reset', parent.token);
    assert(reset.targets.some(row => row.collection === 'events'));
    await api(prefix + 'schedule-reset', second.token, { targets: reset.targets.slice(0, 1) }, 403);
    for (let start = 0; start < reset.targets.length; start += 40) {
      const body = { targets: reset.targets.slice(start, start + 40) };
      await api(prefix + 'schedule-reset', parent.token, body);
      await api(prefix + 'schedule-reset', parent.token, body);
    }
    const emptySchedule = await api(prefix + 'board', second.token);
    assert.equal(emptySchedule.events.length, 0);
    assert(emptySchedule.people.some(person => person.id === 'kid'));
    assert(emptySchedule.clubs.some(club => club.id === 'river'));
    await api(prefix + 'members', parent.token, { uid: second.uid, action: 'remove' });
    await api(prefix + 'board', second.token, undefined, 403);
    await api('widget/agenda', paired.token, undefined, 401);
    assert.equal((await api('me', second.token)).householdId, null);
    await api('delete-account', parent.token, {});
    await api(prefix + 'board', parent.token, undefined, 401);
  },
);
