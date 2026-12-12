import { endingEdit } from '../shared/series-endings.js';
import { publicSenderTeam } from './club-symbols.js';
import { clearReader, personalRows, readerFor, readerSelection } from './import-reader.js';
import { mailReconciliation } from './mail-reconciliation.js';
import { deviceReader } from './reader-device.js';
import { canEdit } from './ui.js';
import { foregroundMail } from './foreground-mail.js';
import { calendarConnection } from './calendar-connection.js';
import { addNotification, enableHistory, historyKey, notificationHistory } from './notification-history.js';
import { updateTracker } from './schedule-updates.js';
import { countMailResult, googleReport, mailExample, mailReport, newMailCounts } from './sync-reports.js';
import { schedulingText } from '../shared/email-events.js';
import { conflictsWithSchoolAnnouncement, missingSchoolAnnouncements, planGmailRows, schoolAnnouncements } from './forwarded-updates.js';
import { matchNoticeEvent } from './notice-matches.js';
import { ReaderRequestError } from '../shared/ai-extract.js';
import { agenda, dayKey } from '../shared/schedule.js';
import { gmailSession, loadGmailConsent } from './gmail-session.js';
import { familyMetadata, initialPrivateRows, importPrivateSchedule, migrationMatches, privateData, privateLink, privateRecord, readPrivateLink, scheduleForMigration } from './private-agenda.js';
import { deviceFamily, forgetTrustedFamily, hasDeviceFamily, logoStorageKey, readDeviceLogoPack, readTrustedFamily, saveTrustedFamily, updateDeviceLogoPack } from './private-device.js';
import { keepDeviceStorage, prepareOfflineLaunch } from './offline-install.js';
import { runtime } from './firebase-config.js';
import { clearLocal, localGet, localSet, localDelete, updateLocal, ownedDraft, saveDraft, listDrafts } from './local.js';
import { readEmailFile } from './email-file.js';
import { readDemo, updateDemo, demoJSON, demoKey, demoImport, applyDemoReview } from './demo.js';
import { editBase, reviewedEdit } from './edits.js';
import { applyScheduleRecords, importCounts, scheduleChunkSize, validateScheduleRecords } from '../shared/schedule-persistence.js';
import { resetBatchSize } from '../shared/schedule-reset.js';
import { updateGmailSources, validGmailSource } from '../shared/gmail-approval.js';
import { demoResetTargets, matchingResetTargets, privateResetTargets, resetDemo, resetPrivateBatch, resetReview } from './schedule-reset.js';
const collections = [
  'people',
  'events',
  'routine',
  'todos',
  'timetable',
  'breaks',
  'clubs',
  'teamSymbols',
  'inbox',
  'members',
];
const empty = () => Object.fromEntries(collections.map((k) => [k, []]));
const gmail = gmailSession(runtime.gmailClientId, address => {
  if (state.privateFamily)
    return remote.people.some(person => person.forwardingEmail === address);
  return remote.members.some(member => ['owner', 'adult'].includes(member.role) && member.email?.toLowerCase() === address);
}, rejected => mailChecks?.accessChanged(rejected).catch(error => {
  if (error.name !== 'AbortError') errorNotice(Error('Could not update the saved Gmail connection on this device.'));
}));
let privateSession = null, privateUid = '', stopAuth, privateSnapshot = 0, privateOnline = false, rememberedAccess;
let accountScheduleLoaded = false;
const state = {
  privateFamily: false, localFamily: false, deviceFamilyAvailable: false, deviceOnly: Boolean(runtime.localOnly), personalAi: Boolean(runtime.personalAi),
  gmailSyncAvailable: Boolean(runtime.spark && runtime.gmailSyncDeployment),
  gmailAvailable: Boolean(runtime.spark && runtime.gmailClientId),
  googleCalendarAvailable: Boolean(runtime.gmailClientId && !runtime.localOnly),
  ...empty(),
  canConnect: Boolean(runtime.firebase),
  spark: Boolean(runtime.spark || runtime.localOnly),
  mode: runtime.firebase || runtime.localOnly ? 'firebase' : 'demo',
  user: null,
  googleLinkEmail: null,
  accountClosing: false,
  deletingAccount: false,
  teamSymbolsReady: false,
  household: null,
  households: [],
  role: null,
  settings: {},
  pending: [],
  conflicts: [],
  online: navigator.onLine,
  loading: true,
};
let remote = empty(),
  cloud,
  scope = null,
  epoch = 0,
  stops = [],
  stopUser,
  draining = false;
const listeners = new Set();
let readerMemberVerified = false;
const savedReader = deviceReader(state, error => {
  if (error) return errorNotice(error);
  reconciler.select();
  if (state.foregroundMail?.waitingForReader && readerFor(state).key) mailChecks?.resume();
  for (const callback of listeners) callback(state);
});
const mailboxPreferences = state.gmailAvailable ? new BroadcastChannel('kinday-account-mail') : null;
if (mailboxPreferences) mailboxPreferences.onmessage = ({data}) => {
  if (data === scope) void restoreAccountMail(scope).catch(errorNotice);
};
async function restoreAccountMail(householdScope) {
  const saved = await localGet('gmail-account:' + householdScope);
  if (!saved || scope !== householdScope || state.privateFamily || state.role !== 'owner') return;
  if (saved.address) {
    gmail.restore(saved);
    gmail.setSources(saved.sources || []);
  } else gmail.clear();
  state.settings.gmailForwarding = gmail.settings;
  state.settings.gmailSources = gmail.sources;
  notify();
}
async function saveAccountMail(change) {
  const current = scope, address = gmail.settings?.address;
  await updateLocal('gmail-account:' + current, saved => {
    if (scope !== current || state.privateFamily || state.role !== 'owner' || gmail.settings?.address !== address)
      throw Error('Open the connected family mailbox again.');
    return {data:change(saved)};
  });
  mailboxPreferences.postMessage(current);
  await restoreAccountMail(current);
}
const encode = encodeURIComponent;
let alertScope = '';
const calendarSync = state.googleCalendarAvailable && calendarConnection({
  clientId:runtime.gmailClientId,
  visible:() => state.online && !document.hidden,
  async readAgenda() {
    if (!scope || state.mode !== 'firebase' || state.role !== 'owner' || !state.household || !state.online || state.pending.length)
      throw Error('Open the household as owner and let pending edits finish before syncing.');
    const household = state.household.id;
    return state.privateFamily ? privateData(await privateSession.getRows(), household) :
      cloud.exportAgenda(household, ['people','events','routine','timetable','breaks']);
  },
  changed(status) { state.googleCalendar = status; for (const fn of listeners) fn(state); },
  completed(results,incomplete) { reportScheduleUpdate(googleReport(results,incomplete),false); },
});
const notificationTab = crypto.randomUUID();
const historyTabs = new BroadcastChannel('kinday-notifications');
let savedHistory = '', historyQueue = Promise.resolve();
const renderUpdates = () => { for (const fn of listeners) fn(state); };

function loadNotifications(batch, initialize = false) {
  const key = savedHistory, generation = epoch, householdScope = scope;
  const active = () => key === savedHistory && generation === epoch && Boolean(state.localFamily || trusted());
  const work = async () => {
    if (!active()) return;
    if (initialize) await enableHistory(key,householdScope,active);
    const rows = await notificationHistory(key,batch,active);
    if (!active() || !rows) return;
    state.recentUpdates = rows;
    renderUpdates();
    if (batch) historyTabs.postMessage(key);
  };
  historyQueue = historyQueue.then(work).catch(() => {
    // When browser storage is unavailable, the open session can still show its alerts.
    if (batch && active()) {
      state.recentUpdates = addNotification(state.recentUpdates || [],batch);
      renderUpdates();
    }
  });
}
function selectNotificationHistory(activeScope) {
  const persistent = activeScope && state.mode === 'firebase' && (state.localFamily || trusted());
  const key = persistent ? historyKey(activeScope + (state.privateFamily ? ':' + state.user.uid : '')) : '';
  if (key === savedHistory) return;
  savedHistory = key;
  if (key) loadNotifications(null,true);
}
historyTabs.onmessage = ({data}) => { if (data === savedHistory && savedHistory) loadNotifications(); };
function receiveNotification(batch) {
  if (savedHistory) loadNotifications(batch);
  else {
    state.recentUpdates = addNotification(state.recentUpdates || [],batch);
    renderUpdates();
  }
}
navigator.serviceWorker?.addEventListener('message', ({data}) => {
  if (data?.type === 'received-reminder' && scope && data.scope === scope && state.household && state.role)
    receiveNotification(data.batch);
});
function reportScheduleUpdate(batch, alert = true) {
  if (!scope || !state.household || !state.role || state.accountClosing || state.deletingAccount) return;
  batch.id = crypto.randomUUID();
  batch.source = notificationTab;
  receiveNotification(batch);
  if (alert && state.updateAlerts && globalThis.Notification?.permission === 'granted' && navigator.serviceWorker) {
    const current = scope;
    void navigator.serviceWorker.getRegistration().then(registration => {
      if (registration?.active && scope === current && state.updateAlerts)
        registration.active.postMessage({type:'schedule-update',id:batch.id,scope:current,
          title:batch.count === 1 ? batch.lines[0].title : batch.count + ' schedule updates',
          body:batch.lines.slice(0,3).map(line => batch.count === 1 ? line.detail : [line.title,line.detail].filter(Boolean).join(' · ')).join('\n'),
        });
    }).catch(() => {});
  }
}
const changes = updateTracker(reportScheduleUpdate);
const responseChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('kinday-local-responses') : null;
if (responseChannel) responseChannel.onmessage = ({data}) => {
  if (scope && data.scope === scope) changes.response(data.token,data.answer);
};

async function writeWithQuietResponse(group,id,fields,creating,write) {
  const personField = group === 'events' && Object.keys(fields).find(key => key.startsWith('attendBy.'));
  const answer = personField ? {group,id,person:personField.slice('attendBy.'.length),value:fields[personField]} :
    group === 'todos' && typeof fields.done === 'boolean' ? {group,id,value:fields.done} : null;
  if (creating || !answer) return write();
  const token = crypto.randomUUID(), householdScope = scope;
  function announce(value) {
    if (scope === householdScope) changes.response(token,value);
    responseChannel?.postMessage({scope:householdScope,token,answer:value});
  }
  announce(answer);
  try { return await write(); }
  catch (error) { announce(null); throw error; }
}

async function planGmailNotice(message,active,stage,signal,deviceOnly) {
  if (message.needsReview) return {reason:message.reviewReason};
  const context = {today:dayKey(message.receivedAt,state.household.timezone),timezone:state.household.timezone,
    people:state.people,sender:message.sender};
  const text = schedulingText('Subject: ' + message.subject + '\nDate: ' + context.today + '\n\n' + message.text, context);
  if (!text) return {rows:[]};
  const evidence = schoolAnnouncements(text,context,state);
  const previous = gmail.outcome(message.id)?.items;
  if (previous?.length && evidence.every(row => matchNoticeEvent(state,row)) && previous.every(({collection,id}) => {
    if (state[collection].some(item => item.id === id)) return true;
    const occurrence = collection === 'events' && /^[rs]:.+:(\d{4}-\d{2}-\d{2})$/.exec(id);
    return occurrence && agenda(state,occurrence[1],occurrence[1]).some(item => item.occurrenceId === id);
  })) return {alreadyProcessed:previous.length};
  context.publicTeam = await publicSenderTeam(text,message.sender);
  if (!active()) return {};
  if ((!deviceOnly && await waitingForMailReader()) || !active()) return {reason:'reader'};
  let proposed;
  const reader = readerFor(state);
  if (!deviceOnly && reader.mode === 'personal' && reader.automatic) {
    stage?.(reader.provider === 'anthropic' ? 'claude' : 'openai');
    // Both the scheduled check and the weekly scan verify sender approval before extraction.
    try {
      proposed = await personalRows(state,{text},message.receivedAt,undefined,message.sender,signal);
      if (!active()) return {};
      const missing = missingSchoolAnnouncements(evidence,proposed);
      if (missing.length) {
        const checkSchoolStarts = missing.map(item => item.fields.start);
        const second = await personalRows(state,{text,checkSchoolStarts},message.receivedAt,undefined,message.sender,signal);
        if (missing.some(source => second.some(row => conflictsWithSchoolAnnouncement(source,row))))
          return {reason:'details',readerUsed:(reader.provider === 'anthropic' ? 'Claude' : 'OpenAI') + ' (' + reader.model + ')'};
        // Keep the first reading and its linked tasks. Add only independent missing events.
        for (const row of second) {
          if (missing.some(item => !missingSchoolAnnouncements([item],[row]).length)) proposed.push(row);
        }
      }
    } catch (error) {
      signal?.throwIfAborted();
      if (!active()) return {};
      if (error instanceof ReaderRequestError) throw error;
      throw new ReaderRequestError('The selected AI reader could not finish this email. Check Import reader and try again.');
    }
  }
  const plan = await planGmailRows(text,context,state,proposed,evidence);
  const readerUsed = proposed ? (reader.provider === 'anthropic' ? 'Claude' : 'OpenAI') + ' (' + reader.model + ')' : 'On-device rules';
  return {...plan,readerUsed};
}
async function applyGmailNotice(message, authorized, onAdded, stage, signal, deviceOnly = false) {
  const generation = epoch, address = gmail.settings?.address;
  const active = () => authorized() && epoch === generation && Boolean(address) &&
    gmail.settings?.address === address && state.role === 'owner';
  if (!active()) return;
  stage?.('match');
  const {rows,reason,readerUsed,alreadyProcessed} = await planGmailNotice(message,active,stage,signal,deviceOnly);
  if (!active()) return;
  if (alreadyProcessed) return {existing:alreadyProcessed,unchanged:1};
  if (!rows) return {review:1,reason,readerUsed,examples:['Review · ' + (message.subject || '(No subject)').slice(0,160)]};
  if (!rows.length) return {noItems:1,readerUsed,examples:['No schedule item found · ' + (message.subject || '(No subject)').slice(0,160)]};
  stage?.('save');
  let added = 0;
  const examples = [];
  for (const row of rows) {
    if (!active()) return;
    if (row.exists || state[row.collection].some(item => item.id === row.id)) {
      if (examples.length < 4) examples.push(mailExample('Already scheduled',row.fields.title,row.fields.start || row.fields.due));
      continue;
    }
    try {
      await live('records/' + row.collection + '/' + row.id, {fields:row.fields,base:{},revision:0,create:true,
        idempotencyKey:idOf()}, 'POST');
    } catch (error) {
      if (error.status === 409) continue;
      throw error;
    }
    added++;
    if (examples.length < 4) examples.push(mailExample('Added',row.fields.title,row.fields.start || row.fields.due));
    if (active()) onAdded?.(row.fields.title, row.fields.start || row.fields.due);
  }
  if (!active()) return;
  if (!reason && !deviceOnly) gmail.markApplied(message.id, added ? 'Added to schedule' : 'Already on the schedule', rows);
  if (reason && examples.length < 4) examples.push('Review · ' + (message.subject || '(No subject)').slice(0,160));
  return {added, existing:rows.length - added, unchanged:added ? 0 : 1, examples, readerUsed, ...(reason ? {review:1,reason} : {})};
}
async function waitingForMailReader() {
  await savedReader.ready;
  const expected = await localGet('gmail-reader:' + scope);
  const reader = readerFor(state);
  if (reader.automatic && reader.needsKey) return reader.provider;
  return expected && !(reader.automatic && reader.key && reader.provider === expected) ? expected : '';
}
const mailChecks = state.gmailAvailable ? foregroundMail({
  gmail, online:() => state.online, visible:() => document.visibilityState === 'visible',
  changed(status) {
    state.foregroundMail = status;
    reconciler.select();
    if (status.reconnect && state.online && !document.hidden) void loadGmailConsent().catch(() => {});
    for (const callback of listeners) callback(state);
  },
  waitingForReader:waitingForMailReader,
  completed(batch,examples) {
    reportScheduleUpdate(mailReport('Gmail check',batch,examples),Boolean(batch.review));
  },
  failed(detail) {
    reportScheduleUpdate({at:Date.now(),count:1,lines:[{title:'Gmail check interrupted',detail}]});
  },
  receive:applyGmailNotice,
}) : null;
function mailCheckScope() {
  const address = gmail.settings?.address;
  if (!scope || !address || !state.gmailAvailable || state.mode !== 'firebase' || state.role !== 'owner' ||
      state.deletingAccount || state.accountClosing || (state.privateFamily ? !privateSession : !accountScheduleLoaded)) return '';
  // The tag binds this opt-in to a mailbox without storing the email address a second time.
  return 'gmail-check:' + scope + ':' + address.split('+')[1].split('@')[0];
}
const reconciler = mailReconciliation({
  state,
  session() {
    const reader = readerFor(state);
    if (!mailCheckScope() || !state.foregroundMail?.enabled || !state.online || document.hidden || rememberedAccess ||
        state.pending.length || (state.privateFamily ? !privateOnline : !readerMemberVerified) ||
        reader.mode !== 'personal' || !reader.automatic || !reader.key) return;
    return {scope, reader};
  },
  load: key => localGet('mail-comparisons:' + key),
  save: (key,decisions,active,currentPairs) => updateLocal('mail-comparisons:' + key, history => {
    if (!active()) throw Error('The active reader changed.');
    return {data:Object.fromEntries(Object.entries({...history,...decisions}).filter(([hash]) => currentPairs.has(hash)))};
  }),
  archive({copy,original}) {
    return live('records/events/' + encode(copy.id),{revision:copy.revision || 0,create:false,
      fields:{hidden:true,mailDuplicateOf:original.occurrenceId},base:{hidden:copy.hidden ?? null,mailDuplicateOf:copy.mailDuplicateOf ?? null},
      idempotencyKey:idOf()},'POST');
  },
  changed(status) {
    if (JSON.stringify(state.mailComparisons) === JSON.stringify(status)) return;
    state.mailComparisons = status;
    for (const callback of listeners) callback(state);
  },
});
const notify = () => {
  state.showingSavedCalendar = Boolean(rememberedAccess);
  savedReader.select(canEdit(state) && !state.accountClosing && !state.deletingAccount &&
    (!state.deviceOnly || state.personalAi) && (state.privateFamily ? Boolean(privateSession) : readerMemberVerified));
  calendarSync && calendarSync.select(state.role === 'owner' && state.household && !state.showingSavedCalendar &&
    !state.accountClosing && !state.deletingAccount ? scope : '');
  const active = state.household && state.role ? scope : '';
  selectNotificationHistory(active);
  if (active !== alertScope) {
    alertScope = active; state.updateAlerts = false;
    if (active) void localGet('update-alerts:' + active).then(value => {
      if (alertScope === active && value) { state.updateAlerts = true; for (const fn of listeners) fn(state); }
    }).catch(() => {});
  }
  mailChecks?.select(mailCheckScope(), state.user?.uid || '', gmail.settings?.address || '');
  reconciler.select();
  for (const callback of listeners) callback(state);
};
const idOf = () => crypto.randomUUID();
function patchFields(row, fields) {
  const out = structuredClone(row || {});
  for (const [path, v] of Object.entries(fields)) {
    const parts = path.split('.');
    if (parts.some((k) => !k || ['__proto__', 'constructor', 'prototype'].includes(k)))
      throw Error('Invalid field.');
    let target = out;
    for (const k of parts.slice(0, -1)) {
      if (!target[k] || typeof target[k] !== 'object') target[k] = {};
      target = target[k];
    }
    target[parts.at(-1)] = v;
  }
  return out;
}
function applyPending(data, p) {
  const rows = data[p.collection] || [];
  const row = rows.find((x) => x.id === p.recordId);
  const next = patchFields(row, p.fields);
  next.id = p.recordId;
  data[p.collection] = row ? rows.map((r) => (r.id === row.id ? next : r)) : [...rows, next];
}
function project() {
  for (const key of collections) state[key] = remote[key] || [];
  for (const p of state.pending) applyPending(state, p);
  notify();
}
const cacheKey = () => (scope ? 'household:' + scope : null);
function trusted() {
  return Boolean(scope && localStorage.getItem('ts-trust:' + scope) === 'yes');
}
function snapshot() {
  if (!trusted()) return Promise.resolve();
  if (state.privateFamily) {
    const access = privateSession?.access || rememberedAccess;
    if (state.localFamily || !access || !state.household) return Promise.resolve();
    const version = ++privateSnapshot, session = privateSession;
    return saveTrustedFamily({ access, uid: privateUid || state.user.uid, role: state.role, remote,
      household: state.household, settings: state.settings, pending: state.pending, conflicts: state.conflicts },
      () => version === privateSnapshot && privateSession === session && trusted());
  }
  return localSet(cacheKey(), {
    remote,
    household: state.household,
    role: state.role,
    settings: state.settings,
    pending: state.pending,
    conflicts: state.conflicts,
  });
}
function unsubscribe() {
  for (const stop of stops) stop();
  stops = [];
}
function clearView() {
  changes.reset(); state.recentUpdates = []; savedHistory = '';
  if (scope && navigator.serviceWorker)
    void navigator.serviceWorker.getRegistration().then(r => r?.getNotifications({tag:'kinday-updates'})).then(list => list?.forEach(n => n.close())).catch(() => {});
  accountScheduleLoaded = false;
  readerMemberVerified = false;
  savedReader.clear();
  clearReader();
  gmail.clear();
  privateSession = null;
  privateSnapshot++;
  privateOnline = false;
  rememberedAccess = null;
  state.privateFamily = false;
  state.localFamily = false;
  unsubscribe();
  epoch++;
  scope = null;
  remote = empty();
  Object.assign(state, empty(), { household: null, households: [], role: null, settings: {}, pending: [], conflicts: [], teamSymbolsReady: false });
  notify();
}
async function setDemo() {
  clearView();
  state.mode = 'demo';
  state.accountClosing = false;
  state.spark = false;
  const openedAt = epoch;
  const data = await readDemo();
  if (epoch !== openedAt) return;
  scope = 'demo:example';
  remote = data;
  Object.assign(state, {
    user: { uid: 'demo', email: 'demo@example.invalid', displayName: 'Sam' },
    household: data.household,
    role: 'owner',
    settings: data.settings,
    loading: false,
    now: '2026-10-17T05:30:00Z',
  });
  await localSet('activeScope', scope);
  for (const key of collections) changes.observe(key,remote[key] || [],remote.people);
  project();
}
async function mutateDemo(run, shareId) {
  const openedAt = epoch;
  const { data, result } = await updateDemo(run, shareId);
  if (openedAt !== epoch) return result;
  remote = data;
  state.household = data.household;
  state.settings = data.settings;
  for (const key of collections) changes.observe(key,remote[key] || [],remote.people);
  project();
  return result;
}
function errorNotice(e) {
  state.error = e.message || String(e);
  state.loading = false;
  notify();
}
function installationId() {
  let value = localStorage.getItem('ts-installation');
  if (!value) {
    value = idOf();
    localStorage.setItem('ts-installation', value);
  }
  return value;
}
async function unlinkInstallation() {
  if (!scope || !state.household || state.mode !== 'firebase') return;
  const token = localStorage.getItem('ts-push:' + scope);
  if (!token && !localStorage.getItem('ts-widget:' + scope)) return;
  if (!state.online) throw Error('Connect to unlink this phone’s widget and reminders.');
  try {
    await live('device-signout', { installationId: installationId(), ...(token ? { token } : {}) });
  } catch (e) {
    if (e.status !== 403) throw e;
  }
  if (token) await cloud.pushToken(false).catch(() => {});
  localStorage.removeItem('ts-push:' + scope);
  localStorage.removeItem('ts-widget:' + scope);
}
function requireSavedEdits(before) {
  if (state.conflicts.length)
    throw Error('Review conflicting changes in Settings and choose which edit to keep before ' + before + '.');
  if (state.pending.length) throw Error('Sync pending edits before ' + before + '.');
}
function resetScope() {
  if (!state.household || state.role !== 'owner' || state.accountClosing || state.deletingAccount)
    throw Error('Open the household as its owner to reset its schedule.');
  if (!state.localFamily && state.mode !== 'demo' && (!state.online || (state.privateFamily && !privateSession)))
    throw Error('Connect to the shared household to reset its schedule.');
  requireSavedEdits('resetting the schedule');
  return epoch;
}
async function attach(hid) {
  if (!state.user || state.accountClosing || state.deletingAccount) return;
  const target = state.user.uid + ':' + hid;
  if (scope === target) return;
  if (scope) {
    requireSavedEdits('switching households');
    await unlinkInstallation();
    await clearLocal();
  }
  clearView();
  scope = target;
  localStorage.setItem('ts-active:' + state.user.uid, hid);
  const active = epoch;
  await localSet('activeScope', scope);
  const stored = trusted() && (await localGet(cacheKey()));
  if (epoch !== active) return;
  if (stored) {
    if (stored.role === 'owner') gmail.restore(stored.settings?.gmailForwarding);
    remote = stored.remote;
    Object.assign(state, {
      household: stored.household,
      role: stored.role,
      settings: { ...stored.settings, trustedDevice: trusted() },
      pending: stored.pending || [],
      conflicts: stored.conflicts || [],
      loading: false,
    });
    project();
  }
  if (!stored && !state.online) {
    state.loading = false;
    state.error = 'This household is unavailable offline on this device. Reconnect to load the agenda.';
    notify();
  }
  const h = ['households', hid];
  let accountMailLoaded = false;
  if (state.online)
    void refreshSettings(hid, active).catch((e) => {
      if (e.status !== 403 && active === epoch) errorNotice(e);
    });
  const fail = (err) => {
    if (epoch !== active || state.accountClosing || state.deletingAccount) return;
    if (err.code === 'permission-denied') {
      localStorage.removeItem('ts-trust:' + scope);
      localStorage.removeItem('ts-active:' + state.user?.uid);
      clearView();
      const uid = state.user?.uid;
      void clearLocal().then(async () => {
        if (state.spark && state.online && state.user?.uid === uid) await cloud.request('me', {}, 'GET');
      }).catch(errorNotice);
    }
    errorNotice(err);
  };
  const retain = () => {
    if (epoch === active) {
      state.loading = false;
      state.error = null;
      project();
      void snapshot().catch(errorNotice);
    }
  };
  stops.push(
    cloud.watchDoc(
      [...h, 'members', state.user.uid],
      (member) => {
        if (epoch !== active) return;
        if (!member) {
          fail({ code: 'permission-denied', message: 'Household access ended.' });
          return;
        }
        const becameOwner = member.role === 'owner' && !accountMailLoaded;
        if (member.role !== 'owner') {
          gmail.clear();
          delete state.settings.gmailForwarding;
          delete state.settings.gmailSources;
          accountMailLoaded = false;
          if (state.gmailAvailable) void localDelete('gmail-account:' + target).catch(errorNotice);
        }
        readerMemberVerified = true;
        state.role = member.role;
        if (becameOwner && state.gmailAvailable) {
          accountMailLoaded = true;
          void restoreAccountMail(target).catch(errorNotice);
        }
        state.settings = { ...state.settings, ...member.preferences, ...member.notify };
        retain();
        void drain();
      },
      fail,
    ),
  );
  stops.push(
    cloud.watchDoc(
      h,
      (doc) => {
        if (epoch === active && doc) {
          state.household = doc;
          state.settings = { ...state.settings, ...doc.settings };
          retain();
          void drain();
        }
      },
      fail,
    ),
  );
  if (state.spark) {
    stops.push(cloud.watchList(['users', state.user.uid, 'households'], (rows) => {
      if (epoch !== active) return;
      state.households = rows;
      notify();
    }, fail));
  }
  const mailInputs = new Set(['members','events','routine','timetable','breaks','people','clubs','todos']);
  const crestInputs = new Set(['events', 'clubs', 'teamSymbols']);
  for (const key of collections) {
    if (runtime.spark && key === 'inbox') continue;
    stops.push(
      cloud.watchList(
        [...h, key],
        (rows) => {
          if (epoch === active) {
            remote[key] = rows;
            changes.observe(key,rows,remote.people);
            mailInputs.delete(key);
            accountScheduleLoaded = mailInputs.size === 0;
            crestInputs.delete(key);
            state.teamSymbolsReady = !crestInputs.size;
            retain();
          }
        },
        fail,
      ),
    );
  }
}
async function bootLegacy() {
  if (stopAuth) return;
  if (!runtime.firebase) return setDemo();
  cloud = await import('./cloud.js');
  if (!runtime.spark) void cloud.foregroundNotifications().catch(() => {});
  stopAuth = cloud.observeAuth(async (user) => {
    if (state.privateFamily) return;
    try {
      stopUser?.();
      const identityChanged = scope && state.mode === 'firebase' && state.user?.uid !== user?.uid;
      if (identityChanged) {
        localStorage.removeItem('ts-trust:' + scope);
        localStorage.removeItem('ts-active:' + state.user.uid);
      }
      clearView();
      state.user = user;
      state.accountClosing = Boolean(runtime.spark && user && localStorage.getItem('ts-closing:' + user.uid));
      state.mode = 'firebase';
      state.spark = Boolean(runtime.spark);
      state.now = null;
      if (identityChanged) {
        await clearLocal();
        if (state.user?.uid !== user?.uid) return;
      }
      if (!user) {
        state.loading = false;
        notify();
        return;
      }
      const key = 'ts-active:' + user.uid, last = localStorage.getItem(key);
      // An authenticated, trusted device can display its saved copy while
      // Firestore checks current membership, even on Wi-Fi without internet.
      if (last && (!runtime.spark || !state.online || localStorage.getItem('ts-trust:' + user.uid + ':' + last) === 'yes'))
        await attach(last);
      if (state.user?.uid !== user.uid) return;
      if (!state.online && !state.household) { state.loading = false; notify(); }
      let profile, checkedClosure = !runtime.spark || !state.online;
      let completedClosure = false, verificationTimer;
      const reportUserError = error => {
        if (state.user?.uid === user.uid && !state.accountClosing && !state.deletingAccount) errorNotice(error);
      };
      const checkAuthRemoval = () => {
        if (completedClosure && state.online && !state.deletingAccount && state.user?.uid === user.uid)
          void cloud.checkDeletedUser(user.uid).catch(reportUserError);
      };
      const applyProfile = () => {
        if (!checkedClosure || state.user?.uid !== user.uid || state.mode !== 'firebase' || state.deletingAccount) return;
        if (state.accountClosing || profile === null || (profile && !profile.householdId)) {
          localStorage.removeItem(key);
          if (scope) {
            localStorage.removeItem('ts-trust:' + scope);
            void clearLocal().catch(errorNotice);
            clearView();
          }
          state.loading = false;
          notify();
        } else if (profile?.householdId) {
          void attach(profile.householdId).catch(errorNotice);
        }
      };
      const stopProfile = cloud.watchDoc(['users', user.uid], (doc) => {
        if (state.user?.uid !== user.uid || state.mode !== 'firebase') return;
        if (!runtime.spark) state.accountClosing = Boolean(doc?.deleting);
        profile = doc;
        applyProfile();
      }, reportUserError);
      const stopClosure = runtime.spark && cloud.watchDoc(['accountClosures', user.uid], (doc) => {
        if (state.user?.uid !== user.uid || state.mode !== 'firebase') return;
        state.accountClosing = Boolean(doc);
        const closingKey = 'ts-closing:' + user.uid;
        if (doc) localStorage.setItem(closingKey, 'yes');
        else localStorage.removeItem(closingKey);
        checkedClosure = true;
        applyProfile();
        if (doc?.phase === 'complete' && !completedClosure) {
          completedClosure = true;
          checkAuthRemoval();
          // Another phone may have finished the Firestore step just before its Auth deletion.
          verificationTimer = setTimeout(checkAuthRemoval, 2500);
        }
      }, reportUserError);
      window.addEventListener('focus', checkAuthRemoval);
      window.addEventListener('online', checkAuthRemoval);
      stopUser = () => {
        stopProfile();
        if (stopClosure) stopClosure();
        clearTimeout(verificationTimer);
        window.removeEventListener('focus', checkAuthRemoval);
        window.removeEventListener('online', checkAuthRemoval);
      };
    } catch (e) {
      errorNotice(e);
    }
  });
  showGoogleLink(await cloud.completeGoogleRedirect());
}
function showGoogleLink(result) {
  if (result?.linkEmail) {
    state.googleLinkEmail = result.linkEmail;
    notify();
  }
}
function writable() {
  if (!state.household || !['owner', 'adult'].includes(state.role))
    throw Error('An adult household member can make this change.');
}
async function refreshSettings(hid = state.household?.id, active = epoch) {
  if (state.privateFamily) return;
  if (!hid || !state.online || !cloud) return;
  const settings = await cloud.request('households/' + encode(hid) + '/settings', null, 'GET');
  if (epoch !== active) return;
  state.settings = {
    ...settings,
    forwardingAddress: settings.address,
    gmailForwarding: gmail.settings,
    gmailSources: gmail.sources || [],
    deviceEnabled: Boolean(localStorage.getItem('ts-push:' + scope)),
    trustedDevice: trusted(),
  };
  notify();
}
async function live(path, body, method) {
  if (state.privateFamily) {
    const [prefix, collection, record] = path.split('/');
    if (!privateSession || prefix !== 'records') throw Error('Open the private family before saving.');
    return privateRecord(privateSession, collection, decodeURIComponent(record), body, method);
  }
  return cloud.request('households/' + encode(state.household.id) + '/' + path, body, method);
}
async function queue(collection, recordId, fields, isNew = false, base = null, { shareId, ifAbsent } = {}) {
  writable();
  if (collection === 'people' && state.role !== 'owner')
    throw Error('Only the household owner can manage family profiles.');
  if (!['people', 'events', 'routine', 'todos', 'timetable', 'breaks', 'clubs'].includes(collection))
    throw Error('This item cannot be edited.');
  if (state.mode === 'demo')
    return writeWithQuietResponse(collection,recordId,fields,isNew,() => mutateDemo((data) => {
      if (!ifAbsent || !data[collection].some(row => row.id === recordId))
        applyPending(data, { collection, recordId, fields });
      return { id: recordId };
    }, shareId));
  if (ifAbsent && state[collection].some(row => row.id === recordId)) return { id: recordId };
  if (state.localFamily) {
    const current = state[collection].find(row => row.id === recordId);
    try {
      await writeWithQuietResponse(collection,recordId,fields,isNew,() =>
        privateRecord(privateSession, collection, recordId,
          { fields, base: base || editBase(current, fields), create: isNew }, 'POST'));
    } catch (error) {
      if (!(ifAbsent && error.status === 409)) throw error;
    }
    if (shareId) await localDelete('draft:' + shareId);
    return { id: recordId };
  }
  if (!state.online && !trusted() && !state.localFamily)
    throw Error('Enable trusted-device offline storage before editing offline.');
  const old = state[collection].find((r) => r.id === recordId);
  const p = {
    id: idOf(),
    collection,
    recordId,
    fields,
    base: base || editBase(old, fields),
    isNew,
    ...(ifAbsent ? { ifAbsent: true } : {}),
  };
  state.pending.push(p);
  await snapshot();
  project();
  await drain();
  const rejected = state.conflicts.find((c) => c.id === p.id);
  if (rejected) throw Error(rejected.message);
  return { id: recordId };
}
async function drain() {
  if (draining || (!state.localFamily && (!state.online || (state.privateFamily && !privateOnline))) || !state.role || !state.household || state.mode !== 'firebase') return;
  draining = true;
  const active = epoch;
  try {
    while (epoch === active && state.pending.length) {
      const p = state.pending[0];
      try {
        await writeWithQuietResponse(p.collection,p.recordId,p.fields,p.isNew,() => live('records/' + encode(p.collection) + '/' + encode(p.recordId), {
          fields: p.fields,
          base: p.base,
          idempotencyKey: p.id,
          create: p.isNew,
          ...(p.ifAbsent ? { revision: 0 } : {}),
        }));
        if (epoch !== active) break;
        applyPending(remote, p);
        state.pending.shift();
      } catch (e) {
        if (epoch !== active) break;
        if (state.privateFamily && e.code === 'permission-denied') e.status = 403;
        if (!e.status || e.status >= 500 || e.status === 429) {
          if (state.localFamily) { state.pending.shift(); project(); throw e; }
          break;
        }
        state.pending.shift();
        // Two adults can select the same email item while offline. Its stable ID
        // and create precondition let the first saved copy keep any later edits.
        if (!(p.ifAbsent && e.status === 409)) state.conflicts.push({
          ...p,
          current:
            e.data?.current ||
            e.data?.details?.current ||
            remote[p.collection].find((r) => r.id === p.recordId) ||
            {},
          message: e.message,
          status: e.status,
        });
      }
      await snapshot();
      project();
    }
  } finally {
    draining = false;
  }
}
async function action(name, p = {}) {
  if (name === 'trustedDevice') {
    if (!scope) throw Error('Open a household first.');
    const key = 'ts-trust:' + scope;
    if (!p.enabled) requireSavedEdits('removing saved household data');
    if (p.enabled) {
      localStorage.setItem(key, 'yes');
      state.settings.trustedDevice = true;
      await snapshot();
      keepDeviceStorage();
    } else {
      localStorage.removeItem(key);
      state.settings.trustedDevice = false;
      if (savedHistory) {
        const previous = savedHistory; savedHistory = '';
        await localDelete(previous); historyTabs.postMessage(previous);
      }
      await localDelete(cacheKey());
      if (state.privateFamily) { privateSnapshot++; await forgetTrustedFamily(); }
    }
    notify();
    return;
  }
  if (name === 'switchRoutine')
    return queue(
      'events',
      'o-' + p.id + '-' + p.date.replaceAll('-', ''),
      {
        kind: 'change',
        start: p.date,
        overrideRoutine: p.id,
        title: 'Choose this session',
        source: 'manual',
      },
      true,
    );
  if (name === 'preferRoutine') return queue('routine', p.otherId, { yieldsTo: p.id });
  if (state.mode === 'demo')
    return mutateDemo((data) => {
      if (name === 'export') return JSON.parse(demoJSON(data));
      if (name === 'submitImport') return demoImport(data, p, state.now);
      if (name === 'review') return applyDemoReview(data, p);
      if (name === 'preferences') {
        Object.assign(data.settings, p);
        return data.settings;
      }
      if (name === 'removeRecord') {
        data[p.collection] = data[p.collection].filter((r) => r.id !== p.id);
        return;
      }
      if (name === 'trustSource') {
        data.settings.sources = [...new Set([...(data.settings.sources || []), p.email])];
        return;
      }
      if (name === 'timetableImport') {
        const selected = new Set(p.rows.map((r) => r.date).filter(Boolean));
        data.timetable = data.timetable.filter(
          (r) =>
            r.person !== p.personId ||
            r.kind !== p.kind ||
            (!(p.replaceWeekly && p.rows.some((x) => x.day) && !r.date) &&
              !(p.kind === 'work' && selected.has(r.date))),
        );
        data.timetable.push(...p.rows.map((r) => ({ ...r, id: idOf(), person: p.personId, kind: p.kind })));
        return;
      }
      throw Error('This feature needs a connected household. You are using the fictional offline example.');
    });
  if (state.privateFamily) {
    if (name === 'refreshForwarding') return;
    if (name === 'export') {
      if (state.role !== 'owner') throw Error('Only the household owner can export its data.');
      return privateSession ? privateData(await privateSession.getRows(), state.household.id) :
        structuredClone({ ...remote, people:remote.people.map(({forwardingEmail, ...profile}) => profile), household: state.household });
    }
    if (name !== 'removeRecord') throw Error('This action is unavailable for private families.');
  }
  if (!state.online && !state.localFamily) throw Error('Connect to the internet to complete this action.');
  if (name === 'refreshForwarding') return refreshSettings();
  if (name === 'verifyEmail' || name === 'sendVerification') return cloud.verifyEmail();
  if (name === 'refreshUser') {
    await cloud.refreshUser();
    notify();
    return;
  }
  if (name === 'selectHousehold') {
    if (p.id !== state.household?.id) {
      requireSavedEdits('switching households');
      await unlinkInstallation();
    }
    await cloud.request('households/' + encode(p.id) + '/select', {});
    await attach(p.id);
    return;
  }
  if (name === 'acceptInvite') {
    requireSavedEdits('joining another household');
    const data = await cloud.request('invites/accept', p);
    if (data.householdId) await attach(data.householdId);
    return data;
  }
  if (name === 'deleteAccount') {
    if (state.user?.uid !== p.uid) throw Error('Open account settings for the current account.');
    const uid = p.uid;
    state.deletingAccount = true;
    notify();
    try {
      await cloud.deleteAccount(uid);
      for (const key of Object.keys(localStorage)) {
        if (key === 'ts-active:' + uid || key === 'ts-closing:' + uid ||
          ['ts-trust:', 'ts-push:', 'ts-widget:'].some(prefix => key.startsWith(prefix + uid + ':')))
          localStorage.removeItem(key);
      }
      if (state.user && state.user.uid !== uid) return;
      stopUser?.();
      clearView();
      state.user = null;
      state.error = null;
      state.googleLinkEmail = null;
      state.accountClosing = false;
      state.loading = false;
      await clearLocal();
    } finally {
      state.deletingAccount = false;
      if (state.user?.uid === uid && state.accountClosing) {
        localStorage.removeItem('ts-active:' + uid);
        if (scope) localStorage.removeItem('ts-trust:' + scope);
        clearView();
        await clearLocal().catch(errorNotice);
        state.loading = false;
      }
      notify();
    }
    return;
  }
  if (!state.household) throw Error('Create or join a household first.');
  if (name === 'leaveHousehold') requireSavedEdits('leaving this household');
  if (name === 'device') {
    const key = 'ts-push:' + scope,
      old = localStorage.getItem(key);
    if (!p.enabled) {
      if (old) await live('devices', { token: old, enabled: false });
      await cloud.pushToken(false);
      localStorage.removeItem(key);
      state.settings.deviceEnabled = false;
      notify();
      return;
    }
    const token = await cloud.pushToken(true);
    await live('devices', { token, enabled: true, installationId: installationId() });
    localStorage.setItem(key, token);
    state.settings.deviceEnabled = true;
    notify();
    return;
  }
  if (name === 'removeRecord') {
    const row = state[p.collection]?.find(item => item.id === p.id);
    if (!row) throw Error('This item has already been removed.');
    return live('records/' + encode(p.collection) + '/' + encode(p.id),
      state.spark ? { revision: p.revision ?? row.revision ?? 0, idempotencyKey: idOf() } : {}, 'DELETE');
  }
  if (state.spark && name === 'export') {
    if (state.role !== 'owner') throw Error('Only the household owner can export its data.');
    return cloud.exportAgenda(state.household.id);
  }
  if (name === 'trustSource' && !('trusted' in p)) p = { ...p, trusted: true };
  const paths = {
    fundedImport: 'funded-import',
    member: 'members',
    invite: 'invite',
    alias: 'alias',
    submitImport: 'imports',
    review: 'inbox/' + encode(p.id || '') + '/review',
    timetableImport: 'timetable/import',
    feed: 'feeds',
    revokeFeed: 'feeds/revoke',
    preferences: 'profile/preferences',
    trustSource: 'sources',
    approveWidget: 'widget/approve',
    revokeWidget: 'widget/revoke',
    export: 'export',
    leaveHousehold: 'leave',
  };
  if (!paths[name]) throw Error('Unknown action.');
  if (name === 'approveWidget') p = { ...p, installationId: installationId() };
  const household = state.household.id, active = epoch;
  const result = await live(paths[name], p, name === 'export' ? 'GET' : 'POST');
  if (name === 'fundedImport' && epoch === active)
    void refreshSettings(household, active).catch(() => {});
  if (name === 'approveWidget') localStorage.setItem('ts-widget:' + scope, 'yes');
  if (
    [
      'member',
      'alias',
      'feed',
      'preferences',
      'trustSource',
      'revokeFeed',
      'approveWidget',
      'revokeWidget',
      'review',
      'submitImport',
    ].includes(name)
  )
    await refreshSettings();
  notify();
  return result;
}
async function privateClient(householdId) {
  if (!runtime.spark || !runtime.firebase) throw Error('Open the shared Samdag installation to sync a family.');
  const { privateCloud } = await import('./private-cloud.js');
  return privateCloud(runtime.firebase, { householdId, ...(runtime.emulators ? { emulatorHost: location.hostname } : {}) });
}
function setPrivateRows(rows) {
  const data = privateData(rows, privateSession.access.householdId, state.role === 'owner');
  remote = { ...empty(), ...data };
  for (const key of collections) changes.observe(key,remote[key],remote.people);
  state.household = data.household;
  const mailSettings = rows.find(row => row.collection === 'household' && row.id === 'settings')?.data;
  const familyAddress = mailSettings?.gmailAddress;
  state.settings.familyForwardingAddress = familyAddress || '';
  if (state.role === 'owner') {
    if (familyAddress) gmail.restore({ address: familyAddress });
    else if (gmail.settings) gmail.clear();
    const sources = familyAddress && Array.isArray(mailSettings.gmailSources) ? mailSettings.gmailSources.filter(validGmailSource).slice(0,20) : [];
    gmail.setSources?.(sources);
    state.settings.gmailSources = sources;
    state.settings.gmailForwarding = gmail.settings;
  }
  state.teamSymbolsReady = true;
  state.loading = false;
  project();
}
async function enterPrivate(session, uid, {keepKey = null, resumeAccess = null} = {}) {
  const rows = await session.getRows();
  if (resumeAccess && rememberedAccess !== resumeAccess) return;
  const data = privateData(rows, session.access.householdId);
  if (state.household && state.household.id !== data.household.id) {
    await clearLocal(keepKey);
    if (scope) localStorage.removeItem('ts-trust:' + scope);
  } else if (!resumeAccess && !session.local) {
    const previous = await readTrustedFamily();
    if (previous && previous.access.householdId !== data.household.id) await forgetTrustedFamily();
  }
  stopAuth?.(); stopAuth = null; stopUser?.(); stopUser = null;
  if (resumeAccess) {
    rememberedAccess = null;
    privateSnapshot++;
  } else clearView();
  privateSession = session; privateUid = uid; privateOnline = true;
  scope = 'private:' + data.household.id;
  Object.assign(state, { privateFamily: true, localFamily: Boolean(session.local), mode: 'firebase', spark: true,
    user: { uid }, role: session.role, household: data.household, error: null, now: null,
    loading: false, accountClosing: false, deletingAccount: false,
    settings: { ...(resumeAccess ? state.settings : {}), trustedDevice: trusted() },
    // Include edits made while the server was checking this device's membership.
    pending: resumeAccess ? state.pending : [], conflicts: resumeAccess ? state.conflicts : [] });
  if (session.local) state.deviceFamilyAvailable = true;
  await localSet('activeScope', scope);
  setPrivateRows(rows);
  const started = epoch;
  stops.push(session.watch(latest => {
    if (started === epoch) {
      setPrivateRows(latest);
      void snapshot().catch(errorNotice);
    }
  }, error => {
    if (started !== epoch) return;
    if (error.code === 'permission-denied' || error.status === 403 || error.status === 404) {
      void forgetTrustedFamily();
      if (savedHistory) void localDelete(savedHistory).catch(() => {});
      localStorage.removeItem('ts-trust:' + scope);
      clearView(); state.user = null; state.loading = false;
    }
    errorNotice(error);
  }));
  void drain();
}
async function leavePrivateFamily(retire = true) {
  requireSavedEdits('leaving this family');
  if (retire && privateSession?.retireDevice) {
    if (!state.online) throw Error('Connect to remove this device from the shared household.');
    await privateSession.retireDevice();
  }
  localStorage.removeItem('ts-trust:' + scope);
  privateSnapshot++;
  await forgetTrustedFamily();
  clearView();
  state.user = null; state.loading = false; state.error = null; state.now = null;
  await clearLocal();
  state.deviceFamilyAvailable = await hasDeviceFamily();
  notify();
}
async function createPrivateFamily(name, timezone, people = [], { localOnly = true } = {}) {
  requireSavedEdits('creating a family');
  const metadata = familyMetadata(name, timezone);
  const records = validateScheduleRecords(people.map(person => ({
    collection: 'people', id: person.id || idOf(), fields: { name: person.name, kind: person.kind || 'child',
      ...(person.color ? { color: person.color } : {}) },
  })));
  const client = localOnly ? null : await privateClient();
  const next = localOnly ? await deviceFamily(true, initialPrivateRows(metadata, records)) : await client.create();
  try {
    if (!localOnly) {
      await next.write('household', 'settings', () => metadata);
      if (records.length) await importPrivateSchedule(next, records);
    }
  } catch (error) {
    await next.destroy().catch(() => {});
    throw error;
  }
  await enterPrivate(next, client?.uid || 'local');
  if (localOnly) keepDeviceStorage();
}

async function copyPrivateFamily(localOnly, fromLocal) {
  requireSavedEdits('copying this household');
  if (state.role !== 'owner' || !state.household || (fromLocal ? !state.localFamily : state.privateFamily))
    throw Error('Open the original household as its owner first.');
  const generation = epoch, old = privateSession, household = state.household.id;
  const original = () => fromLocal ? old.getRows().then(rows => privateData(rows, household, true)) : cloud.exportAgenda(household);
  const sourceVersion = fromLocal ? await old.version() : null;
  const before = await original();
  const sourceSymbols = { mode: state.mode, privateFamily: state.privateFamily, localFamily: state.localFamily,
    user: state.user, household: state.household };
  const pack = await readDeviceLogoPack(sourceSymbols);
  if (generation !== epoch) throw Error('The active household changed.');
  const rows = validateScheduleRecords(scheduleForMigration(before));
  const client = localOnly ? null : await privateClient();
  const metadata = { ...familyMetadata(before.household.name, before.household.timezone),
    ...(fromLocal && state.settings.familyForwardingAddress ? { gmailAddress: state.settings.familyForwardingAddress,
      gmailSources:state.settings.gmailSources || [] } : {}) };
  const target = localOnly ? await deviceFamily(true, initialPrivateRows(metadata, rows)) : await client.create();
  const destination = { mode: 'firebase', privateFamily: true, localFamily: localOnly,
    household: { id: target.access.householdId }, user: { uid: client?.uid || 'local' } };
  const keepKey = pack && !localOnly ? logoStorageKey(destination) : null;
  try {
    if (!localOnly) {
      await target.write('household', 'settings', () => metadata);
      if (rows.length) await importPrivateSchedule(target, rows, fromLocal ? before.people : []);
    }
    const copied = privateData(await target.getRows(), target.access.householdId, fromLocal);
    if (generation !== epoch || !migrationMatches(before, copied) || !migrationMatches(await original(), copied))
      throw Error('The schedule changed during the copy. Open the original and try again.');
    if (pack) {
      await updateDeviceLogoPack(destination, () => ({ data: pack }), () => generation === epoch);
      if (JSON.stringify(await readDeviceLogoPack(destination)) !== JSON.stringify(pack))
        throw Error('The club library could not be verified. Open the original and try again.');
    }
    if (generation !== epoch || JSON.stringify(await readDeviceLogoPack(sourceSymbols)) !== JSON.stringify(pack))
      throw Error('The club library changed during the copy. Open the original and try again.');
  } catch (error) {
    await target.destroy().catch(() => {});
    if (keepKey) await localDelete(keepKey);
    throw error;
  }
  if (!fromLocal) {
    stopUser?.(); stopUser = null; stopAuth?.(); stopAuth = null;
    await cloud.logout();
    localStorage.removeItem('ts-legacy-login');
    localStorage.removeItem('ts-trust:' + scope);
    localStorage.removeItem('ts-active:' + state.user.uid);
    await clearLocal(keepKey);
  }
  await enterPrivate(target, client?.uid || 'local', {keepKey});
  if (fromLocal) {
    // The device already held the primary copy. Preserve offline access and recovery
    // before retiring it, so a failed copy can always be opened again locally.
    localStorage.setItem('ts-trust:' + scope, 'yes'); state.settings.trustedDevice = true;
    await snapshot();
    await old.destroy(sourceVersion);
    state.deviceFamilyAvailable = false; notify();
  }
}

async function boot() {
  if (runtime.localOnly) {
    state.deviceFamilyAvailable = await hasDeviceFamily();
    if (state.deviceFamilyAvailable) return enterPrivate(await deviceFamily(), 'local');
    state.loading = false; notify(); return;
  }
  if (!runtime.spark || !runtime.firebase) return bootLegacy();
  const fragment = location.hash;
  if (fragment.startsWith('#family=')) {
    history.replaceState(null, '', location.pathname);
    try { await store.openPrivateFamily(fragment); }
    catch (error) { state.loading = false; errorNotice(error); }
    return;
  }
  const link = new URLSearchParams(location.search);
  const existing = link.has('invite') || link.has('accountDeletion') || link.has('household') ||
    localStorage.getItem('ts-legacy-login') === 'yes' || Object.keys(localStorage).some(k => k.startsWith('ts-active:'));
  if (!link.has('invite') && !link.has('accountDeletion') && !link.has('household')) {
    const saved = await readTrustedFamily();
    if (saved) {
      rememberedAccess = saved.access; privateUid = saved.uid;
      scope = 'private:' + saved.access.householdId;
      remote = { ...empty(), ...saved.remote };
      Object.assign(state, { privateFamily: true, localFamily: false, mode: 'firebase', spark: true, user: { uid: saved.uid },
        household: saved.household, role: saved.role, pending: saved.pending || [], conflicts: saved.conflicts || [],
        settings: saved.settings || {}, loading: false, teamSymbolsReady: true });
      project();
      void reconnectTrustedFamily();
      return;
    }
    state.deviceFamilyAvailable = await hasDeviceFamily();
    if (state.deviceFamilyAvailable) return enterPrivate(await deviceFamily(), 'local');
  }
  if (existing) return bootLegacy();
  state.loading = false; notify();
}

function gmailHousehold(online = true) {
  if (!state.gmailAvailable || state.mode !== 'firebase' || state.role !== 'owner' || !state.household ||
      state.accountClosing || state.deletingAccount) throw Error('Open Gmail inbox as the household owner.');
  if (online && !state.online) throw Error('Connect to the internet to open Gmail.');
  return state.household.id;
}
export const store = {
  get readerReady() { return savedReader.ready; },
  connectGoogleCalendar: () => calendarSync.connect(),
  startGoogleCalendar: choice => calendarSync.start(choice),
  stopGoogleCalendar: () => calendarSync.stop(),
  get notificationScope() { return scope; },
  async setUpdateAlerts(enabled) {
    const current = scope;
    if (!current || !state.household) throw Error('Open a household to change notifications.');
    if (enabled && (!globalThis.Notification || !navigator.serviceWorker || await Notification.requestPermission() !== 'granted'))
      throw Error('Allow Samdag notifications in your browser or phone settings. You can also read updates in Samdag.');
    if (current !== scope) return;
    await localSet('update-alerts:' + current,enabled);
    if (current === scope) { state.updateAlerts = enabled; notify(); }
    if (!enabled && navigator.serviceWorker) {
      const registration = await navigator.serviceWorker.getRegistration();
      const shown = await registration?.getNotifications({tag:'kinday-updates'});
      shown?.forEach(n => n.close());
    }
  },
  createPrivateFamily,
  async openPrivateFamily(raw) {
    requireSavedEdits('opening another household');
    const access = readPrivateLink(raw), client = await privateClient(access.householdId);
    const session = await client.open(access);
    if (session.deleting) {
      await session.destroy();
      await forgetTrustedFamily();
      throw Error('Deletion finished. This private household has been removed.');
    }
    await enterPrivate(session, client.uid);
  },
  async openDeviceFamily() { requireSavedEdits('opening another family'); await enterPrivate(await deviceFamily(), 'local'); },
  migratePrivateFamily: ({ localOnly = true } = {}) => copyPrivateFamily(localOnly, false),
  shareLocalFamily: () => copyPrivateFamily(false, true),
  leavePrivateFamily,
  async deletePrivateFamily() {
    if (!privateSession || state.role !== 'owner') throw Error('Open the family as its owner to delete it.');
    requireSavedEdits('deleting this family');
    await privateSession.destroy();
    await leavePrivateFamily(false);
  },
  async privateFamilyLink(role) {
    if (!privateSession || state.role !== 'owner' || state.localFamily) throw Error('Open a synced private family as its owner.');
    const active = epoch, session = privateSession;
    const access = role === 'owner' ? session.access : await session.invite(role === 'editor' ? 'adult' : 'viewer');
    if (active !== epoch) throw Error('Open the current household again.');
    return privateLink(access);
  },
  async revokePrivateFamilyLink(role) {
    if (!privateSession || state.role !== 'owner' || !['viewer','editor'].includes(role)) throw Error('Open a synced private family as its owner.');
    await privateSession.revokeRole(role === 'editor' ? 'adult' : 'viewer');
  },
  prepareGmailConsent: loadGmailConsent,
  async setupGmailForwarding(existingTag = '') {
    const active = epoch;
    await gmail.connect(gmailHousehold(), existingTag);
    if (active !== epoch) throw Error('Open Gmail inbox in the current family.');
    if (privateSession) {
      const address = gmail.settings.address;
      await privateSession.write('household', 'settings', current => {
        if (current.gmailAddress && current.gmailAddress !== address) throw Error('Disconnect the existing family mailbox first.');
        return { ...current, gmailAddress: address };
      });
    } else {
      const address = gmail.settings.address;
      await saveAccountMail(saved => ({address, sources:saved?.address === address ? saved.sources : []}));
    }
    if (active !== epoch) return;
    state.settings.gmailForwarding = gmail.settings;
    notify();
    await snapshot();
  },
  async enableForegroundMail() {
    const id = gmailHousehold();
    await mailChecks.enable(() => gmail.connect(id));
  },
  async updateGmailSource(value, remove = false) {
    gmailHousehold(!state.localFamily);
    const session = privateSession, address = gmail.settings?.address;
    if (!address) throw Error('Connect your Gmail inbox first.');
    if (!session) return saveAccountMail(saved => {
      if (saved && saved.address !== address) throw Error('The receiving inbox changed. Reopen Gmail inbox.');
      return {address, sources:updateGmailSources(saved?.sources,value,remove)};
    });
    await session.write('household','settings', current => {
      if (current.gmailAddress !== address) throw Error('The receiving inbox changed. Reopen Gmail inbox.');
      return {...current, gmailSources:updateGmailSources(current.gmailSources,value,remove)};
    });
  },
  async forgetReaderKey() {
    await savedReader.forget();
    mailChecks?.resume();
    notify();
  },
  async saveReader(choice, keyValue, automatic, model, remember) {
    const generation = epoch;
    await savedReader.ready;
    if (generation !== epoch) throw Error('Reopen the family before changing its reader.');
    const selection = readerSelection(state,choice,keyValue,automatic,model);
    await savedReader.save(selection,remember,() => epoch === generation && canEdit(state));
    if (generation !== epoch) return;
    if (!scope || !state.gmailAvailable || state.role !== 'owner') return;
    const reader = readerFor(state);
    const key = 'gmail-reader:' + scope;
    if (reader.automatic) await localSet(key, reader.provider); else await localDelete(key);
    mailChecks?.resume();
    notify();
  },
  async disableForegroundMail() { gmailHousehold(false); await mailChecks.disable(); },
  async rememberGmailAccess(enabled) { gmailHousehold(false); await mailChecks.setRemember(enabled); },
  async googleMailStatus() {
    gmailHousehold();
    const session = privateSession;
    const [last, expires] = await Promise.all([session.mailStatus(),session.mailPairExpiry()]);
    return {last, expires};
  },
  async beginGoogleMailSync() {
    if (!runtime.gmailSyncDeployment) throw Error('Automatic sync is unavailable on this installation.');
    const household = gmailHousehold(), session = privateSession, active = epoch;
    if (!session || state.localFamily || !gmail.settings?.address || !runtime.firebase) throw Error('Open a synced private family and connect its Gmail address.');
    const address = gmail.settings.address;
    const setup = await session.mailSetup(address);
    if (active !== epoch || household !== state.household.id || gmail.settings?.address !== address) throw Error('Open the family mailbox again.');
    const key = await session.prepareMailPair({...setup, address, timezone:state.household.timezone,
      people:state.people.map(({id,name}) => ({id,name}))});
    if (active !== epoch || gmail.settings?.address !== address) throw Error('Open the family mailbox again.');
    const url = new URL('https://script.google.com/macros/s/' + runtime.gmailSyncDeployment + '/exec');
    url.searchParams.set('family', household);
    url.hash = key;
    return url.href;
  },
  async stopGoogleMailSync() {
    gmailHousehold();
    if (!privateSession || state.localFamily) throw Error('Open the synced family as its owner.');
    await privateSession.revokeRole('mail');
  },
  async disconnectGmailForwarding() {
    gmailHousehold(Boolean(state.privateFamily && !state.localFamily));
    await mailChecks.disable();
    if (privateSession && !state.localFamily) await privateSession.disconnectMail();
    else if (privateSession) await privateSession.write('household','settings', current => {
      const { gmailAddress, gmailSources, ...settings } = current;
      return settings;
    });
    else await saveAccountMail(() => ({address:'',sources:[]}));
    gmail.clear();
    state.settings.gmailSources = [];
    state.settings.gmailForwarding = null;
    notify();
    await snapshot();
  },
  async listForwardedMail(pageToken) {
    if (mailChecks?.restoring) await mailChecks.restoring;
    return gmail.list(gmailHousehold(), pageToken);
  },
  async scanRecentMail(signal, report, onAdded, progress, deviceOnly = false) {
    const household = gmailHousehold(), generation = epoch;
    if (!mailCheckScope()) throw Error('Your calendar is still syncing. Wait for it to load before scanning Gmail.');
    if (mailChecks?.restoring) await mailChecks.restoring;
    if (!deviceOnly && await waitingForMailReader()) throw new ReaderRequestError('Open Import reader and re-enter your API key to scan with your chosen reader.');
    signal.throwIfAborted();
    if (generation !== epoch || gmailHousehold() !== household) throw Error('The active household changed.');
    const counts = newMailCounts(), examples = [];
    let incomplete = true;
    try {
      await gmail.scanWeek(household,async (message, authorized, stage) => {
        const active = () => authorized() && epoch === generation && state.role === 'owner';
        const result = await applyGmailNotice(message,active,(title,date) => {
          counts.added++;
          if (examples.length < 4) examples.push(mailExample('Added',title,date));
          onAdded?.(title,date);
        },stage,signal,deviceOnly);
        if (!result || !active()) return;
        // Each successful write is already counted, even if a later write fails.
        countMailResult(counts,{...result,added:0});
        for (const example of result.examples || [])
          if (examples.length < 4 && !examples.includes(example)) examples.push(example);
        report(result,result.review ? {
          id:message.id,subject:message.subject,receivedAt:message.receivedAt,reason:result.reason,
        } : undefined);
      },signal,progress);
      incomplete = false;
    } catch (error) {
      if (error instanceof ReaderRequestError) examples.unshift(error.message);
      throw error;
    } finally {
      if (epoch === generation && state.household?.id === household && state.role === 'owner' && (!signal.aborted || counts.checked || counts.added))
        reportScheduleUpdate(mailReport('Gmail · last 7 days',counts,examples,incomplete),false);
    }
  },
  get gmailAuthorized() { return gmail.authorized; },
  forwardedMailOutcome: id => gmail.outcome(id),
  readForwardedMail: id => gmail.read(gmailHousehold(), id),
  finishForwardedMail(id) { gmailHousehold(); gmail.hide(id); },
  async patchFromMail(mailId,eventId,fields,base,finish) {
    const active = epoch;
    gmailHousehold();
    if (!gmail.hasRead(mailId)) throw Error('Open the email again before saving.');
    await live('records/events/' + encode(eventId),{fields,base,create:false,idempotencyKey:idOf()},'POST');
    if (finish && active === epoch) gmail.markApplied(mailId,'Updated on the schedule',[{collection:'events',id:eventId}]);
  },
  async saveForwardedMail(id, rows, finish = true) {
    const active = epoch;
    for (const row of rows) {
      gmailHousehold();
      if (active !== epoch || !gmail.hasRead(id)) throw Error('Open the forwarded message again before saving.');
      if (!row.exists) await store.addEmailItem(row.collection, row.id, row.fields);
    }
    if (finish && active === epoch) gmail.markApplied(id,'Saved to schedule',rows);
  },
  state,
  subscribe(fn) {
    listeners.add(fn);
    fn(state);
    return () => listeners.delete(fn);
  },
  demo: setDemo,
  deletionNeedsVerification: (uid) => cloud.deletionNeedsVerification(uid),
  verifyDeletion: (uid, method, password) => cloud.verifyDeletion(uid, method, password),
  async signIn(...args) {
    if (state.privateFamily) throw Error('Leave the private family before opening an existing account.');
    localStorage.setItem('ts-legacy-login','yes');
    if (!stopAuth) await bootLegacy();
    if (!cloud) throw Error('Configure Firebase for shared household accounts.');
    if (state.error) { state.error = null; notify(); }
    const result = await cloud.login(...args);
    showGoogleLink(result);
    return result;
  },
  cancelGoogleLink() {
    cloud.forgetGoogleLink();
    state.googleLinkEmail = null;
    notify();
  },
  async connectGoogle(password) {
    try { await cloud.connectGoogle(password); }
    finally {
      if (state.user) state.googleLinkEmail = null;
      notify();
    }
  },
  async signOut() {
    if (state.privateFamily) return leavePrivateFamily();
    localStorage.removeItem('ts-legacy-login');
    requireSavedEdits('signing out');
    cloud?.forgetGoogleLink();
    state.googleLinkEmail = null;
    if (state.mode === 'firebase' && scope) {
      await unlinkInstallation();
      localStorage.removeItem('ts-trust:' + scope);
      localStorage.removeItem('ts-active:' + state.user.uid);
    }
    stopUser?.();
    clearView();
    await clearLocal();
    state.user = null;
    state.loading = false;
    notify();
    if (state.mode === 'firebase') await cloud.logout();
  },
  async createHousehold(name, timezone, people = []) {
    if (state.mode === 'demo')
      throw Error('Creating a household requires a configured Firebase deployment.');
    requireSavedEdits('creating another household');
    const result = await cloud.request('households', { name, timezone, people });
    await attach(result.householdId);
    return result;
  },
  action,
  async previewScheduleReset() {
    const openedAt = resetScope();
    let targets;
    if (state.mode === 'demo') targets = await resetReview(demoResetTargets(await readDemo()));
    else if (state.privateFamily) targets = await resetReview(privateResetTargets(await privateSession.getRows()));
    else ({ targets } = await live('schedule-reset', undefined, 'GET'));
    if (openedAt !== resetScope()) throw Error('The active household changed. Open the schedule reset again.');
    return { openedAt, household: state.household.id, targets };
  },
  async resetSchedule(review) {
    const check = () => {
      if (resetScope() !== review.openedAt || state.household.id !== review.household)
        throw Error('The active household changed. Open the schedule reset again.');
    };
    check();
    let changed = 0;
    let rows = review.targets;
    if (state.mode === 'demo' || state.localFamily) {
      const current = state.mode === 'demo' ? demoResetTargets(await readDemo()) : privateResetTargets(await privateSession.getRows());
      ({ targets: rows, changed } = await matchingResetTargets(rows, current));
      check();
      if (state.mode === 'demo') {
        const kept = await mutateDemo(data => resetDemo(data, rows));
        return { changed: changed + kept.changed };
      }
    }
    // Both local editions use one IndexedDB commit. Online families use bounded
    // transactions, retaining the reviewed tokens so retrying is idempotent.
    const size = state.localFamily ? Math.max(1, rows.length) : resetBatchSize;
    for (let start = 0; start < rows.length; start += size) {
      check();
      const targets = rows.slice(start, start + size);
      let result;
      if (state.localFamily) result = await resetPrivateBatch(privateSession, targets);
      else if (state.privateFamily) result = await privateSession.resetScheduleBatch(targets);
      else result = await live('schedule-reset', { targets });
      changed += result.changed;
    }
    check();
    if (gmail.settings?.address) gmail.scheduleReset();
    return { changed };
  },
  async endWeeklySeries(edits) {
    writable();
    const active = epoch;
    for (const {original,to} of edits) {
      if (!['routine','timetable'].includes(original.collection)) throw Error('Choose a weekly activity.');
      endingEdit(state[original.collection].find(row=>row.id === original.id),original,to);
    }
    if (state.mode === 'demo') return mutateDemo(data=>{
      for (const {original,to} of edits) {
        const rows = data[original.collection], i = rows.findIndex(row=>row.id === original.id);
        rows[i] = endingEdit(rows[i],original,to);
      }
    });
    if (privateSession && (state.localFamily || (privateOnline && state.online && !state.pending.length)))
      return privateSession.writeBatch(edits.map(({original,to})=>({collection:original.collection,id:original.id,
        edit:current=>endingEdit(current,original,to)})));
    // Other households and offline devices use their normal conflict-aware edit queue.
    for (const {original,to} of edits) {
      if (epoch !== active) throw Error('Reopen this change in the original household.');
      const current = state[original.collection].find(row=>row.id === original.id);
      if (endingEdit(current,original,to) !== current)
        await queue(original.collection,original.id,{to},false,{to:original.to || null});
    }
  },
  async importSchedule(input) {
    if (!state.household || state.role !== 'owner' || state.accountClosing || state.deletingAccount)
      throw Error('Only the household owner can import a schedule.');
    // Commit identities before any other chunks that may refer to them.
    const identityFirst = row => ['people', 'clubs'].includes(row.collection) ? 0 : 1;
    const records = validateScheduleRecords(input).sort((a, b) => identityFirst(a) - identityFirst(b));
    if (state.privateFamily) {
      if (!privateSession) throw Error('Open the private family to import.');
      return importPrivateSchedule(privateSession, records);
    }
    if (state.mode === 'demo') return mutateDemo(data => {
      const byId = Object.fromEntries([...new Set(records.map(row => row.collection))].map(name =>
        [name, new Map((data[name] ??= []).map(item => [item.id, item]))]));
      return applyScheduleRecords(records, row => byId[row.collection].get(row.id), (row, _i, value, patch) => {
        if (patch) Object.assign(byId[row.collection].get(row.id), value);
        else data[row.collection].push({ ...value, id: row.id });
      });
    });
    requireSavedEdits('importing a schedule');
    const openedAt = epoch, hid = state.household.id, result = importCounts();
    for (let i = 0; i < records.length; i += scheduleChunkSize) {
      if (epoch !== openedAt || state.household?.id !== hid || state.role !== 'owner' ||
          state.accountClosing || state.deletingAccount)
        throw Error('Household access changed. Open the import again.');
      if (!state.online) throw Error('Connect and reopen the same import to finish saving it.');
      const part = await cloud.request('households/' + encode(hid) + '/schedule-import',
        { records: records.slice(i, i + scheduleChunkSize) });
      for (const key of Object.keys(result)) result[key] += part[key];
    }
    return result;
  },
  patch: (c, id, fields, base) => queue(c, id, fields, false, base),
  async addEmailItem(collection, id, fields) {
    if (!['events', 'todos', 'routine', 'timetable', 'breaks'].includes(collection)) throw Error('Unsupported schedule item.');
    return queue(collection, id, fields, true, null, { ifAbsent: true });
  },
  async add(collection, fields, photos, shareId) {
    const id = idOf();
    if (state.spark || !photos?.length) {
      const result = await queue(collection, id, fields, true, null, { shareId });
      if (state.spark && shareId) await localDelete('draft:' + shareId);
      return result;
    }
    writable();
    if (state.mode !== 'demo' || !['events', 'timetable', 'routine', 'breaks', 'todos'].includes(collection))
      throw Error('Photo attachments are available in the device demo.');
    const openedAt = epoch;
    // Detach picker-backed files from the temporary Android content permission.
    const files = await Promise.all(photos.map(async (photo) =>
      new File([await photo.arrayBuffer()], photo.name || 'Calendar photo', { type: photo.type })));
    if (openedAt !== epoch) throw Error('The active household changed. Open the image again.');
    return mutateDemo((data) => {
      data[collection].push({ ...fields, id, localPhotos: files });
      return { id };
    }, shareId);
  },
  async resolve(id, useMine) {
    const c = state.conflicts.find((x) => x.id === id);
    if (!c) return;
    state.conflicts = state.conflicts.filter((x) => x.id !== id);
    let retryId;
    if (useMine) {
      const { fields, base } = reviewedEdit(c);
      retryId = idOf();
      state.pending.push({
        id: retryId,
        collection: c.collection,
        recordId: c.recordId,
        isNew: c.isNew,
        fields,
        base,
      });
    }
    await snapshot();
    project();
    await drain();
    if (useMine) {
      const rejected = state.conflicts.find((x) => x.id === retryId);
      if (rejected) throw Error(rejected.message);
      if (state.pending.some((x) => x.id === retryId)) return 'pending';
    }
  },
  listDrafts: () => listDrafts(scope),
  enqueueDraft: (p) => saveDraft(p, scope),
  async sharedDraft(id) {
    const openedAt = epoch;
    if (!['owner', 'adult'].includes(state.role)) throw Error('A household editor can open a shared draft.');
    const draft = await ownedDraft(id, scope);
    if (openedAt !== epoch) throw Error('This shared draft is unavailable for this account.');
    const emailFile = draft.kind === 'email' && draft.files[0];
    if (emailFile) {
      draft.text = await readEmailFile(emailFile);
      if (openedAt !== epoch) throw Error('This shared draft is unavailable for this account.');
      draft.files = [];
    }
    return draft;
  },
  rememberEmailRows(id, rows) {
    // Resume using extracted calendar fields. Keep source sentences only while the original editor is open.
    return ownedDraft(id, scope, rows.map(({ source, ...row }) => row));
  },
  removeDraft: (id) => localDelete('draft:' + id),
};
let checkingAccess;
async function reconnectTrustedFamily() {
  const access = rememberedAccess;
  if (!access || !state.online || checkingAccess === access) return;
  checkingAccess = access;
  try {
    const client = await privateClient(access.householdId);
    if (rememberedAccess !== access) return;
    const session = await client.open(access);
    if (rememberedAccess !== access) return;
    if (session.deleting) {
      await session.destroy();
      throw Object.assign(Error('This private household has been removed.'), {status: 404});
    }
    await enterPrivate(session, client.uid, {resumeAccess: access});
  } catch (error) {
    if (rememberedAccess !== access) return;
    if (error.code === 'permission-denied' || [403, 404].includes(error.status)) {
      localStorage.removeItem('ts-trust:' + scope);
      clearView();
      state.user = null;
      await forgetTrustedFamily();
      errorNotice(error);
    }
    // A disconnected or captive network can still report online. Keep the saved schedule usable.
  } finally {
    if (checkingAccess === access) checkingAccess = null;
  }
}
window.addEventListener('online', () => {
  state.online = true;
  notify();
  if (calendarSync) calendarSync.resume();
  mailChecks?.resume();
  if (rememberedAccess) void reconnectTrustedFamily();
  else void drain();
});
window.addEventListener('offline', () => {
  state.online = false;
  if (state.user && !state.household) state.loading = false;
  mailChecks?.resume();
  notify();
});
document.addEventListener('visibilitychange', () => { reconciler.select(); mailChecks?.resume(); if (calendarSync) calendarSync.resume(); });
window.addEventListener('pageshow', event => { if (event.persisted) mailChecks?.resume(); });
window.addEventListener('storage', async (e) => {
  if (scope !== 'demo:example' || e.key !== demoKey) return;
  const openedAt = epoch;
  try {
    const data = await readDemo();
    if (openedAt !== epoch) return;
    remote = data;
    state.household = data.household;
    state.settings = data.settings;
    project();
  } catch (error) {
    if (openedAt === epoch) errorNotice(error);
  }
});
setInterval(() => {
  if (rememberedAccess && !document.hidden) void reconnectTrustedFamily();
  else if (state.pending.length) void drain();
}, 15000);
prepareOfflineLaunch(status => {
  if (state.offlineLaunch !== status) {
    state.offlineLaunch = status;
    for (const fn of listeners) fn(state);
  }
});
// Returning home-screen installations can qualify for durable storage after their initial visit.
if (window.matchMedia('(display-mode: standalone)').matches) keepDeviceStorage();
boot().catch(errorNotice);
