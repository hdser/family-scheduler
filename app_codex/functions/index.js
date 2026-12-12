import { aiServiceAccount, usesFederation, workerCredentials } from './ai-identity.js';
import { hostedProviders } from './ai-config.js';
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { householdRead } from './household-reader.js';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import {
  db,
  family,
  siteOrigin,
  identity,
  createHousehold,
  me,
  board,
  membership,
  issueInvite,
  acceptInvite,
  record,
  importSchedule,
  resetSchedule,
  timetable,
} from './store.js';
import { Problem, label, requireThat, id, digest } from './domain.js';
import { receiveMail, intake, importContent, rotateAlias, review, processJob } from './imports.js';
import { settings, preferences, source, memberAction, leave, deleteAccount, exportData } from './accounts.js';
import {
  widget,
  pairBegin,
  pairApprove,
  pairExchange,
  feedGet,
  feedIssue,
  revoke,
  registerDevice,
  deviceSignout,
  scheduleHousehold,
  deliver,
} from './delivery.js';

const region = process.env.FUNCTION_REGION || 'europe-west1';
const mailKey = defineSecret('INBOUND_HMAC_SECRET');
const federated = usesFederation();
const modelKeys = Object.fromEntries((federated ? [] : hostedProviders()).map(name => [name, defineSecret(name.toUpperCase() + '_API_KEY')]));
const importCredentials = federated ? workerCredentials : provider => ({key:modelKeys[provider]?.value()});
const readerIdentity = federated && aiServiceAccount() ? {serviceAccount:aiServiceAccount()} : {};
export const householdReader = onCall({
  region, secrets:Object.values(modelKeys), ...readerIdentity, timeoutSeconds:150, memory:'512MiB', maxInstances:5,
}, async request => {
  try {
    const user = await identity(request.rawRequest);
    return await householdRead(user, request.data || {}, importCredentials);
  } catch (error) {
    if (error instanceof Problem) {
      const code = {400:'invalid-argument',401:'unauthenticated',403:'permission-denied',429:'resource-exhausted',503:'unavailable'}[error.status];
      throw new HttpsError(code || 'failed-precondition',error.message);
    }
    throw new HttpsError('unavailable','Samdag could not finish this import. Try again later.');
  }
});
async function limitPairRequests(ip) {
  const bucket = Math.floor(Date.now() / 3600000),
    key = digest('pair-grant|' + bucket + '|' + ip),
    ref = db.collection('pairRate').doc(key);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = snap.get('count') || 0;
    requireThat(count < 30, 429, 'Try pairing again later.');
    tx.set(ref, { count: count + 1, expiry: new Date((bucket + 2) * 3600000) });
  });
}
export async function handle(req, res) {
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  try {
    const path = req.path
        .replace(/^\/api(?=\/|$)/, '')
        .split('/')
        .filter(Boolean),
      route = path.join('/'),
      body = req.body || {};
    const get = req.method === 'GET',
      post = req.method === 'POST';
    if (post && route === 'inbound') return res.json(await receiveMail(req, mailKey.value()));
    if (get && path[0] === 'calendar' && path.length === 2 && path[1].endsWith('.ics')) {
      const ics = await feedGet(path[1].slice(0, -4)),
        etag = '"' + digest(ics) + '"';
      res.set('ETag', etag);
      if (req.get('If-None-Match') === etag) return res.status(304).end();
      return res.set('Content-Type', 'text/calendar; charset=utf-8').send(ics);
    }
    if (post && route === 'widget/pair') {
      await limitPairRequests(req.ip || 'unknown');
      return res.json(await pairBegin());
    }
    if (post && route === 'widget/exchange') {
      const result = await pairExchange(body);
      return res.status(result.pending ? 202 : 200).json(result);
    }
    if ((get && route === 'widget/agenda') || (post && route === 'widget/revoke')) {
      const match = /^Bearer (\S+)$/i.exec(req.get('Authorization') || '');
      requireThat(match, 401, 'Pair the widget.');
      return res.json(await widget(match[1], post));
    }
    const user = await identity(req);
    if (get && route === 'me') return res.json(await me(user));
    if (post && route === 'households') return res.json(await createHousehold(user, body));
    if (post && route === 'invites/accept') return res.json(await acceptInvite(user, body.token));
    if (post && route === 'delete-account') return res.json(await deleteAccount(user));
    requireThat(path[0] === 'households' && path.length >= 3, 404, 'Endpoint not found.');
    const h = family(path[1]),
      action = path.slice(2).join('/');
    const member = await membership(h, user.uid);
    if (get && action === 'settings') return res.json(await settings(h, user));
    if (get && action === 'board') return res.json(await board(h, true));
    if (get && action === 'export') return res.json(await exportData(h, user));
    if (post && action === 'leave') return res.json(await leave(h, user));
    if (post && action === 'select') {
      await db.collection('users').doc(user.uid).set({ householdId: h.id }, { merge: true });
      return res.json({ householdId: h.id });
    }
    if (post && action === 'widget/approve') return res.json(await pairApprove(h, user, body));
    if (post && action === 'widget/revoke') return res.json(await revoke(h, user, body.id, 'widget'));
    if (post && action === 'feeds') return res.json(await feedIssue(h, user, body));
    if (post && action === 'feeds/revoke') return res.json(await revoke(h, user, body.id, 'feed'));
    if (post && action === 'device-signout') return res.json(await deviceSignout(h, user, body));
    if (post && action === 'devices') return res.json(await registerDevice(h, user, body));
    if (post && action === 'profile/preferences') return res.json(await preferences(h, user, body));
    requireThat(member.role !== 'viewer', 403, 'Caregiver edit access is required.');
    if (post && action === 'members') return res.json(await memberAction(h, user, body));
    if (post && action === 'sources') return res.json(await source(h, user, body));
    if (post && action === 'invite') return res.json(await issueInvite(h, user, body));
    if (post && action === 'alias') return res.json(await rotateAlias(h, user));
    if (post && action === 'timetable/import') return res.json(await timetable(h, user, body));
    if (post && action === 'schedule-import') return res.json(await importSchedule(h, user, body));
    if ((get || post) && action === 'schedule-reset') return res.json(await resetSchedule(h, user, body.targets, get));
    if (post && action === 'imports') {
      const content = importContent(body),
        key = label(body.idempotencyKey || digest(JSON.stringify(content)), 180);
      return res.status(202).json(
        await intake(h, {
          mode: 'share',
          uid: user.uid,
          key,
          content,
          subject: body.subject || 'Shared notice',
        }),
      );
    }
    if (post && path[2] === 'inbox' && path.length === 5 && path[4] === 'review')
      return res.json(await review(h, user, path[3], body));
    if ((post || req.method === 'DELETE') && path[2] === 'records' && path.length === 5)
      return res.json(await record(h, user, path[3], path[4], body, req.method === 'DELETE'));
    throw new Problem(404, 'Endpoint not found.');
  } catch (error) {
    const known = error instanceof Problem;
    if (!known)
      console.error('Family API operation failed', { name: error.name, code: error.code || 'internal' });
    return res
      .status(known ? error.status : 500)
      .json({
        error: known ? error.message : 'This operation could not be completed. Try again.',
        ...(known && error.status === 409 && error.current ? { current: error.current } : {}),
      });
  }
}
export const api = onRequest(
  { region, secrets: [mailKey], timeoutSeconds: 300, memory: '512MiB', maxInstances: 20 },
  handle,
);
export const processImport = onDocumentCreated(
  {
    region,
    document: 'households/{h}/importJobs/{key}',
    secrets: Object.values(modelKeys),
    ...readerIdentity,
    retry: true,
    timeoutSeconds: 150,
    memory: '512MiB',
  },
  (event) => processJob(family(event.params.h), event.params.key, importCredentials),
);
export const updateReminderSchedule = onDocumentWritten(
  { region, document: 'households/{h}/{collection}/{item}', retry: true },
  async (event) => {
    if (!['events', 'routine', 'timetable', 'breaks', 'todos'].includes(event.params.collection)) return;
    const h = family(event.params.h);
    if ((await h.get()).exists) await scheduleHousehold(h);
  },
);
export const refreshReminderSchedule = onSchedule(
  { region, schedule: 'every 12 hours', timeoutSeconds: 540 },
  async () => {
    let after;
    for (;;) {
      let q = db.collection('households').orderBy('__name__').limit(50);
      if (after) q = q.startAfter(after);
      const page = await q.get();
      if (page.empty) break;
      for (const doc of page.docs) if (!doc.get('deleting')) await scheduleHousehold(doc.ref);
      after = page.docs.at(-1);
    }
  },
);
export const dispatchReminders = onSchedule(
  { region, schedule: 'every 1 minutes', timeoutSeconds: 120 },
  async () => {
    const jobs = await db
      .collection('reminderQueue')
      .where('dueAt', '<=', Date.now())
      .orderBy('dueAt')
      .limit(200)
      .get();
    for (let i = 0; i < jobs.size; i += 12)
      await Promise.all(jobs.docs.slice(i, i + 12).map((doc) => deliver(doc.ref)));
  },
);
