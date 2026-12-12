import { getMessaging } from 'firebase-admin/messaging';
import { taskHistoryFor } from '../shared/task-status.js';
import { Filter } from 'firebase-admin/firestore';
import { db, family, board, membership, documents, siteOrigin } from './store.js';
import { digest, opaque, id, label, nowISO, requireThat, quietAt } from './domain.js';
import {
  agenda,
  instant,
  widgetAgenda,
  persons,
  wallKey,
  dayKey,
  addDays,
  remindersFor,
  calendarFeed,
  calendarFile,
  eventCalendarRows,
} from '../shared/schedule.js';

const DAY = 86400000;
export async function feedIssue(h, user, body) {
  requireThat(['family', 'work', 'matches', 'possible'].includes(body.type), 400, 'Choose a calendar type.');
  const personId = body.type === 'work' ? id(body.personId) : null;
  if (personId)
    requireThat(
      (await h.collection('people').doc(personId).get()).exists,
      404,
      'Choose a current work profile.',
    );
  const scope = {};
  if (body.type === 'matches' || body.type === 'possible') {
    for (const field of ['club', 'team'])
      if (body[field]) scope[field] = label(body[field], 160);
    const club = scope.club && /^[\w-]{1,140}$/.test(scope.club)
      ? await h.collection('clubs').doc(scope.club).get()
      : null;
    const name = body.type === 'matches' ? 'Matches' : 'Possible events';
    scope.name = [name, club?.get('name') || scope.club, scope.team].filter(Boolean).join(' · ');
  }
  const token = opaque(),
    key = digest(token),
    url = siteOrigin() + '/api/calendar/' + token + '.ics';
  await db.runTransaction(async (tx) => {
    await membership(h, user.uid, false, tx);
    const ref = h.collection('feeds').doc(key);
    tx.create(ref, { uid: user.uid, type: body.type, personId, ...scope, createdAt: nowISO() });
    tx.create(db.collection('feedKeys').doc(key), { householdId: h.id, uid: user.uid });
  });
  return { id: key, url };
}
export async function feedGet(token) {
  const key = digest(label(token, 140)),
    route = (await db.collection('feedKeys').doc(key).get()).data();
  requireThat(route, 404, 'Calendar unavailable.');
  const h = family(route.householdId);
  await membership(h, route.uid);
  const f = (await h.collection('feeds').doc(key).get()).data();
  requireThat(f, 404, 'Calendar unavailable.');
  if (f.type === 'matches' || f.type === 'possible') {
    // Keep existing match subscriptions scoped to matches. A possible-events subscription
    // also follows the same event after its status changes, using the original calendar UID.
    const filter = f.type === 'matches'
      ? Filter.where('kind', '==', 'match')
      : Filter.or(Filter.where('status', 'in', ['tentative', 'possible']), Filter.where('wasPossible', '==', true));
    const [home, events] = await Promise.all([h.get(), documents(h.collection('events').where(filter))]);
    requireThat(home.exists && !home.get('deleting'), 404, 'Calendar unavailable.');
    const timezone = home.get('timezone');
    const rows = eventCalendarRows(events, {
      from: addDays(dayKey(new Date(), timezone), -14),
      club: f.club,
      team: f.team,
    });
    return calendarFile(rows, { timezone, householdId: h.id, origin: siteOrigin(), name: f.name });
  }
  const [data, legacy] = await Promise.all([board(h), h.collection('meta').doc('gcal').get()]);
  const today = dayKey(new Date(), data.household.timezone),
    items = agenda(data, addDays(today, -14), addDays(today, 90));
  const dismissed = legacy.get(f.type === 'work' ? 'workDismissed' : 'dismissed') || [];
  return calendarFeed(items, {
    timezone: data.household.timezone,
    origin: siteOrigin(),
    householdId: h.id,
    type: f.type,
    personId: f.personId,
    excluded: dismissed,
  });
}
export async function revoke(h, user, key, kind) {
  const type = kind === 'feed' ? 'feeds' : 'widgets',
    global = kind === 'feed' ? 'feedKeys' : 'widgetKeys';
  const ref = h.collection(type).doc(id(key));
  await db.runTransaction(async (tx) => {
    const m = await membership(h, user.uid, false, tx),
      row = await tx.get(ref);
    requireThat(
      !row.exists || row.get('uid') === user.uid || m.role === 'owner',
      403,
      'This connection belongs to another account.',
    );
    if (row.exists) {
      tx.delete(ref);
      tx.delete(db.collection(global).doc(ref.id));
    }
  });
  return { revoked: true };
}
function installation(h, user, value, required = false) {
  if (value == null && !required) return {};
  requireThat(
    typeof value === 'string' &&
      /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(value),
    400,
    'A valid installation ID is required.',
  );
  const installationId = value.toLowerCase();
  return { installationId, installationKey: digest([h.id, user.uid, installationId].join('|')) };
}
export async function pairBegin() {
  const code = opaque(12).toUpperCase(),
    deviceSecret = opaque(),
    expiresAt = Date.now() + 10 * 60000;
  await db
    .collection('pairCodes')
    .doc(code)
    .create({ secretHash: digest(deviceSecret), expiresAt, expiry: new Date(expiresAt) });
  return { code, deviceSecret, expiresAt };
}
export async function pairApprove(h, user, body) {
  const device = installation(h, user, body.installationId);
  const ref = db.collection('pairCodes').doc(id(body.code));
  await db.runTransaction(async (tx) => {
    await membership(h, user.uid, false, tx);
    const snap = await tx.get(ref);
    requireThat(
      snap.exists && !snap.get('exchanged') && snap.get('expiresAt') > Date.now(),
      410,
      'Pairing code has expired.',
    );
    requireThat(
      !snap.get('uid') ||
        (snap.get('uid') === user.uid &&
          snap.get('householdId') === h.id &&
          snap.get('installationId') === device.installationId),
      409,
      'This code is already paired.',
    );
    tx.update(ref, { uid: user.uid, householdId: h.id, ...device });
  });
  return { approved: true };
}
export async function pairExchange(body) {
  const ref = db.collection('pairCodes').doc(id(body.code)),
    secret = label(body.deviceSecret, 160);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref),
      p = snap.data();
    requireThat(p && p.expiresAt > Date.now(), 410, 'Pairing code has expired.');
    requireThat(p.secretHash === digest(secret), 403, 'Pairing secret is invalid.');
    if (!p.uid) return { pending: true };
    const h = family(p.householdId);
    await membership(h, p.uid, false, tx);
    // Replaying the same secret recovers a successful exchange after a dropped HTTP response.
    const token = digest('widget|' + p.householdId + '|' + body.code + '|' + secret),
      key = digest(token);
    const route = db.collection('widgetKeys').doc(key);
    if (p.exchanged) {
      const credential = await tx.get(route);
      requireThat(
        credential.exists && credential.get('householdId') === h.id && credential.get('uid') === p.uid,
        410,
        'The widget link was revoked.',
      );
    } else {
      const device = p.installationId
        ? { installationId: p.installationId, installationKey: p.installationKey }
        : {};
      tx.set(route, { householdId: h.id, uid: p.uid, ...device });
      tx.set(h.collection('widgets').doc(key), { uid: p.uid, createdAt: nowISO(), ...device });
      tx.update(ref, { exchanged: true });
    }
    return { token };
  });
}
export async function widget(token, unlink = false) {
  const key = digest(label(token, 160)),
    ref = db.collection('widgetKeys').doc(key),
    route = (await ref.get()).data();
  requireThat(route, 401, 'Pair the widget again.');
  const h = family(route.householdId);
  await membership(h, route.uid);
  if (unlink) {
    const batch = db.batch();
    batch.delete(ref);
    batch.delete(h.collection('widgets').doc(key));
    await batch.commit();
    return { revoked: true };
  }
  const data = await board(h),
    timezone = data.household.timezone,
    now = new Date();
  const items = widgetAgenda(data, now, timezone).slice(0, 8).map((r) => {
    const names = r.personIds.map((p) => data.people.find((x) => x.id === p)?.name).filter(Boolean);
    return {
      id: r.id,
      occurrenceId: r.occurrenceId,
      title: r.title,
      start: r.start,
      end: r.end,
      allDay: r.allDay,
      practical: r.practical,
      time: r.practical,
      meet: r.meet || '',
      place: r.place,
      person: names.join(', '),
      people: names,
      href: '/?household=' + encodeURIComponent(h.id) + '&event=' + encodeURIComponent(r.occurrenceId),
    };
  });
  return {
    date: dayKey(now, timezone),
    items,
    updatedAt: nowISO(),
    householdName: data.household.name,
    householdId: h.id,
    timezone,
  };
}
export async function registerDevice(h, user, body) {
  const device = installation(h, user, body.installationId);
  const token = label(body.token, 4096),
    key = digest(token),
    ref = db.collection('pushDevices').doc(key);
  await db.runTransaction(async (tx) => {
    await membership(h, user.uid, false, tx);
    const old = await tx.get(ref);
    if (body.enabled === false) {
      if (
        old.get('uid') === user.uid &&
        old.get('householdId') === h.id &&
        (!device.installationId ||
          !old.get('installationId') ||
          old.get('installationId') === device.installationId)
      )
        tx.delete(ref);
      return;
    }
    tx.set(ref, { token, uid: user.uid, householdId: h.id, updatedAt: nowISO(), ...device });
  });
  return { id: key, enabled: body.enabled !== false };
}
export async function deviceSignout(h, user, body) {
  const { installationId, installationKey } = installation(h, user, body.installationId, true);
  const legacyToken = body.token ? db.collection('pushDevices').doc(digest(label(body.token, 4096))) : null;
  return db.runTransaction(async (tx) => {
    await membership(h, user.uid, false, tx);
    // Deleting approval records and credentials together also serializes with a simultaneous exchange.
    const [pairs, widgets, devices, legacy] = await Promise.all([
      tx.get(db.collection('pairCodes').where('installationKey', '==', installationKey)),
      tx.get(h.collection('widgets').where('installationKey', '==', installationKey)),
      tx.get(db.collection('pushDevices').where('installationKey', '==', installationKey)),
      legacyToken ? tx.get(legacyToken) : null,
    ]);
    const own = (doc) => doc.get('uid') === user.uid && doc.get('householdId') === h.id;
    const matchedPairs = pairs.docs.filter(own),
      matchedWidgets = widgets.docs.filter((doc) => doc.get('uid') === user.uid);
    const matchedDevices = new Map(devices.docs.filter(own).map((doc) => [doc.id, doc.ref]));
    if (
      legacy?.exists &&
      own(legacy) &&
      (!legacy.get('installationId') || legacy.get('installationId') === installationId)
    )
      matchedDevices.set(legacy.id, legacy.ref);
    matchedPairs.forEach((doc) => tx.delete(doc.ref));
    matchedWidgets.forEach((doc) => {
      tx.delete(doc.ref);
      tx.delete(db.collection('widgetKeys').doc(doc.id));
    });
    for (const ref of matchedDevices.values()) tx.delete(ref);
    return {
      revoked: true,
      pairs: matchedPairs.length,
      widgets: matchedWidgets.length,
      devices: matchedDevices.size,
    };
  });
}
function dueTimes(row, timezone) {
  if (row.collection === 'todos')
    return row.eligible ? [instant(addDays(row.date, -1) + 'T18:00', timezone)] : [];
  if (row.eligible && row.kind === 'work' && row.collection === 'timetable')
    return [new Date(+instant(row.start, timezone) - 3600000)];
  return remindersFor(row, timezone);
}
function windowRows(data, date, now) {
  const through = addDays(date, 3);
  const all = agenda(data, date, through);
  const historyReason = taskHistoryFor(data, wallKey(now, data.household.timezone).slice(0,16));
  for (const task of data.todos || []) {
    const due = task.due?.slice(0, 10);
    if (due && due >= date && due <= through && !historyReason(task))
      all.push({
        ...task,
        collection: 'todos',
        date: due,
        occurrenceId: 'todo:' + task.id,
        eligible: true,
        practical: task.due,
        personIds: persons(task),
      });
  }
  const blocks = new Map();
  // One alert for consecutive work slots for the same adult.
  return all.filter((row) => {
    if (row.collection !== 'timetable' || row.kind !== 'work') return true;
    const key = row.date + '|' + row.personIds.join(',');
    const end = blocks.get(key);
    blocks.set(key, end && end > row.end ? end : row.end);
    return !end || row.start > end;
  });
}
export async function scheduleHousehold(h, now = Date.now()) {
  const data = await board(h),
    timezone = data.household.timezone,
    date = dayKey(new Date(now), timezone);
  const rows = windowRows(data, date, now),
    writer = db.bulkWriter();
  const writes = [];
  for (const row of rows)
    for (const time of dueTimes(row, timezone)) {
      if (+time < now - 90000 || +time > now + 2 * DAY) continue;
      const key = digest([h.id, row.occurrenceId, +time].join('|'));
      const ref = db.collection('reminderQueue').doc(key);
      writes.push(
        writer
          .create(ref, {
            householdId: h.id,
            occurrenceId: row.occurrenceId,
            date: row.date,
            dueAt: +time,
            expiry: new Date(+time + DAY),
            state: 'queued',
          })
          .catch((error) => {
            if (error.code !== 6) throw error;
          }),
      );
    }
  await Promise.all([writer.close(), ...writes]);
}
export async function deliver(ref, now = Date.now()) {
  const job = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref),
      value = snap.data();
    if (!value || value.state === 'done' || value.dueAt > now || value.leaseUntil > now) return null;
    if (now - value.dueAt > 15 * 60000) {
      tx.update(ref, { state: 'done', dueAt: Number.MAX_SAFE_INTEGER });
      return null;
    }
    tx.update(ref, { leaseUntil: now + 120000 });
    return value;
  });
  if (!job) return;
  const h = family(job.householdId);
  if ((await h.get()).exists) {
    const data = await board(h),
      zone = data.household.timezone;
    const row = windowRows(data, job.date, now).find(
      (r) => r.occurrenceId === job.occurrenceId && dueTimes(r, zone).some((t) => +t === job.dueAt),
    );
    if (row) {
      const devices = await documents(db.collection('pushDevices').where('householdId', '==', h.id));
      await Promise.all(
        devices.map(async (d) => {
          const [member, prefs] = await Promise.all([
            h.collection('members').doc(d.uid).get(),
            h.collection('preferences').doc(d.uid).get(),
          ]);
          if (
            !member.exists ||
            quietAt(wallKey(now, zone), prefs.get('quietStart'), prefs.get('quietEnd')) ||
            (prefs.get('personIds')?.length &&
              row.personIds.length &&
              !row.personIds.some((p) => prefs.get('personIds').includes(p))) ||
            prefs.get('reminders') === false ||
            (row.kind === 'work' &&
              (!prefs.get('workReminders') ||
                (prefs.get('workPersonId') && !row.personIds.includes(prefs.get('workPersonId')))))
          )
            return;
          if (job.completed?.[d.id]) return;
          const param = row.collection === 'todos' ? 'task' : 'event';
          const target = row.collection === 'todos' ? row.id : row.occurrenceId;
          const url =
              '/?household=' + encodeURIComponent(h.id) + '&' + param + '=' + encodeURIComponent(target),
            tag = ref.id;
          const delivered = (data) => ref.update({ ['completed.' + d.id]: data });
          try {
            if (process.env.FUNCTIONS_EMULATOR === 'true') {
              requireThat(
                process.env.GCLOUD_PROJECT?.startsWith('demo-'),
                400,
                'Only demo projects support synthetic delivery.',
              );
              await delivered({ at: nowISO(), synthetic: true, url });
              return;
            }
            await getMessaging().send({
              token: d.token,
              data: {
                title: prefs.get('privateNotifications') ? 'Family reminder' : row.title,
                body: prefs.get('privateNotifications')
                  ? 'Open the family schedule for details.'
                  : [row.practical.replace('T', ' '), row.place].filter(Boolean).join(' · '),
                url,
                tag,
              },
              webpush: { headers: { TTL: '300', Urgency: 'high' } },
            });
            await delivered({ at: nowISO() });
          } catch (e) {
            if (
              [
                'messaging/registration-token-not-registered',
                'messaging/invalid-registration-token',
              ].includes(e.code)
            )
              await db.collection('pushDevices').doc(d.id).delete();
            else throw e;
          }
        }),
      );
    }
  }
  await ref.update({ state: 'done', dueAt: Number.MAX_SAFE_INTEGER });
}
