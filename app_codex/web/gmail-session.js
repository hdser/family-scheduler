import { GmailRequestError, readAutomaticPage, existingGmailAddress, gmailMailboxProfile, listGmailMessages, newGmailAddress, readGmailMessage } from './gmail-mailbox.js';
import { isFamilyGmailAddress } from '../shared/gmail-approval.js';
import { newDeviceKey, encryptDeviceData, decryptDeviceData } from './private-device.js';

const gmailScope = 'https://www.googleapis.com/auth/gmail.readonly';
let loading;
export function loadGmailConsent() {
  if (globalThis.google?.accounts?.oauth2?.initTokenClient) return Promise.resolve();
  if (!loading) loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.referrerPolicy = 'strict-origin';
    const failed = () => {
      clearTimeout(timeout);
      script.onload = script.onerror = null;
      script.remove();
      loading = null;
      reject(Error('Google sign-in could not load. Check your connection and try again.'));
    };
    const timeout = setTimeout(failed, 15000);
    script.onload = () => {
      clearTimeout(timeout);
      if (globalThis.google?.accounts?.oauth2?.initTokenClient) resolve();
      else failed();
    };
    script.onerror = failed;
    document.head.append(script);
  });
  return loading;
}

function requestToken(clientId, mailbox, reconnect) {
  let timeout;
  return new Promise((resolve, reject) => {
    const oauth = globalThis.google.accounts.oauth2;
    const client = oauth.initTokenClient({
      client_id: clientId, scope: gmailScope, include_granted_scopes: false,
      ...(mailbox ? { login_hint: mailbox } : {}),
      callback: result => {
        if (result.error === 'access_denied' || (!result.error && result.access_token && !oauth.hasGrantedAllScopes(result, gmailScope)))
          return reject(Error('Gmail read access was not granted. On the Google screen, allow KinDay to view your email.'));
        if (result.error || !result.access_token)
          return reject(Error('Google could not finish connecting the account. Try again with the Gmail account linked to this family.'));
        const lifetime = Number(result.expires_in) * 1000;
        if (!Number.isFinite(lifetime) || lifetime <= 0)
          return reject(Error('Google returned an expired or incomplete session. Please connect again.'));
        resolve({ value: result.access_token, until: Date.now() + lifetime });
      },
      error_callback: error => reject(Error(error?.type === 'popup_failed_to_open'
        ? 'The Google window was blocked. Allow pop-ups for KinDay in your browser and try again.'
        : error?.type === 'popup_closed' ? 'The Google window closed before you finished. Open it again and complete the Google prompt.'
        : 'KinDay lost contact with the Google window. Open the connection again.')),
    });
    timeout = setTimeout(() => reject(Error('Google did not return to KinDay. Reopen the connection to finish.')), 120000);
    client.requestAccessToken({ prompt: reconnect ? 'consent' : mailbox ? '' : 'select_account' });
  }).finally(() => clearTimeout(timeout));
}

export function gmailSession(clientId, isMember, accessChanged) {
  let token, address = '', mailbox = '', generation = 0, mailboxVersion = 0, sources = [];
  const hidden = new Set(), applied = new Map(), reviewed = new Set();
  function clear() {
    generation++; mailboxVersion++;
    token = null; address = ''; mailbox = ''; sources = []; hidden.clear(); applied.clear(); reviewed.clear();
  }
  function ensure(current) {
    if (generation !== current) throw Error('The active mailbox changed. Open Email forwarding again.');
  }
  async function authorize(householdId, existingTag, reconnect = false) {
    const version = mailboxVersion;
    function sameMailbox() {
      if (version !== mailboxVersion) throw Error('The active mailbox changed. Open Email forwarding again.');
    }
    if (!globalThis.google?.accounts?.oauth2?.initTokenClient) {
      await loadGmailConsent();
      sameMailbox();
      if (globalThis.navigator?.userActivation?.isActive === false)
        throw Error('Google sign-in is ready. Tap again to open the Google window.');
    }
    const fresh = await requestToken(clientId, mailbox, reconnect);
    sameMailbox();
    const account = await gmailMailboxProfile(fresh.value);
    sameMailbox();
    if (mailbox && account.split('@')[0].replaceAll('.', '') !== mailbox.split('@')[0].replaceAll('.', '')) throw Error('Choose the Gmail account connected to this family address.');
    if (existingTag) {
      const requested = existingGmailAddress(account, existingTag);
      if (address && requested !== address) throw Error('Disconnect the existing family address before choosing another tag.');
      address = requested;
    } else if (!address) {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(['Team Sheet family mail v1', householdId, account].join('\n')));
      sameMailbox();
      const tag = Array.from(new Uint8Array(bytes).slice(0, 12), n => n.toString(16).padStart(2, '0')).join('');
      address = newGmailAddress(account, tag);
    }
    mailbox = account;
    token = {...fresh, id:crypto.randomUUID()};
    await accessChanged?.();
  }
  async function gmailRequest(operation, current, grant) {
    try { return await operation(); }
    catch (error) {
      if (error instanceof GmailRequestError && error.reconnect) {
        if (current !== generation || grant !== token) throw new DOMException('The Gmail session changed.', 'AbortError');
        token = null;
        await accessChanged?.(grant.id);
      }
      throw error;
    }
  }
  async function access(householdId, current) {
    if (!address) throw Error('Connect the family Gmail account first.');
    if (!token || Date.now() >= token.until) await authorize(householdId);
    ensure(current);
    return token;
  }
  return {
    clear,
    setSources(selected) {
      if (sources.length === selected.length && sources.every((s,i) => s === selected[i])) return;
      generation++;
      sources = [...selected];
      reviewed.clear();
    },
    restore(saved) {
      if (address === saved?.address || !isFamilyGmailAddress(saved?.address)) return;
      clear();
      address = saved.address;
      mailbox = address.split('+')[0] + '@gmail.com';
    },
    get settings() { return address ? { status: 'connected', address } : null; },
    get sources() { return [...sources]; },
    async connect(householdId, existingTag = '') {
      generation++; mailboxVersion++;
      await authorize(householdId, existingTag, Boolean(mailbox));
    },
    get authorized() { return Boolean(token && Date.now() < token.until); },
    get grantId() { return this.authorized ? token.id : null; },
    dropAccess(id) { if (id && token?.id === id) token = null; },
    async sealAccess(context) {
      if (!this.authorized) return null;
      const grant = token, binding = [context, clientId, address];
      const key = await newDeviceKey();
      const sealed = await encryptDeviceData(key, {binding, grant});
      return grant === token && this.authorized ? {key, ...sealed, until:grant.until, id:grant.id} : null;
    },
    async restoreAccess(saved, context, active) {
      if (!address || !saved || !Number.isFinite(saved.until) || saved.until <= Date.now()) return false;
      const version = mailboxVersion, expected = JSON.stringify([context, clientId, address]);
      try {
        const {binding, grant} = await decryptDeviceData(saved);
        if (version !== mailboxVersion || !active() || expected !== JSON.stringify(binding) ||
            !grant.id || grant.id !== saved.id || typeof grant.value !== 'string' || !grant.value ||
            grant.until !== saved.until || grant.until <= Date.now()) return false;
        if (!this.authorized) token = grant;
        return true;
      } catch { return false; }
    },
    async poll(window, onMessage, signal) {
      const current = generation, grant = token;
      if (!grant || Date.now() >= grant.until) throw Object.assign(Error('Reconnect Gmail to resume checks.'), {status:401});
      const next = await gmailRequest(() => readAutomaticPage(grant.value,address,window,async message => {
        ensure(current);
        signal.throwIfAborted();
        await onMessage(message, () => generation === current);
      },signal,isMember,sources),current,grant);
      ensure(current);
      return next;
    },
    async list(householdId, pageToken = '') {
      const current = generation, grant = await access(householdId, current);
      const page = await gmailRequest(() => listGmailMessages(grant.value, address, { pageToken, sources }), current, grant);
      ensure(current);
      return { ...page, hasMatches:page.messages.length > 0,
        messages:page.messages.filter(row => !hidden.has(row.id)) };
    },
    async scanWeek(householdId, onMessage, signal) {
      const current = generation, grant = await access(householdId,current);
      const end = Date.now(), from = end - 7 * 24 * 60 * 60 * 1000;
      const seen = new Set(), pages = new Set();
      const active = () => generation === current && !signal.aborted;
      let pageToken = '';
      do {
        signal.throwIfAborted();
        ensure(current);
        if (pages.has(pageToken)) throw Error('Gmail repeated a page of results. Run the scan again.');
        pages.add(pageToken);
        pageToken = await gmailRequest(() => readAutomaticPage(grant.value,address,{from,end,pageToken},async message => {
          signal.throwIfAborted();
          ensure(current);
          if (seen.has(message.id) || hidden.has(message.id)) return;
          seen.add(message.id);
          await onMessage(message,active);
        },signal,isMember,sources,true),current,grant);
      } while (pageToken);
      signal.throwIfAborted();
      ensure(current);
    },
    async read(householdId, id) {
      const current = generation, grant = await access(householdId, current);
      const row = await gmailRequest(() => readGmailMessage(grant.value, address, id, sources), current, grant);
      ensure(current);
      reviewed.add(row.id);
      return {text:'Subject: ' + row.subject + '\nDate: ' + row.receivedAt + '\n\n' + row.text,sender:row.sender};
    },
    hasRead(id) { return reviewed.has(id); },
    hide(id) { hidden.add(id); reviewed.delete(id); },
    outcome(id) { return applied.get(id); },
    markApplied(id, label, rows) {
      const target = rows.find(row => row.collection === 'events') || rows.find(row => row.collection === 'todos');
      if (!applied.has(id) || label !== 'Already on the schedule')
        applied.set(id, {label, action:target && (target.collection === 'events' ? 'event' : 'task'), id:target?.id,
          items:rows.map(({collection,id}) => ({collection,id}))});
      reviewed.delete(id);
    },
    scheduleReset() { applied.clear(); },
  };
}
