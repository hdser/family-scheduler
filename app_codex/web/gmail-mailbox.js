import { approvedDirectNotice, approvedForward, familyMailQuery, isFamilyForward, isFamilyGmailAddress } from '../shared/gmail-approval.js';
import { addressParser, decodeWords } from 'postal-mime';
import { plainBody } from './email-file.js';

const api = 'https://gmail.googleapis.com/gmail/v1/users/me/';
const pageSize = 20;
const bodyLimit = 200000;

function personalMailbox(value) {
  const mailbox = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[a-z0-9]+(?:\.[a-z0-9]+)*@gmail\.com$/u.test(mailbox) || mailbox.split('@')[0].replaceAll('.', '').length > 30)
    throw Error('Choose a personal Gmail account ending in @gmail.com.');
  return mailbox;
}

export function newGmailAddress(mailbox, tag) {
  const local = personalMailbox(mailbox).split('@')[0];
  if (tag === undefined) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    tag = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }
  if (!/^[a-f0-9]{24}$/u.test(tag)) throw Error('Reconnect Gmail to create the household address.');
  return (local.length > 30 ? local.replaceAll('.', '') : local) + '+kinday-' + tag.slice(0, 12) + '@gmail.com';
}

export function existingGmailAddress(mailbox, tag) {
  const local = personalMailbox(mailbox).split('@')[0];
  const address = local + '+' + tag.trim().replace(/^\+/, '').toLowerCase() + '@gmail.com';
  if (!isFamilyGmailAddress(address)) throw Error('Enter only the Gmail tag, such as board. Use up to 48 letters, digits, dots, underscores or hyphens, starting with a letter or digit.');
  return address;
}

function taggedAddress(value) {
  const address = value?.toLowerCase();
  if (!isFamilyGmailAddress(address)) throw Error('Reconnect Gmail to check the household address.');
  return address;
}

export class GmailRequestError extends Error {
  constructor(message, status, resource) {
    super(message);
    this.status = status;
    this.resource = resource;
  }
}

async function gmailGet(token, path, params, signal) {
  if (typeof token !== 'string' || !token.trim()) throw Error('Connect Gmail to read forwarded emails.');
  const url = new URL(path, api);
  url.search = params.toString();
  let response;
  try {
    response = await fetch(url, { signal, headers: { Authorization: 'Bearer ' + token }, credentials: 'omit',
      cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new GmailRequestError('Could not reach Gmail. Check your connection and try again.', 0, path);
  }
  if (!response.ok) {
    let message = 'Gmail could not load your forwarded emails. Try again.';
    let reconnect = response.status === 401;
    if (response.status === 401) message = 'Your Gmail connection expired. Reconnect Gmail to continue.';
    if (response.status === 403) {
      const {error} = await response.json().catch(() => ({})) || {};
      const reasons = [...(Array.isArray(error?.errors) ? error.errors : []), ...(Array.isArray(error?.details) ? error.details : [])].map(item => item?.reason);
      reconnect = reasons.some(r => ['insufficientPermissions','ACCESS_TOKEN_SCOPE_INSUFFICIENT'].includes(r));
      message = reconnect ? 'Reconnect Gmail and allow read access to resume checks.' : 'Google declined the Gmail request. Check that Gmail access is allowed.';
      if (reasons.some(r => ['userRateLimitExceeded','rateLimitExceeded','dailyLimitExceeded'].includes(r)))
        message = 'Gmail has reached a request limit. Try again later.';
    }
    if (response.status === 404) message = 'This email is no longer available.';
    if (response.status === 429) message = 'Gmail is busy. Try again in a moment.';
    if (response.status >= 500) message = 'Gmail is temporarily unavailable. KinDay will retry.';
    throw Object.assign(new GmailRequestError(message, response.status, path), {reconnect});
  }
  // An empty search with a partial fields projection can return no body at all.
  if (response.status === 204 && path === 'messages') return { messages: [] };
  try {
    const data = await response.json();
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch (error) {
    if (error.name === 'AbortError') throw error;
  }
  throw new GmailRequestError('Gmail returned an incomplete response. Try again.', response.status, path);
}

export async function gmailMailboxProfile(token) {
  const profile = await gmailGet(token, 'profile', new URLSearchParams({ fields: 'emailAddress' }));
  return personalMailbox(profile.emailAddress);
}

function messagePath(id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/u.test(id)) throw Error('Select a forwarded email.');
  return 'messages/' + id;
}

function matchingSummary(message, id, address, sources) {
  if (message.id !== id || message.labelIds?.some(label => ['SPAM', 'TRASH', 'DRAFT'].includes(label))) return null;
  const headers = message.payload?.headers || [];
  const addressed = headers.some(header => ['to', 'cc', 'delivered-to'].includes(header.name.toLowerCase()) &&
    addressParser(header.value, { flatten: true }).some(entry => entry.address?.toLowerCase() === address));
  if (!addressed && !approvedDirectNotice(message, sources)) return null;
  const subject = headers.find(header => header.name.toLowerCase() === 'subject')?.value || '';
  const date = new Date(Number(message.internalDate));
  return { id, subject: decodeWords(subject).replace(/[\r\n]+/gu, ' ').trim(),
    receivedAt: Number.isFinite(date.valueOf()) ? date.toISOString() : '' };
}

async function metadata(token, address, id, sources) {
  const params = new URLSearchParams({ format: 'metadata', fields: 'id,internalDate,labelIds,payload(headers)' });
  for (const header of ['To', 'Cc', 'Delivered-To', 'Subject']) params.append('metadataHeaders', header);
  if (sources.length) for (const header of ['From','Authentication-Results']) params.append('metadataHeaders', header);
  return matchingSummary(await gmailGet(token, messagePath(id), params), id, address, sources);
}

export async function listGmailMessages(token, value, { pageToken = '', since, sources = [] } = {}) {
  const address = taggedAddress(value);
  let q = familyMailQuery(address, sources);
  if (since !== undefined && since !== '') {
    const date = new Date(since);
    if (!Number.isFinite(date.valueOf())) throw Error('Choose a valid date for the Gmail search.');
    q += ' after:' + Math.floor(date.valueOf() / 1000);
  }
  const params = new URLSearchParams({ q, maxResults: String(pageSize), fields: 'messages(id),nextPageToken' });
  if (pageToken) params.set('pageToken', pageToken);
  const page = await gmailGet(token, 'messages', params);
  const ids = [...new Set((page.messages || []).slice(0, pageSize).map(item => item.id))];
  const messages = [];
  // Gmail search can match an alias more broadly than the literal recipient.
  // Only release a subject after checking the headers of that individual message.
  for (let i = 0; i < ids.length; i += 4) {
    const batch = await Promise.all(ids.slice(i, i + 4).map(async id => {
      try { return await metadata(token, address, id, sources); }
      catch (error) { if (error.status === 404) return null; throw error; }
    }));
    messages.push(...batch.filter(Boolean));
  }
  return { messages, nextPageToken: page.nextPageToken || '' };
}

function partsText(part, depth = 0) {
  if (!part || depth > 30 || part.filename || part.body?.attachmentId) return [];
  const headers = part.headers || [];
  if (headers.some(h => h.name.toLowerCase() === 'content-disposition' && /^\s*attachment\b/iu.test(h.value))) return [];
  const type = (part.mimeType || '').toLowerCase();
  if (type.startsWith('multipart/')) {
    const sections = (part.parts || []).flatMap(child => partsText(child, depth + 1));
    if (type === 'multipart/alternative') {
      const preferred = sections.find(section => section.type === 'text/plain') || sections[0];
      return preferred ? [preferred] : [];
    }
    return sections;
  }
  if (!['text/plain', 'text/html'].includes(type) || !part.body?.data) return [];
  if (part.body.data.length > 4 * bodyLimit) throw Error('This email is too long to review.');
  const binary = atob(part.body.data.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const contentType = headers.find(h => h.name.toLowerCase() === 'content-type')?.value || '';
  const charset = contentType.match(/\bcharset\s*=\s*["']?([\w.-]+)/iu)?.[1];
  let decoder;
  try { decoder = new TextDecoder(charset || 'utf-8'); } catch { decoder = new TextDecoder(); }
  const text = decoder.decode(bytes).trim();
  return text ? [{ type, text }] : [];
}

export async function readGmailMessage(token, value, id, sources = []) {
  const address = taggedAddress(value);
  if (!await metadata(token, address, id, sources)) throw Error('This email was not addressed to this household or received from an approved source.');
  const message = await gmailGet(token, messagePath(id), new URLSearchParams({ format: 'full', fields: 'id,internalDate,labelIds,payload' }));
  const summary = matchingSummary(message, id, address, sources);
  if (!summary) throw Error('This email is no longer available to this household.');
  const text = messageText(message);
  if (!text) throw Error('This email has no readable message text. If the schedule is in an image, import the image.');
  return { ...summary, text, sender:messageSender(message) };
}

function messageSender(message) {
  const from = (message.payload?.headers || []).filter(h => h.name.toLowerCase() === 'from');
  return from.length === 1 ? decodeWords(from[0].value).replace(/[\r\n]+/g,' ').slice(0,300) : '';
}

function messageText(message) {
  const text = partsText(message.payload).map(section => section.type === 'text/html' ? plainBody(section.text) : section.text)
    .filter(Boolean).join('\n\n');
  if (text.length > bodyLimit) throw Error('This email is too long to review.');
  return text;
}

// The narrow query and receipt window stay fixed across every page of a check.
export function listMailWindow(token,address,{from,end,pageToken},sources,limit,signal) {
  const q = familyMailQuery(address, sources) + ' after:' +
    (Math.floor(from / 1000) - 1) + ' before:' + Math.ceil(end / 1000);
  const params = new URLSearchParams({q,maxResults:String(limit),fields:'messages(id),nextPageToken'});
  if (pageToken) params.set('pageToken',pageToken);
  return gmailGet(token,'messages',params,signal);
}

function automaticMessageReader(token,address,{from,end},signal,isMember,sources,includeForReview,ensure) {
  let labelRequest;
  const fields = new URLSearchParams({format:'metadata',fields:'id,internalDate,labelIds,payload(headers)'});
  for (const h of ['To','Cc','Delivered-To','From','Authentication-Results']) fields.append('metadataHeaders',h);
  if (includeForReview) fields.append('metadataHeaders','Subject');
  return async id => {
    const path = messagePath(id);
    try {
      ensure();
      const meta = await gmailGet(token,path,fields,signal);
      const received = Number(meta.internalDate);
      if (meta.id !== id || !Number.isFinite(received) || received < from || received >= end) return;
      let approvedLabel;
      if (!approvedDirectNotice(meta,sources) && !approvedForward(meta,address,'',isMember)) {
        if (isFamilyForward(meta,address)) {
          ensure();
          labelRequest ||= gmailGet(token,'labels',new URLSearchParams({fields:'labels(id,name)'}),signal)
            .then(labels => labels.labels?.find(label => label.name === 'KinDay/Auto')?.id || '');
          approvedLabel = await labelRequest;
        }
        if (!approvedForward(meta,address,approvedLabel,isMember)) {
          const summary = includeForReview && matchingSummary(meta,id,address,sources);
          return summary ? {...summary,needsReview:true,reviewReason:'sender'} : undefined;
        }
      }
      ensure();
      const mail = await gmailGet(token,path,new URLSearchParams({format:'full',fields:'id,internalDate,labelIds,payload'}),signal);
      if (mail.id !== id || (!approvedDirectNotice(mail,sources) && !approvedForward(mail,address,approvedLabel,isMember))) return;
      let text;
      try { text = messageText(mail); } catch { /* Leave unreadable or oversized notices in review. */ }
      const summary = {id,receivedAt:new Date(received).toISOString(),
        subject:decodeWords(mail.payload.headers.find(h => h.name.toLowerCase() === 'subject')?.value || '')};
      return text ? {...summary,text,sender:messageSender(mail)} : {...summary,needsReview:true,reviewReason:'unreadable'};
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  };
}

export async function readAutomaticPage(token,address,window,onMessage,signal,isMember,sources = [],includeForReview = false) {
  const page = await listMailWindow(token,address,window,sources,pageSize,signal);
  const read = automaticMessageReader(token,address,window,signal,isMember,sources,includeForReview,() => signal?.throwIfAborted());
  for (const {id} of page.messages || []) {
    const candidate = await read(id);
    if (candidate) await onMessage(candidate);
  }
  return page.nextPageToken || '';
}

export async function readMailWeek(token,address,window,onMessage,signal,isMember,sources,hidden,ensure,progress) {
  const ids = new Set(), pages = new Set();
  let pageToken = '';
  do {
    ensure();
    if (pages.has(pageToken)) throw Error('Gmail repeated a page of results. Run the scan again.');
    pages.add(pageToken);
    const page = await listMailWindow(token,address,{...window,pageToken},sources,500,signal);
    ensure();
    for (const {id} of page.messages || []) if (!hidden.has(id)) ids.add(id);
    pageToken = page.nextPageToken || '';
    progress({stage:'search',found:ids.size});
  } while (pageToken);

  const messages = [...ids], total = messages.length;
  const read = automaticMessageReader(token,address,window,signal,isMember,sources,true,ensure);
  // Overlap Gmail reads, then apply in result order so matching sees earlier writes.
  const batchSize = 4;
  for (let start = 0; start < total; start += batchSize) {
    ensure();
    progress({stage:'gmail',done:start,total});
    const batch = messages.slice(start,start + batchSize).map(id => read(id).then(
      message => ({message}), error => ({error})));
    for (const [index,reading] of batch.entries()) {
      const result = await reading;
      ensure();
      const done = start + index;
      if (result.error) throw result.error;
      if (result.message) await onMessage(result.message,stage =>
        progress({stage,done,total,subject:result.message.subject}));
      ensure();
      progress({stage:'gmail',done:done + 1,total});
    }
  }
}
