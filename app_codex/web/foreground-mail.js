import { localGet, localSet, localDelete, updateLocal, removeLocalIf } from './local.js';
import { GmailRequestError } from './gmail-mailbox.js';
import { ReaderRequestError } from '../shared/ai-extract.js';
import { countMailResult, newMailCounts } from './sync-reports.js';

const interval = 5 * 60 * 1000;

// The checkpoint and optional device grant stay in this browser's IndexedDB.
export function foregroundMail({ gmail, online, visible, receive, changed, waitingForReader, completed, failed }) {
  const tabs = new BroadcastChannel('kinday-foreground-mail');
  let key = '', owner = '', address = '', saved, timer, run, loading, readVersion = 0;
  let status = {}, connectionAttempt, connectionError = '', pageExamples, lastFailure = '';
  function publish(extra = {}) {
    status = {enabled:Boolean(saved), lastChecked:saved?.lastChecked || 0, lastCheckEmpty:saved?.lastCheckEmpty, lastBatch:saved?.lastBatch,
      remembered:Boolean(saved?.remember && saved.remember.owner === owner),
      reconnect:Boolean(saved && !gmail.authorized), connecting:Boolean(connectionAttempt), connectionError:gmail.authorized ? '' : connectionError, ...extra};
    changed(status);
  }
  function cancel() {
    clearTimeout(timer);
    run?.abort();
    run = null;
  }
  function schedule(delay) {
    clearTimeout(timer);
    if (key && saved && visible() && online() && gmail.authorized)
      timer = setTimeout(() => { void check(); }, Math.max(0,delay));
  }
  const binding = (record, opt) => JSON.stringify([key, owner, record.id, opt.id]);
  // Change only the grant, even if a different tab advanced the mail checkpoint.
  async function editRemember(current, recordId, change) {
    const user = owner;
    const outcome = await updateLocal(current, record => {
      if (key !== current || owner !== user || !record || record.id !== recordId)
        throw new DOMException('The active mailbox changed.', 'AbortError');
      const remember = change(record.remember);
      return {data:{...record, remember}, result:remember !== record.remember};
    });
    if (key === current && owner === user && saved?.id === recordId) saved = outcome.data;
    if (outcome.result) tabs.postMessage(current);
    return outcome.data;
  }
  async function load(current) {
    const version = ++readVersion;
    let record = await localGet(current);
    const active = () => key === current && version === readVersion;
    if (!active()) return;
    const opt = record?.remember;
    if (opt?.owner === owner && opt.grant) {
      const usable = await gmail.restoreAccess(opt.grant, binding(record,opt), active);
      if (!active()) return;
      if (!usable) record = await editRemember(current, record.id, latest =>
        latest?.grant?.id === opt.grant.id ? {...latest, grant:null} : latest);
    }
    if (!active()) return;
    saved = record;
    publish();
    schedule(0);
  }
  function paused() {
    publish();
    const grant = saved?.remember?.grant;
    if (grant && grant.until <= Date.now()) {
      void editRemember(key, saved.id, opt => opt?.grant?.id === grant.id ? {...opt, grant:null} : opt)
        .catch(() => {}); // The next load also discards expired grants.
    }
  }
  function startLoad(current) {
    const pending = load(current).catch(() => {
      if (key === current) publish({error:'Could not read the Gmail settings on this device.'});
    }).finally(() => { if (loading === pending) loading = null; });
    loading = pending;
  }
  function select(current, user = '', mailbox = '') {
    if (key === current && owner === user && address === mailbox) return;
    if (key && saved?.remember) {
      const previous = key, id = saved.id;
      // Leaving this household or losing owner access also removes its saved key.
      void removeLocalIf(previous, record => record?.id === id && Boolean(record.remember))
        .then(removed => { if (removed) tabs.postMessage(previous); }).catch(() => {});
    }
    cancel();
    pageExamples = null;
    lastFailure = '';
    key = current; owner = user; address = mailbox; saved = null; loading = null; connectionAttempt = null; connectionError = '';
    publish();
    if (current) startLoad(current);
  }
  tabs.onmessage = ({data}) => {
    if (!key || (data !== key && data?.key !== key)) return;
    if (data.rejected) gmail.dropAccess(data.rejected);
    cancel(); startLoad(key);
  };
  async function check(manual = false) {
    if (!key || !saved || !visible() || !online() || run) return;
    if (!gmail.authorized) { paused(); return; }
    const current = key, before = saved, control = new AbortController();
    run = control;
    clearTimeout(timer);
    const active = () => !control.signal.aborted && key === current && visible() && online();
    let delay = interval;
    try {
      publish({running:true});
      const latest = await localGet(current);
      if (!active()) return;
      if (!latest || latest.id !== before.id) { saved = latest; return; }
      const waiting = await waitingForReader?.();
      if (!active()) return;
      if (waiting) {
        publish({waitingForReader:waiting});
        const detail = 'Open Import reader to restore your ' + (waiting === 'anthropic' ? 'Claude' : 'OpenAI') + ' key. New mail is waiting for the next check.';
        if (lastFailure !== detail) failed?.(detail);
        lastFailure = detail;
        return;
      }
      const end = latest.end || Math.floor(Date.now()/1000)*1000;
      if (end <= latest.from) return;
      const window = {from:latest.from,end,pageToken:latest.pageToken || ''};
      let checkpoint, finished;
      try {
        const batch = {...newMailCounts(),...latest.batch};
        const examples = latest.pageToken && pageExamples?.end === end ? [...pageExamples.examples] : [];
        const pageToken = await gmail.poll(window, async (message, authorized = () => true) => {
          const canApply = () => active() && authorized();
          if (!canApply()) return;
          const result = await receive(message,canApply,undefined,undefined,control.signal);
          if (!result) return;
          countMailResult(batch,result);
          examples.push(...(result.examples || []).slice(0,4-examples.length));
        },control.signal);
        if (active()) pageExamples = pageToken ? {end,examples} : null;
        if (!pageToken && (batch.checked || manual)) finished = {batch,examples};
        checkpoint = pageToken ? {...latest,end,pageToken,batch} : {id:latest.id,from:end,lastChecked:Date.now(),
          lastCheckEmpty:batch.checked === 0, lastBatch:batch.checked ? {...batch,at:Date.now()} : latest.lastBatch};
      } catch (error) {
        // Gmail can retire a saved page token. Replay that bounded window.
        if (!(error instanceof GmailRequestError) || error.resource !== 'messages' || error.status !== 400 || !window.pageToken) throw error;
        checkpoint = {...latest,end,pageToken:'',batch:undefined};
      }
      if (!active()) return;
      const outcome = await updateLocal(current, record => {
        if (!active() || !record || record.id !== latest.id) throw new DOMException('Check stopped','AbortError');
        const samePage = record.from === latest.from && record.pageToken === latest.pageToken && record.end === latest.end;
        return {data:samePage ? {...checkpoint, remember:record.remember} : record, result:samePage};
      });
      if (!active()) return;
      saved = outcome.data;
      lastFailure = '';
      if (outcome.result && finished) completed?.(finished.batch,finished.examples);
      if (saved.end) delay = 1000;
    } catch (error) {
      if (active() && error.name !== 'AbortError') {
        if (error instanceof GmailRequestError && error.reconnect) {
          connectionError = error.message;
          publish();
        } else {
          const detail = error instanceof ReaderRequestError ? error.message + ' This email is waiting for the next check.' :
            error instanceof GmailRequestError ? error.message : 'Samdag could not finish processing this check. It will retry from the same point.';
          publish({error:detail});
          if (lastFailure !== detail) failed?.(detail);
          lastFailure = detail;
        }
        return;
      }
    } finally {
      if (run === control) {
        run = null;
        if ((!status.error && !status.waitingForReader) || status.running) publish();
        schedule(delay);
      }
    }
  }
  return {
    select,
    get restoring() { return loading; },
    async setRemember(enabled) {
      const current = key, record = saved;
      if (!current || !record || !owner) throw Error('Turn on Gmail checks in the connected household first.');
      const opt = enabled ? {id:crypto.randomUUID(), owner} : null;
      if (opt) opt.grant = await gmail.sealAccess(binding(record,opt));
      await editRemember(current, record.id, () => opt);
      publish();
    },
    async accessChanged(rejected) {
      const current = key, record = saved, opt = record?.remember;
      if (!opt || opt.owner !== owner) return;
      const grant = rejected ? null : await gmail.sealAccess(binding(record,opt));
      await editRemember(current, record.id, latest => {
        if (latest?.id !== opt.id || (rejected ? latest.grant?.id !== rejected : !grant || gmail.grantId !== grant.id)) return latest;
        return {...latest, grant};
      });
      if (rejected) tabs.postMessage({key:current, rejected});
      publish();
    },
    async enable(authorize) {
      const current = key;
      if (!current) throw Error('Open the connected family mailbox.');
      if (loading) await loading;
      if (key !== current) throw Error('The active mailbox changed.');
      if (!gmail.authorized) {
        if (connectionAttempt) return;
        const attempt = Symbol();
        connectionAttempt = attempt; connectionError = '';
        publish();
        try {
          await authorize();
          if (connectionAttempt !== attempt) return;
        } catch (error) {
          if (connectionAttempt === attempt) connectionError = error.message;
          return;
        } finally {
          if (connectionAttempt === attempt) { connectionAttempt = null; publish(); }
        }
      }
      await loading;
      if (key !== current) throw Error('The active mailbox changed.');
      if (!saved) {
        const record = {id:crypto.randomUUID(),from:Math.floor(Date.now()/1000)*1000,lastChecked:0};
        await localSet(current,record);
        if (key !== current) return;
        saved = record;
        tabs.postMessage(key);
      }
      publish();
      void check(true);
    },
    async disable() {
      const current = key;
      if (!current) return;
      readVersion++; cancel(); saved = null; connectionAttempt = null; connectionError = ''; publish();
      await localDelete(current);
      tabs.postMessage(current);
    },
    resume() {
      if (!saved) return;
      if (!visible() || !online()) { cancel(); publish(); return; }
      if (!gmail.authorized) paused();
      else schedule(0);
    },
  };
}
