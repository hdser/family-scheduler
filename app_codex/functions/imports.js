import { assignNoticeClubs } from '../shared/club-notice.js';
import { extractForPeople, imageDescriptionFor, reviewIssues } from '../shared/ai-extract.js';
import { hostedProviders } from './ai-config.js';
import { getStorage } from 'firebase-admin/storage';
import { documents, db, family, membership } from './store.js';
import {
  complete,
  cleanFields,
  signedBody,
  email,
  forwardingDomain,
  id,
  label,
  digest,
  opaque,
  nowISO,
  suggest,
  assertQuota,
  requireThat,
  mergePatch,
  Problem,
} from './domain.js';
import { dayKey, possibleEvent } from '../shared/schedule.js';

export const allowedMedia = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 6 * 1024 * 1024;
export function importContent(body, forwarded = false) {
  const text = String(body.text || '').trim(),
    images = body.images || body.files || [];
  requireThat(
    text.length <= 32000 && Array.isArray(images) && images.length <= 4,
    400,
    'Use up to 32,000 characters or four files.',
  );
  let bytes = 0;
  const attachments = images.map((file) => {
    const mediaType = file.mediaType || file.type;
    requireThat(
      (allowedMedia.includes(mediaType) || (forwarded && mediaType === 'application/pdf')) &&
        typeof file.data === 'string' &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(file.data),
      400,
      'Choose a JPEG, PNG, WebP or PDF.',
    );
    const buffer = Buffer.from(file.data, 'base64');
    bytes += buffer.length;
    const mimeValid =
      mediaType === 'image/gif'
        ? /^GIF8[79]a$/.test(buffer.subarray(0, 6).toString())
        : mediaType === 'application/pdf'
          ? buffer.subarray(0, 5).toString() === '%PDF-'
          : mediaType === 'image/png'
            ? buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
            : mediaType === 'image/jpeg'
              ? buffer[0] === 255 && buffer[1] === 216
              : buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP';
    requireThat(mimeValid && bytes <= MAX_BYTES, 400, 'Share up to 6 MB of supported files per notice.');
    return { mediaType, data: file.data };
  });
  requireThat(text || attachments.length, 400, 'Provide a message, screenshot or PDF.');
  const kind = ['school', 'work', 'event'].includes(body.kind) ? body.kind : null;
  const personId = body.personId ? id(body.personId) : null;
  const hint = kind || personId ? { ...(kind ? { kind } : {}), personId } : null;
  const provider = forwarded ? null : body.provider;
  requireThat(!provider || hostedProviders().includes(provider), 400, 'This hosted AI reader is unavailable.');
  let imageDescription;
  try {
    imageDescription = imageDescriptionFor({ images: attachments, imageDescription: forwarded ? '' : body.imageDescription });
  } catch (error) {
    throw new Problem(400, error.message);
  }
  const mailSender = typeof body.mailSender === 'string' ? body.mailSender.replace(/[\r\n]+/g, ' ').trim().slice(0,512) : '';
  return { text, ...(mailSender ? {mailSender} : {}), images: attachments, ...(imageDescription ? { imageDescription } : {}), ...(hint ? { hint } : {}), ...(provider ? { provider } : {}) };
}
export async function intake(
  h,
  { mode, uid, sender = '', verified = false, sentAt = null, key, content, subject = '' },
) {
  const { provider, ...sourceContent } = content;
  const inboxId = digest(
      mode + '|' + (mode === 'forward' ? sender + '|' + key : digest(JSON.stringify(sourceContent))),
    ),
    inbox = h.collection('inbox').doc(inboxId);
  const prior = await inbox.get();
  if (prior.exists && prior.get('status') !== 'failed')
    return { id: inboxId, status: prior.get('status'), duplicate: true };
  const house = await h.get();
  requireThat(house.exists && !house.get('deleting'), 404, 'Household unavailable.');
  const month = dayKey(new Date(), house.get('timezone')).slice(0, 7);
  const path = 'incoming/' + h.id + '/' + opaque();
  const file = getStorage().bucket().file(path);
  await file.save(JSON.stringify(content), {
    resumable: false,
    metadata: { contentType: 'application/json', cacheControl: 'no-store' },
  });
  let created = false;
  try {
    created = await db.runTransaction(async (tx) => {
      await membership(h, uid, 'write', tx);
      const meter = h.collection('usage').doc(month),
        job = h.collection('importJobs').doc(inboxId);
      const [old, usage] = await tx.getAll(inbox, meter);
      if (old.exists && old.get('status') !== 'failed') return false;
      if (!old.exists) {
        assertQuota(usage.get('count') || 0);
        tx.set(meter, { count: (usage.get('count') || 0) + 1 });
      } else
        requireThat(
          (old.get('retries') || 0) < 3,
          429,
          'This notice could not be processed. Share a clearer version.',
        );
      tx.set(inbox, {
        retries: old.exists ? (old.get('retries') || 0) + 1 : 0,
        status: 'queued',
        source: mode,
        sourceSentAt: sentAt,
        sourceHash: sender ? digest(sender) : null,
        subject: String(subject).slice(0, 160),
        createdAt: nowISO(),
        candidates: [],
      });
      tx.create(job, { mode, uid, sender, verified, sentAt, path, createdAt: nowISO() });
      return true;
    });
  } finally {
    if (!created) await file.delete({ ignoreNotFound: true });
  }
  return { id: inboxId, status: 'queued', duplicate: !created };
}
export async function rotateAlias(h, user) {
  const domain = forwardingDomain();
  requireThat(domain, 503, 'Forwarding domain is not configured.');
  const address = 'family+' + opaque(20).toLowerCase() + '@' + domain,
    ref = h.collection('privateAliases').doc(user.uid);
  await db.runTransaction(async (tx) => {
    await membership(h, user.uid, 'write', tx);
    const old = (await tx.get(ref)).data();
    if (old) {
      tx.delete(db.collection('aliases').doc(digest(old.address)));
      tx.delete(h.collection('verification').doc(user.uid));
    }
    tx.create(db.collection('aliases').doc(digest(address)), { householdId: h.id, uid: user.uid });
    tx.set(ref, { address, createdAt: nowISO() });
  });
  return { address };
}
export async function receiveMail(req, secret) {
  requireThat(
    signedBody(secret, req.get('X-Mail-Timestamp'), req.rawBody, req.get('X-Mail-Signature')),
    401,
    'Invalid relay authentication.',
  );
  const b = req.body,
    address = email(b.to),
    alias = (await db.collection('aliases').doc(digest(address)).get()).data();
  requireThat(alias, 404, 'Unknown forwarding address.');
  const h = family(alias.householdId);
  await membership(h, alias.uid);
  const sender = email(b.from),
    verified = b.authenticated === true;
  if (sender === 'forwarding-noreply@google.com') {
    requireThat(verified, 403, 'Unverified forwarding confirmation.');
    const code = String(b.text || '').match(
      /(?:confirmation code|verification code|code)\s*[:：]?\s*(\d{6,12})/i,
    )?.[1];
    const url = String(b.text || '').match(
      /https:\/\/mail-settings\.google\.com\/mail\/vf-[^\s<>"')]+/i,
    )?.[0];
    requireThat(code || url, 422, 'Forwarding verification could not be read.');
    await db.runTransaction(async tx => {
      await membership(h, alias.uid, 'write', tx);
      const current = await tx.get(h.collection('privateAliases').doc(alias.uid));
      requireThat(current.get('address') === address, 404, 'This forwarding address has been replaced.');
      tx.set(h.collection('verification').doc(alias.uid), { code: code || null, url: url || null, expiresAt: Date.now() + 86400000 });
    });
    return { verification: true };
  }
  const content = importContent(
    { mailSender: b.fromName ? b.fromName + ' <' + sender + '>' : sender, text: [b.subject && 'Subject: ' + b.subject, b.text].filter(Boolean).join('\n\n'), images: b.images },
    true,
  );
  const key = label(b.messageId || digest(JSON.stringify(content)), 512);
  const stamp =
    typeof b.sentAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(b.sentAt)
      ? Date.parse(b.sentAt)
      : NaN;
  const sentAt =
    Number.isFinite(stamp) && stamp <= Date.now() + 300000 ? new Date(stamp).toISOString() : null;
  return intake(h, {
    mode: 'forward',
    uid: alias.uid,
    sender,
    verified,
    sentAt,
    key,
    content,
    subject: b.subject,
  });
}
export async function extract(input, context, getCredentials) {
  if (process.env.FUNCTIONS_EMULATOR === 'true') {
    requireThat(
      process.env.GCLOUD_PROJECT?.startsWith('demo-'),
      422,
      'Local extraction is limited to the fictional demo project.',
    );
    const notice = input.text.trim().split('\n').at(-1);
    const original = 'Fixture: Autumn Cup, 2026-10-17 at 09:00, meet 08:30 at North Arena.';
    const first = 'Fixture: Winter Cup, 2026-12-17 at 09:00 at North Arena.';
    const moved = 'Fixture: Winter Cup moved from 2026-12-17 to 2026-12-18 at 10:00 at South Arena.';
    const stale = 'Fixture: Winter Cup, 2026-12-18 at 09:00 at Old Arena.';
    const group = 'Fixture: April Cup April 2 at 10:00 RSVP March 28, and April training April 3 at 18:00.';
    if (notice === group)
      return [
        {
          collection: 'events',
          certain: true,
          fields: { title: 'April Cup', start: '2027-04-02T10:00', rsvpBy: '2027-03-28' },
        },
        {
          collection: 'events',
          certain: true,
          fields: { title: 'April training', start: '2027-04-03T18:00', kind: 'training' },
        },
      ];
    if (notice === stale)
      return [
        {
          collection: 'events',
          certain: true,
          fields: {
            title: 'Winter Cup',
            start: '2026-12-18T09:00',
            place: 'Old Arena',
            status: 'confirmed',
            kind: 'tournament',
          },
        },
      ];
    requireThat(
      [original, first, moved].includes(notice),
      422,
      'This emulator accepts the documented fictional fixture messages only.',
    );
    if (notice === original)
      return [
        {
          collection: 'events',
          certain: true,
          fields: {
            title: 'Autumn Cup',
            start: '2026-10-17T09:00',
            meet: '08:30',
            place: 'North Arena',
            status: 'confirmed',
            kind: 'tournament',
          },
        },
      ];
    return [
      {
        collection: 'events',
        certain: true,
        previousDate: notice === moved ? '2026-12-17' : null,
        fields: {
          title: 'Winter Cup',
          start: notice === moved ? '2026-12-18T10:00' : '2026-12-17T09:00',
          place: notice === moved ? 'South Arena' : 'North Arena',
          status: 'confirmed',
          kind: 'tournament',
        },
      },
    ];
  }
  const provider = input.provider || hostedProviders()[0];
  const credentials = await getCredentials(provider);
  requireThat(credentials?.key || credentials?.bearerToken, 503, 'The selected AI reader is unavailable.');
  return extractForPeople({ provider, ...credentials, model: process.env[provider.toUpperCase() + '_MODEL'], input, context });
}
export async function processJob(h, key, getCredentials) {
  const jobRef = h.collection('importJobs').doc(key),
    inbox = h.collection('inbox').doc(key);
  const lease = opaque(12);
  const job = await db.runTransaction(async (tx) => {
    const [j, i] = await tx.getAll(jobRef, inbox);
    if (!j.exists || !i.exists || ['review', 'applied', 'ignored', 'failed'].includes(i.get('status')))
      return null;
    if (j.get('leaseUntil') > Date.now()) throw new Error('Import lease held');
    tx.update(jobRef, { lease, leaseUntil: Date.now() + 180000, attempts: (j.get('attempts') || 0) + 1 });
    tx.update(inbox, { status: 'processing' });
    return j.data();
  });
  if (!job) return;
  const file = getStorage().bucket().file(job.path);
  let finished = false;
  try {
    const [buf] = await file.download();
    const [people, clubs, house] = await Promise.all([documents(h.collection('people')), documents(h.collection('clubs')), h.get()]);
    requireThat(house.exists && !house.get('deleting'), 410, 'Household removed.');
    await membership(h, job.uid);
    const zone = house.get('timezone');
    const input = JSON.parse(buf.toString());
    const extracted = await extract(
      input,
      {
        people: people.map(({ id, name, kind }) => ({ id, name, kind })),
        timezone: zone,
        today: dayKey(new Date(job.sentAt || job.createdAt), zone),
      },
      getCredentials,
    );
    for (const [eventIndex, item] of extracted.slice().entries()) {
      if (item.collection !== 'events' || !item.fields?.rsvpBy) continue;
      const task = extracted.find(
        (c) =>
          c.collection === 'todos' &&
          c.eventIndex === eventIndex &&
          /rsvp|reply|respond/i.test(c.fields?.title || ''),
      );
      if (!task)
        extracted.push({
          collection: 'todos',
          certain: item.certain,
          eventIndex,
          fields: {
            title: 'RSVP · ' + item.fields.title,
            due: item.fields.rsvpBy,
            personIds: item.fields.personIds || [],
            ...(item.fields.rsvpUrl ? { url: item.fields.rsvpUrl, linkLabel: 'Answer the club' } : {}),
          },
        });
    }
    assignNoticeClubs(extracted, clubs, input.text, input.mailSender);
    requireThat(extracted.length <= 60, 422, 'Split this notice into smaller parts.');
    const tableNames = [...new Set(extracted.map((x) => x.collection))];
    requireThat(
      tableNames.every((c) => ['events', 'todos', 'timetable', 'routine', 'breaks'].includes(c)),
      422,
      'The notice returned an unknown record type.',
    );
    const tables = Object.fromEntries(
      await Promise.all(tableNames.map(async (k) => [k, await documents(h.collection(k))])),
    );
    const candidates = extracted.map((x, index) => {
      const fields = cleanFields(x.collection, x.fields, true),
        normalized = {
          collection: x.collection,
          previousDate: x.previousDate || null,
          eventIndex: x.collection === 'todos' && Number.isInteger(x.eventIndex) ? x.eventIndex : null,
          fields,
        };
      const choice = suggest(normalized, tables[x.collection]);
      let certain = x.certain === true && !((x.intent === 'cancel' || x.intent === 'update') && !choice.targetId);
      try {
        complete(x.collection, fields);
      } catch {
        certain = false;
      }
      if ((fields.personIds || []).some((p) => !people.some((r) => r.id === p))) certain = false;
      return { index, ...normalized, certain, ...choice, ...(!certain ? {
        suggestedAction: 'skip',
        warning: Object.hasOwn(reviewIssues, x.reviewIssue) ? reviewIssues[x.reviewIssue] : 'Check this suggestion against the source before adding it.',
      } : {}) };
    });
    for (const c of candidates) {
      if (c.eventIndex === null) continue;
      const event = candidates[c.eventIndex];
      if (event?.collection !== 'events') {
        c.eventIndex = null;
        c.certain = false;
        continue;
      }
      c.fields.eventId = event.targetId || 'i-' + key + '-' + event.index;
      if (/rsvp|reply|respond/i.test(c.fields.title || '')) {
        const linked = tables.todos.filter(
          (r) => r.eventId === c.fields.eventId && /rsvp|reply|respond/i.test(r.title || ''),
        );
        if (linked.length === 1) {
          const row = linked[0];
          c.targetId = row.id;
          c.suggestedAction = 'update';
          c.ambiguous = false;
          c.autoSafe = row.source !== 'manual';
          c.targetBase = Object.fromEntries(Object.keys(c.fields).map((k) => [k, row[k] ?? null]));
        } else if (linked.length > 1) c.ambiguous = true;
      }
    }
    if (job.mode === 'forward')
      for (const c of candidates) {
        const target = c.targetId && tables[c.collection].find((r) => r.id === c.targetId);
        if (!job.sentAt)
          c.warning = 'The original sent time could not be verified. Check this notice before saving.';
        else if (target && (!target.sourceSentAt || target.sourceSentAt >= job.sentAt))
          c.warning = 'This notice may predate the current schedule. Compare the changes before saving.';
        if (c.warning && target) {
          c.autoSafe = false;
          c.suggestedAction = 'skip';
        }
      }
    await db.runTransaction(async (tx) => {
      const [locked, source] = await tx.getAll(
        jobRef,
        h.collection('sources').doc(digest(job.sender || '-')),
      );
      requireThat(locked.get('lease') === lease, 409, 'Import processing resumed elsewhere.');
      await membership(h, job.uid, 'write', tx);
      // A repeated source within one notice also needs a caregiver to choose the target.
      const targets = candidates.map(
        (c) =>
          c.targetId ||
          JSON.stringify([c.collection, c.fields.title || c.fields.label, c.fields.start || c.fields.due]),
      );
      const auto =
        candidates.length > 0 &&
        job.mode === 'forward' &&
        job.verified &&
        job.sentAt &&
        source.get('trusted') === true &&
        candidates.every(
          (c) =>
            c.certain &&
            c.autoSafe &&
            !c.ambiguous &&
            (c.collection === 'events' || (c.collection === 'todos' && c.eventIndex !== null)) &&
            c.fields.status !== 'cancelled',
        ) &&
        new Set(targets).size === targets.length;
      let applied = false;
      if (auto) {
        const refs = candidates.map((c) =>
          h.collection(c.collection).doc(c.targetId || 'i-' + key + '-' + c.index),
        );
        const targets = await tx.getAll(...refs);
        const additions = candidates
          .map((c, i) =>
            !c.targetId
              ? {
                  i,
                  ref: h.collection('importMatches').doc(
                    digest(
                      JSON.stringify([
                        c.collection,
                        String(c.fields.title || '')
                          .trim()
                          .toLowerCase(),
                        String(c.fields.start || c.fields.due || '').slice(0, 10),
                        (c.fields.personIds || []).slice().sort(),
                      ]),
                    ),
                  ),
                }
              : null,
          )
          .filter(Boolean);
        const matches = additions.length ? await tx.getAll(...additions.map((x) => x.ref)) : [];
        const safe =
          matches.every((s) => !s.exists) &&
          targets.every((s, i) =>
            candidates[i].targetId
              ? s.exists &&
                s.get('source') !== 'manual' &&
                s.get('sourceHash') === digest(job.sender) &&
                !!s.get('sourceSentAt') &&
                job.sentAt > s.get('sourceSentAt') &&
                !s.get('hidden') &&
                !s.get('statusByHand') &&
                Object.entries(candidates[i].targetBase).every(
                  ([k, v]) => JSON.stringify(s.get(k) ?? null) === JSON.stringify(v),
                )
              : !s.exists,
          );
        if (safe) {
          additions.forEach(({ i, ref }) => tx.set(ref, { targetId: refs[i].id }));
          candidates.forEach((c, i) =>
            tx.set(
              refs[i],
              {
                ...c.fields,
                ...(c.collection === 'events' && possibleEvent(targets[i].data()) ? { wasPossible: true } : {}),
                ...(!targets[i].exists ? { source: 'forward' } : {}),
                sourceHash: digest(job.sender),
                sourceSentAt: job.sentAt,
                lastChange: { at: nowISO(), before: c.targetBase || {}, after: c.fields },
                revision: (targets[i].get('revision') || 0) + 1,
                updatedAt: nowISO(),
              },
              { merge: true },
            ),
          );
          applied = true;
        }
      }
      tx.update(inbox, {
        status: applied ? 'applied' : candidates.length ? 'review' : 'ignored',
        candidates,
        updatedAt: nowISO(),
      });
      tx.delete(jobRef);
    });
    finished = true;
  } catch (err) {
    const terminal = (err instanceof Problem && err.status < 500) || (job.attempts || 0) >= 2;
    await db.runTransaction(async (tx) => {
      if ((await tx.get(jobRef)).get('lease') !== lease) return;
      if (terminal) {
        tx.update(inbox, {
          status: 'failed',
          error: err instanceof Problem ? err.message : 'Extraction failed. Try sharing the notice again.',
          updatedAt: nowISO(),
        });
        tx.delete(jobRef);
      } else {
        tx.update(jobRef, { lease: null, leaseUntil: 0 });
        tx.update(inbox, { status: 'queued' });
      }
    });
    finished = terminal;
    if (!terminal) throw err;
  } finally {
    if (finished) await file.delete({ ignoreNotFound: true });
  }
}
export async function review(h, user, key, body) {
  const inbox = h.collection('inbox').doc(id(key)),
    decisions = body.decisions;
  requireThat(
    Array.isArray(decisions) && decisions.length <= 60 && decisions.length > 0,
    400,
    'Choose an action for each suggestion.',
  );
  return db.runTransaction(async (tx) => {
    await membership(h, user.uid, 'write', tx);
    const item = (await tx.get(inbox)).data();
    requireThat(item, 404, 'Import unavailable.');
    if (item.status === 'applied' || item.status === 'ignored')
      return { status: item.status, replayed: true };
    requireThat(
      item.status === 'review' &&
        decisions.length === item.candidates.length &&
        new Set(decisions.map((d) => d.index)).size === decisions.length,
      409,
      'Review the complete, current import.',
    );
    const plans = decisions
      .map((d) => {
        const c = item.candidates[d.index];
        requireThat(
          Number.isInteger(d.index) && c && ['add', 'update', 'skip'].includes(d.action),
          400,
          'Invalid review action.',
        );
        if (d.action === 'skip') return null;
        const ref = h
          .collection(c.collection)
          .doc(d.action === 'update' ? id(d.targetId || c.targetId) : 'i-' + key + '-' + d.index);
        const fields = cleanFields(c.collection, { ...c.fields, ...d.fields }, true);
        return { c, d, ref, fields };
      })
      .filter(Boolean);
    requireThat(
      new Set(plans.map((p) => p.ref.path)).size === plans.length,
      400,
      'Two suggestions target the same record.',
    );
    for (const plan of plans) {
      if (plan.c.eventIndex === null || plan.c.eventIndex === undefined) continue;
      const selected = plans.find((p) => p.c.index === plan.c.eventIndex);
      const eventId = selected?.ref.id || item.candidates[plan.c.eventIndex]?.targetId;
      requireThat(eventId, 400, 'Select the linked event or skip its task.');
      plan.fields.eventId = eventId;
    }
    const current = plans.length ? await tx.getAll(...plans.map((p) => p.ref)) : [];
    if (body.timetableReplacement) {
      const opts = body.timetableReplacement,
        person = id(opts.personId),
        kind = opts.kind || 'school';
      const selected = plans.filter((p) => p.c.collection === 'timetable');
      requireThat(
        selected.length &&
          selected.every(
            (p) =>
              (p.fields.person || p.fields.personId || p.fields.personIds?.[0]) === person &&
              p.fields.kind === kind,
          ),
        400,
        'Choose rows for a single timetable.',
      );
      requireThat(
        !opts.replaceWeekly || selected.some((p) => p.fields.day && !p.fields.date),
        400,
        'A dated import cannot replace the weekly timetable.',
      );
      const old = await tx.get(h.collection('timetable').where('person', '==', person));
      const dates = new Set(selected.map((p) => p.fields.date).filter(Boolean));
      const keep = new Set(selected.map((p) => p.ref.id));
      const obsolete = old.docs.filter(
        (r) =>
          !keep.has(r.id) &&
          r.get('kind') === kind &&
          (r.get('date') ? kind === 'work' && dates.has(r.get('date')) : opts.replaceWeekly),
      );
      requireThat(
        obsolete.length + plans.length < 480,
        400,
        'This timetable is too large to replace in one operation.',
      );
      obsolete.forEach((r) => tx.delete(r.ref));
      selected.forEach((p) => {
        p.fields.person = person;
      });
    }
    plans.forEach(({ c, d, ref, fields }, i) => {
      const old = current[i].data() || {};
      requireThat(d.action !== 'update' || current[i].exists, 409, 'The original record was removed.');
      const merged = mergePatch(
        old,
        fields,
        d.base || (d.targetId && d.targetId !== c.targetId ? null : c.targetBase),
      );
      complete(c.collection, merged);
      tx.set(
        ref,
        {
          ...fields,
          ...(c.collection === 'events' && possibleEvent(old) ? { wasPossible: true } : {}),
          ...(!current[i].exists ? { source: item.source } : {}),
          ...(item.source === 'forward'
            ? {
                sourceHash: item.sourceHash || null,
                sourceSentAt: [old.sourceSentAt || '', item.sourceSentAt || ''].sort().at(-1) || null,
              }
            : {}),
          lastChange: {
            at: nowISO(),
            before: Object.fromEntries(Object.keys(fields).map((k) => [k, old[k] ?? null])),
            after: fields,
          },
          updatedAt: nowISO(),
          revision: (old.revision || 0) + 1,
        },
        { merge: true },
      );
    });
    const status = plans.length ? 'applied' : 'ignored';
    tx.update(inbox, { status, updatedAt: nowISO(), reviewedBy: user.uid });
    return { status };
  });
}
