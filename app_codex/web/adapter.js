import { runtime } from './firebase-config.js';
import { clearLocal, localGet, localSet, localDelete, saveDraft, listDrafts } from './local.js';
import { readEmailFile } from './email-file.js';
import { readDemo, updateDemo, demoJSON, demoKey, demoImport, applyDemoReview } from './demo.js';
import { editBase, reviewedEdit } from './edits.js';
import { applyScheduleRecords, importCounts, scheduleChunkSize, validateScheduleRecords } from '../shared/schedule-persistence.js';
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
const state = {
  ...empty(),
  canConnect: Boolean(runtime.firebase),
  spark: Boolean(runtime.spark),
  mode: runtime.firebase ? 'firebase' : 'demo',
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
const encode = encodeURIComponent;
const notify = () => {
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
  project();
}
async function mutateDemo(run, shareId) {
  const openedAt = epoch;
  const { data, result } = await updateDemo(run, shareId);
  if (openedAt !== epoch) return result;
  remote = data;
  state.household = data.household;
  state.settings = data.settings;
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
        state.role = member.role;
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
  const crestInputs = new Set(['events', 'clubs', 'teamSymbols']);
  for (const key of collections) {
    if (runtime.spark && key === 'inbox') continue;
    stops.push(
      cloud.watchList(
        [...h, key],
        (rows) => {
          if (epoch === active) {
            remote[key] = rows;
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
async function boot() {
  if (!runtime.firebase) return setDemo();
  cloud = await import('./cloud.js');
  if (!runtime.spark) void cloud.foregroundNotifications().catch(() => {});
  cloud.observeAuth(async (user) => {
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
      // A returning trusted phone can open its local copy offline. Online, wait
      // for Firestore to confirm this account still has an active household.
      if (last && (!runtime.spark || !state.online)) await attach(last);
      if (state.user?.uid !== user.uid) return;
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
  if (!hid || !state.online || !cloud) return;
  const settings = await cloud.request('households/' + encode(hid) + '/settings', null, 'GET');
  if (epoch !== active) return;
  state.settings = {
    ...settings,
    forwardingAddress: settings.address,
    deviceEnabled: Boolean(localStorage.getItem('ts-push:' + scope)),
    trustedDevice: trusted(),
  };
  notify();
}
async function live(path, body, method) {
  return cloud.request('households/' + encode(state.household.id) + '/' + path, body, method);
}
async function queue(collection, recordId, fields, isNew = false, base = null, { shareId, ifAbsent } = {}) {
  writable();
  if (collection === 'people' && state.role !== 'owner')
    throw Error('Only the household owner can manage family profiles.');
  if (!['people', 'events', 'routine', 'todos', 'timetable', 'breaks', 'clubs'].includes(collection))
    throw Error('This item cannot be edited.');
  if (state.mode === 'demo')
    return mutateDemo((data) => {
      if (!ifAbsent || !data[collection].some(row => row.id === recordId))
        applyPending(data, { collection, recordId, fields });
      return { id: recordId };
    }, shareId);
  if (ifAbsent && state[collection].some(row => row.id === recordId)) return { id: recordId };
  if (!state.online && !trusted())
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
  if (draining || !state.online || !state.role || !state.household || state.mode !== 'firebase') return;
  draining = true;
  const active = epoch;
  try {
    while (epoch === active && state.pending.length) {
      const p = state.pending[0];
      try {
        await live('records/' + encode(p.collection) + '/' + encode(p.recordId), {
          fields: p.fields,
          base: p.base,
          idempotencyKey: p.id,
          create: p.isNew,
          ...(p.ifAbsent ? { revision: 0 } : {}),
        });
        if (epoch !== active) break;
        applyPending(remote, p);
        state.pending.shift();
      } catch (e) {
        if (epoch !== active || !e.status || e.status >= 500 || e.status === 429) break;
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
    } else {
      localStorage.removeItem(key);
      state.settings.trustedDevice = false;
      await localDelete(cacheKey());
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
  if (!state.online) throw Error('Connect to the internet to complete this action.');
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
  const result = await live(paths[name], p, name === 'export' ? 'GET' : 'POST');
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
export const store = {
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
  async importSchedule(input) {
    if (!state.household || state.role !== 'owner' || state.accountClosing || state.deletingAccount)
      throw Error('Only the household owner can import a schedule.');
    // Commit identities before any other chunks that may refer to them.
    const identityFirst = row => ['people', 'clubs'].includes(row.collection) ? 0 : 1;
    const records = validateScheduleRecords(input).sort((a, b) => identityFirst(a) - identityFirst(b));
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
    if (!['events', 'todos'].includes(collection)) throw Error('Unsupported email item.');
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
    const draft = await localGet('draft:' + id);
    if (!draft || openedAt !== epoch || (draft.scope && draft.scope !== scope))
      throw Error('This shared draft is unavailable for this account.');
    if (Date.now() - draft.created > 86400000) {
      await localDelete('draft:' + id);
      throw Error('This shared draft expired. Share it again.');
    }
    const emailFile = draft.kind === 'email' && draft.files[0];
    if (emailFile) {
      draft.text = await readEmailFile(emailFile);
      if (openedAt !== epoch) throw Error('This shared draft is unavailable for this account.');
      draft.files = [];
    }
    if (emailFile || (!draft.scope && scope)) {
      draft.scope = scope;
      await localSet('draft:' + id, draft);
    }
    return draft;
  },
  removeDraft: (id) => localDelete('draft:' + id),
};
window.addEventListener('online', () => {
  state.online = true;
  notify();
  void drain();
});
window.addEventListener('offline', () => {
  state.online = false;
  notify();
});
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
  if (state.pending.length) void drain();
}, 15000);
if ('serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js', { type: 'module' }).catch(errorNotice);
boot().catch(errorNotice);
