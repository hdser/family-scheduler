import { connectCalendars, googleCalendarApi, writableCalendars, syncCalendar } from './google-calendar.js';
import { localGet, localSet, localDelete } from './local.js';

export function calendarConnection({clientId, readAgenda, visible, changed, completed}) {
  let key = '', auth, calendars = [], saved, timer, error = '', last, generation = 0, pending, loading, saving = false;
  let controller = new AbortController(), enabled = false;
  const styleCaches = new Map();
  const tabs = new BroadcastChannel('kinday-google-calendar');
  const authorized = () => auth && auth.expires > Date.now();
  function publish() {
    changed({connected:Boolean(authorized()), calendars:calendars.map(({value,name}) => ({value,name})), saved,
      running:Boolean(pending), enabled:enabled && Boolean(authorized()), error,last});
  }
  function stopRequests() {
    generation++;
    controller.abort(); controller = new AbortController();
    clearTimeout(timer);
    pending = null;
    enabled = false;
    styleCaches.clear();
  }
  function schedule(delay) {
    clearTimeout(timer);
    if (key && saved && enabled && authorized() && visible()) timer = setTimeout(() => { void run().catch(() => {}); },delay);
  }
  function destinations(choice) {
    const targets = [];
    for (const type of ['family','work']) {
      if (!choice[type]) continue;
      const calendar = calendars.find(c => c.value === choice[type]);
      if (!calendar) throw Error('The saved calendar is unavailable in this account. Choose a writable calendar.');
      if (!styleCaches.has(calendar.value)) styleCaches.set(calendar.value,{});
      targets.push({type,calendarId:calendar.id,calendarZone:calendar.timezone,reminderChoice:choice.reminders,personId:type === 'work' ? choice.person : '',styleCache:styleCaches.get(calendar.value)});
    }
    if (!targets.length) throw Error('Choose a family or work calendar.');
    if (choice.work && !choice.person) throw Error('Choose the person whose work shifts to sync.');
    return targets;
  }
  async function run(manual = false) {
    if (pending) return pending;
    if (!key || !saved || !enabled || !authorized()) { publish(); throw Error('Reconnect Google Calendar and confirm the destinations to sync.'); }
    if (!visible()) throw Error('Open KinDay while online to sync.');
    const current = generation, signal = controller.signal, choice = saved;
    const api = googleCalendarApi(auth.token,signal);
    const results = [], previousError = error;
    pending = (async () => {
      const targets = destinations(choice);
      const data = await readAgenda();
      signal.throwIfAborted();
      if (choice.work && !data.people.some(p => p.id === choice.person)) throw Error('Choose a current family member for the work calendar.');
      for (const target of targets) {
        const stats = {type:target.type,added:0,updated:0,removed:0,board:0,examples:[]};
        results.push(stats);
        await syncCalendar(api,data,{...target,stats});
      }
      if (current === generation) {
        last = {at:Date.now(),results}; error = '';
        if (manual || previousError || results.some(r => r.added || r.updated || r.removed)) completed?.(results,false);
      }
    })();
    error = ''; publish();
    try { await pending; }
    catch (e) {
      if (current === generation) {
        error = e.message;
        if (e.status === 401) auth = null;
        if (manual || previousError !== error || results.some(r => r.added || r.updated || r.removed)) completed?.(results,true);
      }
      throw e;
    } finally { if (current === generation) { pending = null; publish(); schedule(300000); } }
  }
  function loadSaved() {
    const current = generation;
    return key ? localGet(key).then(value => {
      if (current === generation) { saved = value || null; publish(); }
    }).catch(() => {}) : Promise.resolve();
  }
  tabs.onmessage = ({data}) => {
    if (!key || data !== key) return;
    stopRequests(); auth = null; saved = null; last = null; calendars = []; error = ''; saving = false;
    loading = loadSaved(); publish();
  };
  return {
    select(scope) {
      const next = scope ? 'google-calendar:' + scope : '';
      if (next === key) return;
      stopRequests(); key = next; auth = null; calendars = []; saved = null; last = null; error = ''; saving = false;
      loading = loadSaved();
      publish();
    },
    async connect() {
      if (!key) throw Error('Open this household as its owner.');
      stopRequests(); auth = null; error = ''; saving = false;
      const current = generation, signal = controller.signal;
      loading = loadSaved();
      const fresh = await connectCalendars(clientId);
      await loading;
      signal.throwIfAborted();
      const choices = await writableCalendars(googleCalendarApi(fresh.token,signal));
      signal.throwIfAborted();
      if (current !== generation) return;
      calendars = choices; auth = fresh; error = ''; publish();
      // Even on reconnect, a parent confirms the destinations before the next write.
    },
    async start(choice) {
      if (!key || !authorized()) throw Error('Connect Google Calendar first.');
      if (pending || saving) throw Error('Wait for the current sync to finish.');
      destinations(choice);
      const current = generation;
      saving = true;
      try {
        await localSet(key,choice);
        if (generation !== current) return;
        saved = choice; enabled = true; tabs.postMessage(key);
        await run(true);
      } finally { if (generation === current) saving = false; }
    },
    run,
    async stop() {
      if (!key) throw Error('Open the connected household first.');
      const previous = key;
      stopRequests(); saved = null; auth = null; calendars = []; last = null; error = ''; saving = false; publish();
      await localDelete(previous);
      tabs.postMessage(previous);
    },
    resume() { if (!pending) { publish(); schedule(1000); } },
  };
}
