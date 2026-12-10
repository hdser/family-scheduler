import { localGet, localSet, localDelete, updateLocal } from './local.js';
import { GmailRequestError } from './gmail-mailbox.js';

const interval = 5 * 60 * 1000;

// The only saved state is the opt-in and its search window. Gmail tokens stay in the
// session. An interrupted page can replay because calendar rows have stable IDs.
export function foregroundMail({ gmail, online, visible, receive, changed, waitingForReader, reviewed }) {
  const tabs = new BroadcastChannel('kinday-foreground-mail');
  let key = '', saved, timer, run, loading, readVersion = 0;
  let status = {}, connectionAttempt, connectionError = '';
  function publish(extra = {}) {
    status = {enabled:Boolean(saved), lastChecked:saved?.lastChecked || 0, lastCheckEmpty:saved?.lastCheckEmpty, lastBatch:saved?.lastBatch,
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
  async function load(current) {
    const version = ++readVersion;
    const record = await localGet(current);
    if (key !== current || version !== readVersion) return;
    saved = record;
    publish();
    schedule(0);
  }
  function select(current) {
    if (key === current) return;
    cancel();
    key = current; saved = null; connectionAttempt = null; connectionError = '';
    publish();
    loading = current ? load(current).catch(() => {
      if (key === current) publish({error:'Device storage is unavailable.'});
    }) : null;
  }
  tabs.onmessage = ({data}) => {
    if (key && data === key) { cancel(); loading = load(key).catch(() => publish({error:'Could not read the sync setting.'})); }
  };
  async function check() {
    if (!key || !saved || !visible() || !online() || run) return;
    if (!gmail.authorized) { publish(); return; }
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
      if (waiting) { publish({waitingForReader:waiting}); return; }
      const end = latest.end || Math.floor(Date.now()/1000)*1000;
      if (end <= latest.from) return;
      const window = {from:latest.from,end,pageToken:latest.pageToken || ''};
      let checkpoint, reviewBatch;
      try {
        const batch = {checked:0,added:0,unchanged:0,review:0,noItems:0,...latest.batch};
        const pageToken = await gmail.poll(window, async (message, authorized = () => true) => {
          const canApply = () => active() && authorized();
          if (!canApply()) return;
          const result = await receive(message,canApply);
          if (!result) return;
          batch.checked++;
          for (const field of ['added','unchanged','review','noItems']) batch[field] += result[field] || 0;
        },control.signal);
        if (!pageToken && batch.review) reviewBatch = batch;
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
        return {data:samePage ? checkpoint : record, result:samePage};
      });
      if (!active()) return;
      saved = outcome.data;
      if (outcome.result && reviewBatch) reviewed?.(reviewBatch.review);
      if (saved.end) delay = 1000;
    } catch (error) {
      if (active() && error.name !== 'AbortError') {
        if (error instanceof GmailRequestError && error.reconnect) {
          connectionError = error.message;
          publish();
        } else publish({error:error instanceof GmailRequestError ? error.message : 'KinDay could not finish processing this check. It will retry from the same point.'});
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
    async enable(authorize) {
      const current = key;
      if (!current) throw Error('Open the connected family mailbox.');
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
      void check();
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
      if (!gmail.authorized) publish();
      else schedule(0);
    },
  };
}
