import { eventsNamedInDescription, matchNoticeEvent, nearbyMailEvents, schoolTimetableForNotice } from './notice-matches.js';
import { schoolAudience } from '../shared/school-audience.js';
import { changeAction, changeSheet, isMailChange } from './mail-change.js';
import { assignNoticeClubs, mentionedClubs } from '../shared/club-notice.js';
import { clubField, publicSenderTeam } from './club-symbols.js';
import { aiModels, aiNames, extractForPeople, reviewIssues, testClaudeAccess } from '../shared/ai-extract.js';
import { cleanFields, complete } from '../shared/records.js';
import { dayKey } from '../shared/schedule.js';
import { emailItemId, missingSessionDetails } from '../shared/mail-import.js';
import { H, btn, canEdit, displayDateTime, external, field, options, selectField, submit } from './ui.js';

let session;
const personalModels = {
  anthropic: [[aiModels.anthropic, 'Claude Haiku 5.5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
    ['claude-opus-5-5', 'Claude Opus 5.5']],
  openai: [[aiModels.openai, 'GPT-4.1 mini'], ['gpt-4.1', 'GPT-4.1']],
};

function modelFields(provider, chosen) {
  const presets = personalModels[provider];
  const custom = !presets.some(([id]) => id === chosen);
  return selectField('Model', 'modelChoice', options([...presets, ['custom', 'Enter another model ID']], custom ? 'custom' : chosen)) +
    '<div data-custom-model' + (custom ? '' : ' hidden') + '>' +
    field('Model ID', 'customModel', { value: custom ? chosen : '', required: custom,
      attrs: 'autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="128"' }) +
    '<small class="hint">Use an ID from your account that supports images and tool use.</small></div>';
}
const preferenceKey = 'kinday-reader-session';
function forgetPreference() {
  try { globalThis.sessionStorage?.removeItem(preferenceKey); } catch { /* Storage is optional. */ }
}
export function clearReader() {
  if (session) forgetPreference();
  session = undefined;
}
export function readerFor(s) {
  if (!session && s.household) {
    try {
      const preference = JSON.parse(globalThis.sessionStorage?.getItem(preferenceKey) || 'null');
      if (preference?.household === s.household.id && preference.user === s.user?.uid &&
          preference.mode === 'personal' && Object.hasOwn(aiNames,preference.provider)) {
        const {household,user,provider,model,automatic} = preference;
        session = {mode:'personal', household,user,provider,model,automatic,needsKey:true};
      }
    } catch { /* Browser storage can be disabled. */ }
  }
  const providers = hostedReaders(s);
  if (session && session.household === s.household?.id && session.user === s.user?.uid &&
      (session.mode !== 'hosted' || providers.includes(session.provider))) return session;
  return providers.length ? {mode:'hosted', provider:providers[0]} : {mode:'rules'};
}
export function hostedReaders(s) {
  return s.mode === 'firebase' && canEdit(s) && !s.privateFamily && (!s.spark || s.settings?.fundedImports === true)
    ? (s.settings?.aiProviders || []).filter((p) => Object.hasOwn(aiNames, p))
    : [];
}
export function readerLabel(s) {
  const { mode, provider, model, needsKey } = readerFor(s);
  return mode === 'rules'
    ? 'On-device rules'
    : mode === 'hosted' ? (provider === 'anthropic' ? 'Claude' : aiNames[provider]) + ' · paid by Samdag' :
      (personalModels[provider].find(([id]) => id === model)?.[1] || model) + (needsKey ? ' · enter key' : ' · personal key');
}
export function readerButton(s) {
  return s.deviceOnly && !s.personalAi
    ? '<small class="hint">Read on this device.</small>'
    : btn('Reader · ' + readerLabel(s), 'import-reader', { cls: 'text-button' }) +
      (readerFor(s).mode === 'hosted' ? '<p class="hint">Submitting an AI import sends the selected content and relevant family details through Samdag to ' +
        H(aiNames[readerFor(s).provider]) + ' for review.</p>' : '');
}
export function readerOptionsView(s, m) {
  const current = readerFor(s);
  const choice = m.choice || (current.mode === 'rules' ? 'rules' : current.mode + '-' + current.provider);
  const choices = [['rules', 'On-device rules · no key']];
  if (!s.deviceOnly || s.personalAi) {
    for (const p of hostedReaders(s)) choices.push(['hosted-' + p, aiNames[p] + ' · paid by Samdag']);
    for (const p of Object.keys(aiNames)) choices.push(['personal-' + p, aiNames[p] + ' · my API key']);
  }
  const [mode, provider] = choice.split('-');
  const same = mode === current.mode && provider === current.provider;
  const providerName = provider === 'anthropic' ? 'Claude' : aiNames[provider];
  const usesGmail = mode === 'personal' && s.gmailAvailable && s.role === 'owner';
  const setupGmail = usesGmail && s.spark && !s.deviceOnly && m.fromSettings && !s.foregroundMail?.enabled;
  const automatic = (same && current.automatic) || m.resumeProvider === provider;
  const privacy = mode === 'rules'
    ? '<p class="reader-hint">Reads English and Swedish text and screenshots on this device.</p>'
    : '<p class="reader-disclosure">' + (mode === 'hosted' ? 'Samdag sends' : 'Your device sends') +
      ' the selected content to ' + H(provider === 'anthropic' ? 'Anthropic' : providerName) +
      ', including the sender’s name and address, subject and message body. First names, profile types, the date and time zone help identify events. Relevant club memberships and matching calendar entries help identify the participant and activity. ' +
      '<a href="/privacy#ai" target="_blank" rel="noopener noreferrer">Privacy notice</a></p>';
  return [
    'Import reader',
    '<form data-form="reader-settings"' + (setupGmail ? ' data-setup-gmail' : '') + '>' +
      (s.settings?.fundedReaderUnavailable ? '<p role="status">Samdag could not check household AI access. Reopen the app to try again.</p>' : '') +
      selectField('Read emails, descriptions and images with', 'reader', options(choices, choice)) +
      (mode === 'personal' ? '<div class="reader-credentials">' +
        modelFields(provider, same ? current.model : aiModels[provider]) +
        field(aiNames[provider] + ' API key', 'apiKey', {
          type:'password', required:!same || current.needsKey,
          attrs:'autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="512"',
        }) + '<p class="reader-hint">' +
        (same && !current.needsKey ? (current.remembered ? 'Saved on this device. ' : 'Available for this session. ') + 'Leave blank to use the current key. ' : '') +
        'Your provider bills your account.</p>' +
        (provider === 'anthropic' ? btn('Test Claude access','test-claude-access') +
          '<small class="field-note">Runs a small billable test with sample text.</small><span class="field-note" data-claude-test role="status"></span>' : '') +
        (s.canRememberReader ? '<label class="check-row"><input type="checkbox" name="rememberKey"' +
          (same && current.remembered ? ' checked' : '') + '><span>Remember API key on this device</span></label>' +
          '<small class="field-note">Saves an encrypted key for this family in this browser on this site. Anyone who opens this family here can use it. If unchecked, reloading or closing Samdag clears the key.</small>' +
          (same && current.remembered ? btn('Forget saved key','forget-reader-key',{cls:'text-button mail-remove'}) : '') :
          '<small class="field-note">This key lasts for this session.</small>') + '</div>' : '') +
      (usesGmail ? '<label class="reader-mail"><span><strong>Use ' + H(providerName) + ' for Gmail checks</strong>' +
        '<small>Read approved notices and match saved invitations to the family schedule while Samdag is open.</small></span>' +
        '<input type="checkbox" name="automatic"' + (automatic ? ' checked' : '') + '></label>' : '') +
      (mode === 'hosted' ? '<p class="reader-hint">' + H(s.settings?.aiModels?.[provider] || aiModels[provider]) +
        ' · Samdag pays for up to 40 imports per family per month.</p>' : '') +
      privacy + '<div class="form-footer">' +
      submit(setupGmail && automatic ? 'Save and open email checks' : 'Use this reader') + '</div></form>',
  ];
}
export async function checkClaudeForm(s,form) {
  const {reader,modelChoice,customModel,apiKey} = form.elements;
  const model = modelChoice.value === 'custom' ? customModel.value.trim() : modelChoice.value;
  const selection = readerSelection(s,reader.value,apiKey.value.trim(),false,model);
  if (selection.mode !== 'personal' || selection.provider !== 'anthropic') return;
  const result = form.querySelector('[data-claude-test]');
  const button = form.querySelector('[data-action="test-claude-access"]');
  const control = new AbortController();
  const cancel = () => control.abort();
  form.addEventListener('input',cancel);
  button.disabled = true;
  result.textContent = 'Testing ' + model + '…';
  try {
    await testClaudeAccess(selection,fetch,control.signal);
    result.textContent = 'Claude accepted the key and completed a test with ' + model + '.';
  } catch (error) {
    result.textContent = control.signal.aborted ? '' : error.message;
  } finally {
    form.removeEventListener('input',cancel);
    button.disabled = false;
  }
}
export function readerSelection(s, choice, key, automatic, model) {
  if (!canEdit(s) || !s.household) throw Error('Open a family with editing access.');
  const [mode, provider] = choice.split('-');
  if (mode === 'rules') return {mode, household:s.household.id, user:s.user?.uid};
  if (
    !Object.hasOwn(aiModels, provider) ||
    !['personal', 'hosted'].includes(mode) ||
    (s.deviceOnly && !s.personalAi) ||
    (mode === 'hosted' && !hostedReaders(s).includes(provider))
  )
    throw Error('Choose an available reader.');
  if (mode === 'personal' && !key && readerFor(s).provider === provider) key = readerFor(s).key;
  if (mode === 'personal' && (!key || key.length > 512 || /\s/.test(key)))
    throw Error('Enter your provider API key.');
  if (mode === 'personal') {
    model = (model ?? aiModels[provider]).trim();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,127}$/.test(model)) throw Error('Enter a valid model ID from your provider.');
  }
  return {
    mode,
    provider,
    household: s.household.id,
    user: s.user?.uid,
    ...(mode === 'personal' ? { key, model, automatic: Boolean(automatic) } : {}),
  };
}
export function activateReader(choice) {
  session = choice;
  if (choice.mode === 'personal') {
    // Only non-secret preferences belong in sessionStorage.
    const {mode,provider,model,household,user,automatic} = session;
    try { globalThis.sessionStorage?.setItem(preferenceKey,JSON.stringify({mode,provider,model,household,user,automatic})); } catch {}
  } else forgetPreference();
}

export function selectReader(s, choice, key, automatic, model) {
  activateReader(readerSelection(s,choice,key,automatic,model));
}
export function lockRememberedReader() {
  if (session?.remembered) {
    const {key, remembered, ...preferences} = session;
    activateReader({...preferences,needsKey:true});
  }
}

const fieldSpecs = {
  events: [
    ['title', 'Event name'],
    ['start', 'Start date and time'],
    ['end', 'End date and time'],
    ['meet', 'Meeting time', 'time'],
    ['place', 'Place'],
    ['notes', 'Notes'],
    ['rsvpBy', 'Reply deadline'],
    ['registrationOpens','Registration opens'],
    ['rsvpUrl', 'Reply link', 'url'],
  ],
  todos: [
    ['title', 'To-do'],
    ['due', 'Due date and time'],
    ['detail', 'Details'],
    ['url', 'Action link', 'url'],
  ],
  timetable: [
    ['label', 'Lesson or shift'],
    ['kind', 'Type'],
    ['date', 'One-off date', 'date'],
    ['day', 'Weekly day (Monday = 1)', 'number'],
    ['from', 'First date', 'date'],
    ['to', 'Last date', 'date'],
    ['start', 'Start', 'time'],
    ['end', 'End', 'time'],
    ['place', 'Place'],
    ['note', 'Notes'],
  ],
  routine: [
    ['label', 'Activity'],
    ['day', 'Weekly day (Monday = 1)', 'number'],
    ['from', 'First date', 'date'],
    ['to', 'Last date', 'date'],
    ['start', 'Start', 'time'],
    ['end', 'End', 'time'],
    ['place', 'Place'],
    ['note', 'Notes'],
  ],
  breaks: [
    ['label', 'Holiday'],
    ['from', 'First date', 'date'],
    ['to', 'Last date', 'date'],
    ['note', 'Notes'],
  ],
};
const types = {
  events: 'Event',
  todos: 'To-do',
  timetable: 'Timetable slot',
  routine: 'Weekly activity',
  breaks: 'School holiday',
};

export async function personalRows(s, input, reference, request, sender, signal) {
  return extractRows(s, input, reference, sender, (reader, source, context) =>
    extractForPeople({provider:reader.provider, key:reader.key, model:reader.model, personal:true,
      input:source, context, request, signal}), 'personal');
}
async function extractRows(s, input, reference, sender, extract, mode) {
  const reader = readerFor(s);
  const household = s.household?.id, user = s.user?.uid;
  if (reader.mode !== mode || !canEdit(s)) throw Error('Choose an available AI reader first.');
  if (reader.needsKey) throw Error('Open Import reader and enter your API key to resume.');
  const context = {
    today: dayKey(reference || s.now || new Date(), s.household.timezone),
    timezone: s.household.timezone,
    people: s.people.map(({id,name,kind}) => ({id,name:name.trim().split(/\s+/)[0],kind})),
    clubs: mentionedClubs(s.clubs,input.text || input.imageDescription || '',sender)
      .map(({name,team,personIds,kids}) => ({name,team,personIds:personIds?.length ? personIds : kids})),
  };
  if (input.text && (sender || /^(?:Subject|Ämne|Sent to|Skickat till):/imu.test(input.text))) {
    context.scheduled = nearbyMailEvents(s,input.text,context.today,sender);
    context.schoolAudience = schoolAudience(input.text,s.people,s.clubs);
    context.schoolTimetable = schoolTimetableForNotice(s,input.text,context.today,context.schoolAudience);
  } else if (input.text) context.scheduled = eventsNamedInDescription(s,input.text);
  const candidates = await extract(reader, sender ? {...input,mailSender:sender} : input, context);
  const current = readerFor(s);
  if (s.household?.id !== household || s.user?.uid !== user || !canEdit(s) || current.mode !== mode ||
      current.provider !== reader.provider || (mode === 'personal' && current !== reader))
    throw Error('The active reader or family changed. Reopen this import.');
  const rows = await Promise.all(
    candidates.map(async (candidate) => {
      const { collection, fields: values } = candidate;
      const fields = {},
        warnings = [];
      for (const [k, v] of Object.entries(values)) {
        try {
          Object.assign(fields, cleanFields(collection, { [k]: v }, true));
        } catch {
          warnings.push('Check the ' + k + ' field.');
        }
      }
      if (candidate.unresolvedPerson) warnings.push('Choose the person for this item.');
      if (candidate.unclearHours) warnings.push('Choose whether the event runs continuously or for the same hours each day.');
      if (!candidate.certain) warnings.push(Object.hasOwn(reviewIssues, candidate.reviewIssue)
        ? reviewIssues[candidate.reviewIssue] : 'Check this item against the original.');
      if (candidate.previousDate || fields.status === 'cancelled')
        warnings.push('This looks like a change. Open the existing event to update it.');
      try {
        complete(collection, fields);
      } catch (e) {
        warnings.push(e.message);
      }
      // A stable source identity survives edits in review and duplicate deliveries.
      const id = ['events', 'todos'].includes(collection)
        ? await emailItemId({ collection, fields })
        : await emailItemId({
            collection,
            fields: {
              title: fields.label,
              start: [fields.day, fields.date, fields.from, fields.to, fields.start].join('|'),
              end: fields.end,
              personIds: values.personIds,
              place: fields.place,
            },
          });
      return {
        collection,
        fields,
        id,
        warnings,
        selected: !warnings.length,
        eventIndex: candidate.eventIndex,
        intent: candidate.intent,
        unclearHours:candidate.unclearHours,
        previousDate: candidate.previousDate,
        changeParticipants: candidate.changeParticipants,
        unresolvedPerson: candidate.unresolvedPerson,
        wholeHousehold: candidate.wholeHousehold === true,
        matchedId: candidate.matchedId,
        sharedClubMeeting: candidate.sharedClubMeeting === true,
        issuingClub: typeof candidate.issuingClub === 'string' ? candidate.issuingClub.slice(0,120) : '',
      };
    }),
  );
  const text = input.text || input.imageDescription || '';
  assignNoticeClubs(rows,s.clubs,text,sender,await publicSenderTeam(text,sender));
  for (const row of rows) {
    if (row.collection !== 'events' || isMailChange(row) || row.wholeHousehold || row.fields.personIds?.length) continue;
    if (!row.fields.club && !row.issuingClub && !row.unresolvedPerson && !row.warnings.includes(reviewIssues.person)) continue;
    row.needsAudience = true;
    row.selected = false;
    if (!row.warnings.includes(reviewIssues.person)) row.warnings.push(reviewIssues.person);
  }
  return rows;
}

export async function readWithAi({ s, store, m, open }, input) {
  const reader = readerFor(s);
  const household = s.household?.id, user = s.user?.uid;
  const active = () => household === s.household?.id && user === s.user?.uid && canEdit(s) &&
    reader.mode === readerFor(s).mode && reader.provider === readerFor(s).provider;
  if (!canEdit(s)) throw Error('Open this import with family editing access.');
  if (reader.needsKey) { open({name:'import-reader'}); return; }
  if (s.online === false) throw Error('Reconnect to use the AI reader. Your input is still here.');
  if (reader.mode === 'hosted' && !s.spark) {
    const result = await store.action('submitImport', { ...input, ...(m.sender ? { mailSender: m.sender } : {}), provider: reader.provider });
    if (!active()) return;
    if (m.shareId) await store.removeDraft(m.shareId);
    if (active()) open({ name: 'review', id: result.id || result.inboxId });
    return;
  }
  const rows = reader.mode === 'hosted'
    ? await extractRows(s,input,m.receivedAt,m.sender,(choice,source,context) =>
        store.action('fundedImport',{input:{...source,provider:choice.provider},context}), 'hosted')
    : await personalRows(s, input, m.receivedAt, undefined, m.sender);
  if (!active()) return;
  for (const row of rows) {
    if (isMailChange(row)) continue;
    if (row.collection === 'events') {
      const match = matchNoticeEvent(s,row);
      if (match && !row.warnings.length && (!row.fields.status || row.fields.status === 'confirmed')) {
        row.saved = true;
        row.id = match.occurrenceId;
        row.existing = match;
      } else if (match === null) {
        row.selected = false;
        if (row.matchedId && s.events?.some(e => e.id === row.matchedId && !e.hidden)) {
          row.intent = 'update';
        } else row.warnings.push('This notice overlaps a calendar entry with different details. Check it before adding.');
      } else if (!match && (m.forwardedId || m.sender || /^(?:Subject|Ämne):/imu.test(input.text || ''))) {
        const warning = missingSessionDetails(row.fields, rows.filter(item => item.collection === 'events').length === 1 ? input.text : '');
        if (warning) {
          row.warnings.push(warning);
          row.selected = false;
        }
      }
    } else if (s[row.collection]?.some(record => record.id === row.id)) row.saved = true;
  }
  const review = {
    name: 'ai-review',
    household: s.household.id,
    user: s.user?.uid,
    rows,
    provider: reader.provider,
    shareId: m.shareId,
    forwardedId: m.forwardedId,
  };
  open(!m.forwardedId && rows.length === 1 && isMailChange(rows[0]) ? changeSheet(s,review,rows[0]) : review);
}

function rowInputs(s, row, i) {
  const f = row.fields;
  const dates =
    row.collection === 'events' ? ['start', 'end', 'rsvpBy','registrationOpens'] : row.collection === 'todos' ? ['due'] : [];
  return (
    fieldSpecs[row.collection]
      .map(([key, title, type]) => {
        const name = 'field-' + i + '-' + key;
        if (dates.includes(key)) {
          const wall = f[key] || '',
            label = title.replace(' date and time', '');
          return (
            '<div class="form-grid">' +
            field(label + ' date', name, { type: 'date', value: wall.slice(0, 10) }) +
            field(label + ' time', name + '-time', { type: 'time', value: wall.slice(11, 16) }) +
            '</div>'
          );
        }
        return field(title, name, {
          type: type || 'text',
          value: f[key] ?? '',
          attrs: type === 'number' ? 'min="1" max="7"' : '',
        });
      })
      .join('') +
    (row.collection === 'events' && f.start?.includes('T') && f.end?.slice(0,10) > f.start.slice(0,10)
      ? selectField('Hours across these dates','pattern-' + i,options([['','Choose the hours'],['daily','Same hours each day'],['continuous','One continuous event']],
        row.unclearHours ? '' : f.dailyHours ? 'daily' : 'continuous')) : '') +
    (['events','routine','todos'].includes(row.collection) && s.clubs?.length ? clubField(s,f.club,'club-' + i) : '') +
    '<fieldset class="people-field"><legend>Who</legend>' +
    s.people
      .map(
        (p) =>
          '<label class="check-row"><input type="checkbox" name="who-' +
          i +
          '" value="' +
          H(p.id) +
          '"' +
          (f.personIds?.includes(p.id) ? ' checked' : '') +
          '>' +
          H(p.name) +
          '</label>',
      )
      .join('') +
    (row.needsAudience ? '<label class="check-row"><input type="checkbox" name="household-' + i + '">Everyone in the household</label>' : '') +
    '</fieldset>'
  );
}
export function aiReviewView(s, m) {
  const title = 'Review ' + (aiNames[m.provider] || 'AI') + ' suggestions';
  if (!m.rows?.length)
    return [
      title,
      '<p>The reader found no schedule items in this notice.</p>' +
        btn('Back to import', 'back'),
    ];
  if (m.household !== s.household?.id || m.user !== s.user?.uid || !canEdit(s))
    return [title, '<p>Reopen this import in its family.</p>'];
  return [
    title,
    '<form data-form="ai-selection">' + (m.rows.some(row => !row.saved && !isMailChange(row)) ? '<p>Choose the items to add to your family calendar.</p>' : '') +
      m.rows
        .map((row, i) => {
          const f = row.fields;
          if (row.existing) {
            const event = row.existing;
            const when = displayDateTime(event.start) + (event.estimatedEnd || event.allDay ? '' : ' – ' + displayDateTime(event.end));
            return '<section class="email-item"><small>Already on your schedule</small><h3>' + H(event.title) + '</h3><p>' +
              H([when,event.place].filter(Boolean).join(' · ')) + '</p>' + btn('View scheduled event','event',{id:row.id,value:event.date}) +
              (f.rsvpUrl && f.rsvpUrl !== event.rsvpUrl ? external('Answer club',f.rsvpUrl) : '') + '</section>';
          }
          const action = changeAction(row,i);
          if (action) return '<section class="email-item"><h3>' + H(f.title || 'Event change') + '</h3>' +
            (row.saved ? '<p>Updated</p>' : action) + '</section>';
          const weekly = f.day && ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][f.day];
          const when = f.dailyHours ? [f.start.slice(0,10), f.end.slice(0,10)].map(displayDateTime).join(' – ') + ' · ' +
            displayDateTime(f.start.slice(11)) + '–' + displayDateTime(f.end.slice(11)) + ' each day' :
            [weekly, f.date || f.from, f.start || f.due, f.end, f.to]
            .filter(Boolean)
            .map(displayDateTime)
            .join(' · ');
          const who = s.people
            .filter((p) => f.personIds?.includes(p.id))
            .map((p) => p.name)
            .join(', ');
          return (
            '<section class="email-item"><label class="email-choice"><input type="checkbox" name="pick-' +
            i +
            '"' +
            (row.saved ? ' disabled' : row.selected ? ' checked' : '') +
            '><span><small>' +
            types[row.collection] +
            (row.saved ? ' · Already added' : '') +
            '</small><strong>' +
            H(f.title || f.label || 'Untitled item') +
            '</strong><span>' +
            H(when + (f.dailyHours ? ' · Same hours each day' : '')) +
            '</span><span>' +
            H([who, f.place].filter(Boolean).join(' · ')) +
            '</span></span></label>' +
            (row.saved
              ? ''
              : row.warnings.map((w) => '<p class="hint">' + H(w) + '</p>').join('') +
                '<section class="review-edits"><h3>Edit details</h3>' +
                rowInputs(s, row, i) +
                '</section>') +
            '</section>'
          );
        })
        .join('') +
      '<div class="form-footer">' +
      (m.rows.some(row => !row.saved && !isMailChange(row)) ? submit('Add selected') : '') +
      '</div></form>',
  ];
}
export async function saveAiReview({ s, m, store, close, notify }, data) {
  const active = () => m.household === s.household?.id && m.user === s.user?.uid && canEdit(s);
  if (!active()) throw Error('Reopen the import in the correct household.');
  const chosen = [];
  for (const [i, row] of m.rows.entries()) {
    if (row.saved || isMailChange(row) || !data.has('pick-' + i)) continue;
    const f = { ...row.fields };
    for (const [key, , type] of fieldSpecs[row.collection]) {
      const value = String(data.get('field-' + i + '-' + key) || '').trim();
      const time = data.get('field-' + i + '-' + key + '-time');
      if (time && !value) throw Error('Choose a date for the selected time.');
      if (value) f[key] = time ? value + 'T' + time : type === 'number' ? Number(value) : value;
      else delete f[key];
    }
    if (data.has('pattern-' + i)) {
      if (!data.get('pattern-' + i)) throw Error('Choose how the hours apply across these dates.');
      if (data.get('pattern-' + i) === 'daily') f.dailyHours = true;
      else delete f.dailyHours;
    }
    if (data.has('club-' + i)) {
      const club = data.get('club-' + i);
      if (s.clubs.some(c => c.id === club)) f.club = club; else delete f.club;
    }
    f.personIds = data.getAll('who-' + i).filter((id) => s.people.some((p) => p.id === id));
    if (row.needsAudience && (Boolean(f.personIds.length) === data.has('household-' + i)))
      throw Error('Choose the people for this event or select Everyone in the household.');
    if (row.collection === 'breaks') f.who = f.personIds;
    if (row.collection === 'timetable') {
      if (f.personIds.length !== 1) throw Error('Choose one person for each lesson or shift.');
      f.person = f.personIds[0];
    }
    const candidate = {...row, fields:complete(row.collection, cleanFields(row.collection, f, true))};
    if (row.collection === 'events') {
      const match = matchNoticeEvent(s,candidate);
      if (match) {
        candidate.id = match.occurrenceId;
        candidate.exists = true;
      }
    }
    chosen.push({...candidate,index:i});
  }
  if (!chosen.length) throw Error('Select at least one item.');
  for (const row of chosen) {
    const event = chosen.find(r => r.index === row.eventIndex) || m.rows[row.eventIndex];
    if (
      row.collection === 'todos' &&
      event?.collection === 'events' &&
      (event.saved || chosen.some((r) => r.id === event.id))
    )
      row.fields.eventId = event.id;
  }
  if (m.forwardedId) await store.saveForwardedMail(m.forwardedId, chosen, !m.rows.some(r => !r.saved && isMailChange(r)));
  else
    for (const row of chosen) {
      if (!active()) throw Error('The family changed before the import finished.');
      if (!row.exists) await store.addEmailItem(row.collection, row.id, row.fields);
    }
  if (!active()) return;
  if (m.shareId) await store.removeDraft(m.shareId);
  close();
  const count = chosen.filter(row => !row.exists).length;
  notify(!count ? 'Already on the schedule.' : count === 1 ? 'Item added to the calendar.' : count + ' items added.');
}
