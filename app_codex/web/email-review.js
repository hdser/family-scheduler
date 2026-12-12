import { emailCopies, matchNoticeEvent, pairKey } from './notice-matches.js';
import { eligiblePair, keptSeparate, reviewDifference } from './mail-reconciliation.js';
import { readerFor } from './import-reader.js';
import { changeAction, isMailChange } from './mail-change.js';
import { parseClubNotice } from '../shared/club-notice.js';
import { schoolAudience } from '../shared/school-audience.js';
import { clubField, publicSenderTeam } from './club-symbols.js';
import { emailItemId, mailChangesSchedule, missingSessionDetails } from '../shared/mail-import.js';
import { canUseFamilyGmail } from './gmail-forwarding-ui.js';
import { cleanFields, complete } from '../shared/records.js';
import { familyMailQuery, isFamilyGmailAddress } from '../shared/gmail-approval.js';
import { dayKey } from '../shared/schedule.js';
import { calendarCategory, normalizeCalendarScopes } from './calendar.js';
import { H, btn, canEdit, dateLabel, displayTime, empty, external, field, hm, rowButton, who } from './ui.js';

export const canReadForwardedMail = s => canUseFamilyGmail(s) && s.gmailAvailable &&
  s.role === 'owner' && s.settings?.gmailForwarding?.status === 'connected';

function emptyForwardedMail(address, hasMatches, sources) {
  if (!isFamilyGmailAddress(address)) return empty('Reconnect Gmail to check your family address.', '', 'mail');
  const gmail = new URL('https://mail.google.com/mail/u/');
  gmail.searchParams.set('authuser', address.split('+')[0] + '@gmail.com');
  gmail.hash = 'search/' + encodeURIComponent('in:anywhere ' + familyMailQuery(address, sources));
  const guidance = sources.length ? 'Samdag checked for original notices from ' + sources.join(', ') + ' and mail sent to ' + address + '.' : 'Add a club or school sender in Gmail inbox to find its notices here.';
  const message = hasMatches
    ? empty('Matching emails were dismissed', 'You hid these notices for this session.', 'mail')
    : empty('No matching emails to review', guidance, 'mail');
  return message + external('Find notices in Gmail', gmail.href);
}

export function forwardedMailView(s, m) {
  if (!canReadForwardedMail(s)) return ['Review emails', empty('Connect your Gmail inbox first.')];
  if (m.weekScan) return weekScanView(s,m);
  const messages = m.messages || [];
  const list = messages.map(message => {
    const subject = message.subject || '(No subject)';
    const date = message.receivedAt ? new Date(message.receivedAt).toLocaleDateString(undefined, {
      timeZone: s.household.timezone, day: 'numeric', month: 'short', year: 'numeric',
    }) : '';
    const outcome = m.outcome?.(message.id);
    if (!outcome) return rowButton(subject, date, 'review-forwarded-mail', message.id);
    const detail = [outcome.label,date].filter(Boolean).join(' · ');
    if (outcome.action) return rowButton(subject,detail,outcome.action,outcome.id);
    return '<div class="link-row"><span><strong>' + H(subject) + '</strong><small>' + H(detail) + '</small></span></div>';
  }).join('');
  const sources = s.settings.gmailSources || [];
  return ['Review emails', list + (m.loading ? '<p role="status">Checking Gmail…</p>' :
    (m.error ? '<p class="error-line" role="alert">' + H(m.error) + '</p>' :
      (!messages.length && m.loaded && !m.nextPageToken ? emptyForwardedMail(s.settings.gmailForwarding.address, m.hasMatches, sources) : '')) +
    '<div class="actions">' + btn('Refresh', 'refresh-forwarded-mail') +
    (m.nextPageToken ? btn('Show more', 'more-forwarded-mail') : '') + '</div>')];
}

function weekScanView(s,m) {
  const title = 'Last 7 days', {checked=0,added=0,existing=0,noItems=0} = m.totals || {};
  const count = (n,one,many) => n + ' ' + (n === 1 ? one : many);
  if (m.loading) {
    const {stage='search',found=0,done=0,total,subject} = m.progress || {};
    const steps = {search:'Finding messages in Gmail',gmail:'Reading messages from Gmail',match:'Checking the family schedule',
      claude:'Waiting for Claude',openai:'Waiting for OpenAI',save:'Saving to the family schedule'};
    const label = total == null ? (found ? count(found,'message','messages') + ' found so far' : 'Looking back seven days') :
      done + ' of ' + count(total,'message','messages') + ' checked';
    return [title,'<section class="week-progress"><strong role="status">' + label + '</strong>' +
      '<progress aria-label="Seven-day email scan"' + (total ? ' max="' + total + '" value="' + done + '"' : '') + '></progress>' +
      '<p>' + H(steps[stage]) + '…</p>' + (subject ? '<span>' + H(subject) + '</span>' : '') +
      '<small>' + added + ' added · ' + existing + ' already scheduled · ' +
      (m.messages?.length || 0) + ' need review</small></section>'];
  }
  const heading = added ? 'Added ' + count(added,'calendar item','calendar items') :
    m.error ? 'Scan interrupted' : !checked ? 'No matching emails this week' : 'No new calendar items added';
  const processed = m.error && Number.isInteger(m.progress?.total)
    ? checked + ' of ' + count(m.progress.total,'email','emails') + ' processed'
    : count(checked,'email','emails') + ' checked';
  const summary = '<h3>' + heading + '</h3><p class="hint">' +
    [processed, existing && count(existing,'item','items') + ' already on the schedule',
      noItems && count(noItems,'email','emails') + ' with no schedule items',m.deviceOnly && 'On-device rules'].filter(Boolean).join(' · ') + '</p>';
  const preview = (m.addedPreview || []).map(item => H(item.title) + ' · ' +
    H(dateLabel(item.date,{month:'short',day:'numeric'})));
  if (added > preview.length) preview.push('And ' + (added - preview.length) + ' more on your schedule');
  const saved = preview.length ? '<ul>' + preview.map(line => '<li>' + line + '</li>').join('') + '</ul>' : '';
  const messages = m.messages || [];
  const review = messages.length ? '<section class="form-section"><h3>Needs review (' + messages.length + ')</h3>' +
    messages.map(mail => {
      const subject = mail.subject || '(No subject)';
      if (mail.reason === 'unreadable') {
        const original = new URL('https://mail.google.com/mail/u/');
        original.searchParams.set('authuser',s.settings.gmailForwarding.address.split('+')[0] + '@gmail.com');
        original.hash = 'all/' + encodeURIComponent(mail.id);
        return external(subject + ' · Read original in Gmail',original.href);
      }
      const reasons = {sender:'Confirm this sender’s notice',change:'Choose which event to update',
        otherDetails:'School activity on the calendar · review the remaining details',
        readerOmitted:'The AI reader missed a dated school announcement. Check the original notice.',
        reader:'Your AI reader could not process this notice'};
      const reason = reasons[mail.reason] || 'Check the schedule details';
      return rowButton(subject,reason,'review-forwarded-mail',mail.id);
    }).join('') + '</section>' :
    (checked && !m.error ? '<p>No notices need review.</p>' : '');
  const error = m.error ? '<p role="alert">Scan incomplete. ' + H(m.error) + '</p><div class="actions">' +
    (m.readerFailed ? btn('Open Import reader','import-reader') : '') +
    btn('Retry scan','gmail-week-retry',{disabled:!s.online}) +
    (m.readerFailed ? btn('Use on-device rules for this scan','gmail-week-device',{disabled:!s.online}) : '') + '</div>' : '';
  return [title,summary + saved + error + review];
}

export function emailCopiesView(s, eventId, date) {
  const status = s.mailComparisons || {};
  const reader = readerFor(s);
  const waiting = s.foregroundMail?.waitingForReader;
  const automatic = s.foregroundMail?.enabled && (reader.automatic || waiting);
  const pairs = emailCopies(s, undefined, date, true).filter(({copy,original}) =>
    (!eventId || copy.id === eventId || original?.occurrenceId === eventId) &&
    (status.classifications?.[pairKey({copy,original})] !== 'separate' || copy.hidden || keptSeparate(copy)));
  const message = waiting ? btn(waiting === 'anthropic' ? 'Connect Claude' : 'Connect OpenAI','import-reader',{cls:'button primary'}) :
    status.running ? '<p role="status">Your reader is matching invitations to the schedule…</p>' :
    status.error ? '<p role="status">' + H(status.error) + ' Samdag will retry.</p>' : '';
  return ['Matched invitations', message + (pairs.length ? pairs.map(({copy,original,unattributed}) => {
    const result = status.classifications?.[pairKey({copy,original})];
    const pending = !unattributed && automatic && eligiblePair({copy,original}) && !result;
    const label = copy.hidden ? 'Invitation saved with this activity' : keptSeparate(copy) ? 'Kept as a separate event' :
      pending ? (waiting ? 'Waiting for your reader' : 'Matching automatically') :
      reviewDifference({copy,original}) || (unattributed ? 'Both entries came from your calendar. Choose whether to keep them together.' : result === 'ambiguous' ? 'More than one scheduled activity could match.' :
        result === 'uncertain' ? 'The reader could not confirm these are the same activity.' : 'Possible match');
    return '<section class="form-section"><h3>' + H(original?.title || copy.title) + '</h3><p>' + H(label) + '</p><p>' +
      H([copy.title,dateLabel(copy.start,{month:'short',day:'numeric'}),[displayTime(copy.start),displayTime(copy.end)].filter(Boolean).join('–'),who(s,copy),copy.place].filter(Boolean).join(' · ')) +
      '</p>' + (original && !copy.hidden ? '<p>' + H([who(s,original),original.place,
        original.estimatedEnd ? '' : original.end && 'Ends ' + displayTime(original.end)].filter(Boolean).join(' · ')) + '</p>' : '') +
      (original ? rowButton('Open scheduled activity',original.title,'event',original.occurrenceId,'calendar',original.date) : '') +
      (original || copy.hidden ? btn(copy.hidden ? 'Show as separate event' : 'Keep one calendar entry','toggle-email-copy',
        {id:copy.id,value:copy.hidden ? 'show' : original.occurrenceId}) : '') + '</section>';
  }).join('') : empty('No matching invitations','Invitations that match an existing calendar slot will appear here.'))];
}

function itemDate(row) {
  return row.collection === 'todos' ? row.fields.due : row.fields.start;
}

async function reviewRows(candidates) {
  const rows = await Promise.all(candidates.map(async candidate => ({
    ...candidate, id: await emailItemId(candidate),
    selected: !candidate.intent && !candidate.needsReview.length && Boolean(itemDate(candidate)) &&
      !candidate.fields.optional && candidate.fields.status !== 'tentative',
  })));
  for (const row of rows.filter(candidate => candidate.relatedTitle)) {
    const related = rows.filter(event => {
      if (event.collection !== 'events') return false;
      const title = event.fields.title, year = event.fields.start?.slice(0, 4);
      return [title, title + ' ' + year].some(name =>
        name.localeCompare(row.relatedTitle, undefined, { sensitivity: 'base' }) === 0);
    });
    if (related.length === 1) row.relatedEventId = related[0].id;
  }
  return [...new Map(rows.map(row => [row.id, row])).values()];
}

const similarNotice = 'A similar event is already scheduled. Check the time and people before adding another.';

function markSaved(s, rows, text) {
  const singleEvent = rows.filter(row => row.collection === 'events').length === 1;
  for (const row of rows) {
    if (isMailChange(row)) continue;
    const match = row.collection === 'events' && !row.needsReview?.length && matchNoticeEvent(s,row);
    if (row.collection === 'events' && !row.needsReview?.length && !match) {
      const warning = match === null ? similarNotice : missingSessionDetails(row.fields, singleEvent ? text : row.source);
      if (warning) {
        row.selected = false;
        row.needsReview.push(warning);
      }
    }
    if (match || s[row.collection]?.some(record => record.id === row.id)) {
      if (match) {
        for (const task of rows) if (task.relatedEventId === row.id) task.relatedEventId = match.occurrenceId;
        row.id = match.occurrenceId;
      }
      row.saved = true;
      row.selected = false;
    }
  }
}

export async function openImageReview(s, entry, texts, files, open) {
  const household = s.household.id, user = s.user?.uid;
  const timezone = s.household.timezone;
  const places = [...new Set([...(s.events || []), ...(s.routine || [])].map(record => record.place).filter(Boolean))];
  const context = { today: dayKey(s.now || new Date(), timezone), people: s.people, clubs:s.clubs, places, timezone };
  const perImage = texts.map(text => parseClubNotice(text, context));
  const rows = await reviewRows(perImage.flat());
  markSaved(s, rows, texts.join('\n'));
  if (!rows.length) throw Error('No calendar item found. Try a closer crop of the notice, or tap Enter details myself.');
  if (s.household?.id === household && s.user?.uid === user && canEdit(s))
    open({ name: 'email-review', imageReview: true, sourceImages: files, shareId: entry.shareId,
      household, user, rows, unreadImages: perImage.filter(items => !items.length).length });
}

export async function openEmailReview(s, entry, text, open) {
  if (entry.forwardedId && !canReadForwardedMail(s)) throw Error('Open Gmail inbox as the connected household owner.');
  if (!canEdit(s)) throw Error('A household editor can add events from email.');
  const original = text.trim();
  if (!original) throw Error('Paste the email or open an email file first.');
  if (original.length > 200000) throw Error('This message is too long. Open the latest message in the email thread and try again.');
  const household = s.household.id, user = s.user?.uid;
  if (!entry.forwardedId) entry.text = original;
  if (entry.emailReview?.text !== original) {
    const timezone = s.household.timezone;
    const publicTeam = await publicSenderTeam(original,entry.sender);
    const candidates = parseClubNotice(original, { today: dayKey(entry.receivedAt || s.now || new Date(), timezone), people: s.people, clubs:s.clubs, sender:entry.sender, publicTeam, timezone });
    if (mailChangesSchedule(original) && candidates.filter(row => row.collection === 'events').length === 1 && s.events?.length) {
      const row = candidates.find(row => row.collection === 'events');
      if (!schoolAudience(original,s.people,s.clubs) || mailChangesSchedule(row.source) || row.fields.status === 'cancelled')
        row.intent = row.fields.status === 'cancelled' ? 'cancel' : 'update';
    }
    const rows = await reviewRows(candidates);
    if (s.household?.id !== household || s.user?.uid !== user) return;
    entry.emailReview = { name: 'email-review', household, user, rows,
      ...(entry.forwardedId ? { forwardedId: entry.forwardedId } : { text: original, shareId: entry.shareId }) };
  }
  markSaved(s, entry.emailReview.rows, original);
  open(entry.emailReview);
}

function summary(row) {
  const { fields } = row, start = itemDate(row), end = fields.end;
  if (!start) return [row.collection === 'todos' ? 'Due date unclear' : 'Date unclear',
    [displayTime(row.startTime), displayTime(row.endTime)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ');
  const dateAndTime = stamp => [dateLabel(stamp, { day: 'numeric', month: 'short', year: 'numeric' }), displayTime(stamp)].filter(Boolean).join(' · ');
  const when = dateAndTime(start);
  if (!end || end === start) return when;
  const finish = start.slice(0, 10) === end.slice(0, 10) ? displayTime(end) : dateAndTime(end);
  return finish ? when + ' – ' + finish : when;
}

function reviewRow(row, i, s) {
  const action = changeAction(row,i);
  if (action) return '<section class="email-item"><h3>' + H(row.fields.title) + '</h3>' + (row.saved ? '<p>Updated</p>' : action) + '</section>';
  const { fields, selected, saved } = row, task = row.collection === 'todos';
  const start = itemDate(row) || '', end = fields.end || '';
  const input = (label, key, type, value) => field(label, key + '-' + i, { type, value });
  const recipients = fields.personIds || [];
  const options = row.dateOptions || [];
  const dateChoice = !saved && options.length ? '<label class="field">Choose a date<select data-email-date-choice>' +
    '<option value="">Select a date</option>' + options.map(date =>
      '<option value="' + H(date) + '"' + (date === start.slice(0, 10) ? ' selected' : '') + '>' +
      H(dateLabel(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })) + '</option>').join('') +
    '</select></label>' : '';
  const people = s.people.length ? '<fieldset class="people-field"><legend>Who</legend>' +
    s.people.map(person => '<label class="check-row"><input type="checkbox" name="people-' + i +
      '" value="' + H(person.id) + '"' + (recipients.includes(person.id) ? ' checked' : '') + '>' + H(person.name) + '</label>').join('') + '</fieldset>' : '';
  return '<section class="email-item" data-index="' + i + '"><label class="email-choice">' +
    '<input type="checkbox" name="pick-' + i + '"' + (selected ? ' checked' : '') + (saved ? ' disabled' : '') + '>' +
    '<span><small>' + (task ? 'To-do' : 'Event') + (saved ? ' · Already added' : '') + '</small><strong data-email-title>' + H(fields.title) +
    '</strong><span data-email-when>' + H(summary(row)) + '</span>' +
    '<span data-email-meta>' + H(itemMeta(s, row)) + '</span></span></label>' +
    (saved ? '' : (row.needsReview.length ? '<p class="email-check">' + H(row.needsReview.join(' ')) + '</p>' : '') + dateChoice +
      '<section class="form-section"><h3>Edit details</h3><div class="email-fields">' +
      input('Title', 'title', 'text', fields.title) +
      (task ? input('Due date', 'date', 'date', start.slice(0, 10)) + input('Due time', 'start', 'time', row.startTime || hm(start)) :
        '<div class="form-grid">' + input('Date', 'date', 'date', start.slice(0, 10)) +
        input('Last date', 'through', 'date', end.slice(0, 10) !== start.slice(0, 10) ? end.slice(0, 10) : '') + '</div>' +
        '<div class="form-grid">' + input('Start time', 'start', 'time', row.startTime || hm(start)) + input('End time', 'end', 'time', row.endTime || hm(end)) + '</div>' +
        input('Place', 'place', 'text', fields.place || '') +
        (fields.meet ? input('Meeting time', 'meet', 'time', fields.meet) : '') +
        (fields.rsvpUrl ? input('Club reply link', 'rsvp', 'url', fields.rsvpUrl) : '')) +
      (s.clubs?.length ? clubField(s,fields.club,'club-' + i) : '') + people + (row.source ? '<blockquote>' + H(row.source) + '</blockquote>' : '') + '</div></section>') + '</section>';
}

export function emailReviewView(s, m) {
  if (m.forwardedId && (!canReadForwardedMail(s) || !m.rows))
    return ['Review email', btn('Back to forwarded emails', 'back')];
  const hide = m.forwardedId ? btn('Hide for this session', 'hide-forwarded-mail', { cls: 'text-button' }) : '';
  if (!m.rows.length) return ['Review email', '<h3>No schedule items found</h3>' +
    '<p>Samdag couldn’t identify an event or deadline in this message.</p>' + btn('Back to email', 'back') + hide];
  return [m.imageReview ? 'Review image' : 'Review email', '<form data-form="email-selection"><p>Choose what to add to your household schedule.</p>' +
    (m.unreadImages ? '<p class="hint">Images with no recognized calendar items: ' + m.unreadImages + '.</p>' : '') +
    m.rows.map((row, i) => reviewRow(row, i, s)).join('') +
    (m.rows.some(row => !row.saved && !isMailChange(row)) ? '<div class="form-footer"><button class="button primary" type="submit"' +
    (m.rows.some(row => row.selected && !row.saved) ? '' : ' disabled') + '>Add selected</button></div>' : '') + '</form>' + hide];
}

function readRow(item, row) {
  if (!item.hasAttribute('data-index')) return;
  const i = item.dataset.index;
  const val = key => item.querySelector('[name="' + key + '-' + i + '"]')?.value.trim() || '';
  row.selected = item.querySelector('[name="pick-' + i + '"]').checked;
  if (row.saved) return;
  row.fields.title = val('title');
  if (item.querySelector('[name="club-' + i + '"]')) {
    if (val('club')) row.fields.club = val('club'); else delete row.fields.club;
  }
  row.fields.personIds = [...item.querySelectorAll('[name="people-' + i + '"]:checked')].map(input => input.value);
  const date = val('date'), time = val('start');
  row.startTime = time;
  row.endTime = val('end');
  const start = date && date + (time ? 'T' + time : '');
  if (row.collection === 'todos') row.fields.due = start;
  else {
    row.fields.start = start;
    row.fields.place = val('place');
    if (row.fields.meet !== undefined) row.fields.meet = val('meet');
    if (row.fields.rsvpUrl !== undefined) row.fields.rsvpUrl = val('rsvp');
    const last = val('through'), endTime = val('end');
    row.fields.end = date && (last || endTime) ? (last || date) + (endTime ? 'T' + endTime : '') : null;
  }
}

function itemMeta(s, { fields }) {
  return [fields.personIds?.length ? who(s, fields) : '', fields.place,
    fields.meet && 'Meet ' + displayTime(fields.meet), fields.optional && 'Optional',
    fields.status === 'tentative' && 'Possible'].filter(Boolean).join(' · ');
}

export function updateEmailSelection(s, form, m, target) {
  const item = target.closest('.email-item[data-index]');
  if (!item) return;
  const row = m.rows[Number(item.dataset.index)];
  if (target.hasAttribute('data-email-date-choice') && target.value) {
    item.querySelector('[name="date-' + item.dataset.index + '"]').value = target.value;
    item.querySelector('[name="pick-' + item.dataset.index + '"]').checked = true;
  }
  readRow(item, row);
  item.querySelector('[data-email-title]').textContent = row.fields.title;
  item.querySelector('[data-email-when]').textContent = summary(row);
  item.querySelector('[data-email-meta]').textContent = itemMeta(s, row);
  form.querySelector('[type=submit]').disabled = !m.rows.some(value => value.selected && !value.saved);
}

export async function saveEmailSelection({ s, m, u, store, form, open, close, notify }) {
  const inHousehold = () => s.household?.id === m.household && s.user?.uid === m.user && canEdit(s) &&
    (!m.forwardedId || canReadForwardedMail(s));
  if (!inHousehold()) throw Error('Open the email again in the household where you want to save it.');
  const chosen = [];
  for (const item of form.querySelectorAll('.email-item[data-index]')) {
    const i = Number(item.dataset.index), row = m.rows[i];
    readRow(item, row);
    if (row.saved || !row.selected) continue;
    const value = name => form.elements[name + '-' + i]?.value;
    try {
      if (!row.fields.title) throw Error('Enter a title.');
      if (!itemDate(row)) throw Error('Choose a date.');
      if (value('end') && !value('start')) throw Error('Choose a start time or clear the end time.');
      if (value('start') && value('through') && !value('end'))
        throw Error('Choose an end time for the last date, or clear the start time for an all-day event.');
      const fields = complete(row.collection, cleanFields(row.collection, row.fields, true));
      const match = row.collection === 'events' && matchNoticeEvent(s,{...row,fields});
      chosen.push({ row, fields, item, i, id:match?.occurrenceId || row.id, exists:Boolean(match) });
    } catch (error) {
      item.querySelector('input[name="' + (!row.fields.title ? 'title' : 'date') + '-' + i + '"]').focus();
      throw Error((row.fields.title ? row.fields.title + ' — ' : '') + error.message);
    }
  }
  if (!chosen.length) throw Error('Choose at least one event or to-do.');
  // Save an event before any deadline that links to it, including on a partial retry.
  chosen.sort((a, b) => Number(a.row.collection === 'todos') - Number(b.row.collection === 'todos'));
  const included = new Map(m.rows.filter(row => row.saved).map(row => [row.id,row.id]));
  for (const entry of chosen) {
    included.set(entry.row.id,entry.id);
    included.set(entry.id,entry.id);
  }
  if (m.forwardedId) {
    await store.saveForwardedMail(m.forwardedId, chosen.map(({ row, fields, i, id, exists }) => ({
      id, exists, index: i, collection: row.collection,
      fields: included.has(row.relatedEventId) ? { ...fields, eventId: included.get(row.relatedEventId) } : fields,
    })), !m.rows.some(row => !row.saved && isMailChange(row)));
    if (!inHousehold()) return;
    m.rows = null;
  } else for (const { row, fields, item, i, id, exists } of chosen) {
    if (!inHousehold()) throw Error('The active household changed.');
    if (included.has(row.relatedEventId)) fields.eventId = included.get(row.relatedEventId);
    if (!exists) await store.addEmailItem(row.collection, id, fields);
    if (id !== row.id) {
      for (const task of m.rows) if (task.relatedEventId === row.id) task.relatedEventId = id;
      row.id = id;
    }
    row.saved = true;
    row.selected = false;
    item.outerHTML = reviewRow(row, i, s);
  }
  if (!inHousehold()) return;
  if (m.shareId) await store.removeDraft(m.shareId);
  const first = chosen[0];
  const people = first.fields.personIds || [];
  if (u.person !== 'all' && people.length && !people.includes(u.person)) u.person = people[0];
  if (first.row.collection === 'events') {
    u.view = 'calendar'; u.period = 'day'; u.date = first.fields.start.slice(0, 10);
    const category = calendarCategory({ ...first.fields, collection: 'events' }, new Map(s.clubs.map(club => [club.id, club])));
    if (u.calendarScopes?.length && !u.calendarScopes.includes(category))
      u.calendarScopes = normalizeCalendarScopes([...u.calendarScopes, category]);
  } else {
    u.view = 'tasks'; u.todoView = 'open';
    if (!people.length) u.person = 'all';
  }
  if (chosen.length === 1) open({ name: first.row.collection === 'events' ? 'event' : 'task', id: first.id }, true);
  else close();
  const added = chosen.filter(entry => !entry.exists).length;
  notify(added === 0 ? 'Already on the schedule.' : added === 1 ? 'Added to your household schedule.' : 'Added ' + added + ' items to your household schedule.');
}
