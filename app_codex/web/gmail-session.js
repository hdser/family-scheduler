import { GmailRequestError, readAutomaticPage, existingGmailAddress, gmailMailboxProfile, listGmailMessages, newGmailAddress, readGmailMessage } from './gmail-mailbox.js';
import { isFamilyGmailAddress } from '../shared/gmail-approval.js';

const gmailScope = 'https://www.googleapis.com/auth/gmail.readonly';
let loading;
export function loadGmailConsent() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  if (!loading) loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); loading = null; reject(Error('Google sign-in could not load. Check your connection and try again.')); };
    document.head.append(script);
  });
  return loading;
}

function requestToken(clientId, mailbox) {
  return new Promise((resolve, reject) => {
    const oauth = globalThis.google.accounts.oauth2;
    const client = oauth.initTokenClient({
      client_id: clientId, scope: gmailScope, include_granted_scopes: false,
      ...(mailbox ? { login_hint: mailbox } : {}),
      callback: result => {
        if (!result.access_token || result.error || !oauth.hasGrantedAllScopes(result, gmailScope))
          reject(Error('Google read access is needed to review forwarded mail.'));
        else resolve({ value: result.access_token, until: Date.now() + Number(result.expires_in) * 1000 - 30000 });
      },
      error_callback: () => reject(Error('The Google window closed or could not open. Tap Connect and try again.')),
    });
    client.requestAccessToken({ prompt: mailbox ? '' : 'select_account' });
  });
}

// The token and message IDs live only within the active signed-in household session.
export function gmailSession(clientId, isMember) {
  let token, address = '', mailbox = '', generation = 0, sources = [];
  const hidden = new Set(), applied = new Map(), reviewed = new Set();
  function clear() {
    generation++;
    token = null; address = ''; mailbox = ''; sources = []; hidden.clear(); applied.clear(); reviewed.clear();
  }
  function ensure(current) {
    if (generation !== current) throw Error('The active mailbox changed. Open Email forwarding again.');
  }
  async function authorize(householdId, current, existingTag) {
    await loadGmailConsent();
    ensure(current);
    const fresh = await requestToken(clientId, mailbox);
    ensure(current);
    const account = await gmailMailboxProfile(fresh.value);
    ensure(current);
    if (mailbox && account.split('@')[0].replaceAll('.', '') !== mailbox.split('@')[0].replaceAll('.', '')) throw Error('Choose the Gmail account connected to this family address.');
    if (existingTag) {
      const requested = existingGmailAddress(account, existingTag);
      if (address && requested !== address) throw Error('Disconnect the existing family address before choosing another tag.');
      address = requested;
    } else if (!address) {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(['Team Sheet family mail v1', householdId, account].join('\n')));
      ensure(current);
      const tag = Array.from(new Uint8Array(bytes).slice(0, 12), n => n.toString(16).padStart(2, '0')).join('');
      address = newGmailAddress(account, tag);
    }
    mailbox = account;
    token = fresh;
  }
  async function gmailRequest(operation, current) {
    try { return await operation(); }
    catch (error) {
      if (current === generation && error instanceof GmailRequestError && error.reconnect) token = null;
      throw error;
    }
  }
  async function access(householdId, current) {
    if (!address) throw Error('Connect the family Gmail account first.');
    if (!token || Date.now() >= token.until) await authorize(householdId, current);
    ensure(current);
    return token.value;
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
      const current = ++generation;
      await authorize(householdId, current, existingTag);
      ensure(current);
    },
    get authorized() { return Boolean(token && Date.now() < token.until); },
    async poll(window, onMessage, signal) {
      const current = generation;
      if (!token || Date.now() >= token.until) throw Object.assign(Error('Reconnect Gmail to resume checks.'), {status:401});
      const next = await gmailRequest(() => readAutomaticPage(token.value,address,window,async message => {
        ensure(current);
        signal.throwIfAborted();
        await onMessage(message, () => generation === current);
      },signal,isMember,sources),current);
      ensure(current);
      return next;
    },
    async list(householdId, pageToken = '') {
      const current = generation, value = await access(householdId, current);
      const page = await gmailRequest(() => listGmailMessages(value, address, { pageToken, sources }), current);
      ensure(current);
      return { ...page, hasMatches:page.messages.length > 0,
        messages:page.messages.filter(row => !hidden.has(row.id)) };
    },
    async read(householdId, id) {
      const current = generation, value = await access(householdId, current);
      const row = await gmailRequest(() => readGmailMessage(value, address, id, sources), current);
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
        applied.set(id, {label, action:target && (target.collection === 'events' ? 'event' : 'task'), id:target?.id});
      reviewed.delete(id);
    },
    scheduleReset() { applied.clear(); },
  };
}
