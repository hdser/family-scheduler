import { getDomain } from 'tldts';

function plainDomain(value) {
  return value.length <= 253 && value.includes('.') &&
    value.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

// Gmail's From field also supports search expressions. Accept only literals.
export function plainMailbox(value) {
  if (typeof value !== 'string' || value.length > 254 || value !== value.trim()) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local.length <= 64 && /^[a-z0-9][a-z0-9_%&'+-]*(?:\.[a-z0-9_%&'+-]+)*$/i.test(local) &&
    plainDomain(domain);
}

const domainOptions = {allowPrivateDomains:true, extractHostname:false};
export function validGmailSource(value) {
  return plainMailbox(value) || (typeof value === 'string' && plainDomain(value) &&
    Boolean(getDomain(value,domainOptions)));
}

function covers(source, value) {
  if (source === value) return true;
  if (source.includes('@')) return false;
  const domain = value.slice(value.lastIndexOf('@') + 1);
  return domain === source || domain.endsWith('.' + source);
}

export function updateGmailSources(previous, input, remove = false) {
  const sources = Array.isArray(previous) ? previous : [];
  const entries = remove ? [input] : input.trim().split(/[,;\n]+/);
  let updated = [...sources];
  for (const entry of entries) {
    let source = entry.trim().toLowerCase();
    if (source.startsWith('@') && !source.slice(1).includes('@')) source = source.slice(1);
    if (!validGmailSource(source)) throw Error('Enter a valid sender address or domain for each entry.');
    if (remove) return sources.filter(value => value !== source);
    if (!updated.some(value => covers(value,source))) {
      updated = updated.filter(value => !covers(source,value)).concat(source);
    }
  }
  if (updated.length > 20) throw Error('A household can select up to 20 sender addresses or domains.');
  return updated.sort();
}

// Offer a shortcut when different sending hosts belong to the same organization.
export function suggestedGmailDomains(sources) {
  const hosts = new Map();
  for (const source of sources) {
    const host = source.slice(source.lastIndexOf('@') + 1), root = getDomain(host,domainOptions);
    if (!root || sources.includes(root)) continue;
    if (!hosts.has(root)) hosts.set(root,new Set());
    hosts.get(root).add(host);
  }
  return [...hosts].filter(([, values]) => values.size > 1).map(([domain]) => domain);
}

// Restrict the tag to characters that are literal in a Gmail search query.
export function isFamilyGmailAddress(value) {
  return typeof value === 'string' && /^[a-z0-9]+(?:\.[a-z0-9]+)*\+[a-z0-9][a-z0-9._-]{0,47}@gmail\.com$/u.test(value);
}

export function familyMailQuery(address, sources = []) {
  if (!isFamilyGmailAddress(address)) throw Error('Reconnect Gmail to check the household address.');
  if (sources.length > 20 || !sources.every(validGmailSource)) throw Error('Check the selected sender addresses or domains.');
  return '{' + ['to:' + address, 'cc:' + address, 'deliveredto:' + address, ...sources.map(sender => 'from:' + sender)].join(' ') + '}';
}

function singleAddress(header) {
  const raw = String(header || '')
    .trim()
    .toLowerCase();
  if (/^[^<>\s,;"]+@[^<>\s,;"]+$/.test(raw)) return raw;
  // Leave groups, lists and unusual recipient syntax for manual review.
  return /^(?:"[^"\r\n]*"|[^<>,;"\r\n]*)\s*<([^<>\s]+)>$/.exec(raw)?.[1] || '';
}
export function isMailboxOwner(header, tagged) {
  const address = singleAddress(header);
  return (
    /^[a-z0-9.]+@gmail\.com$/.test(address) &&
    address.split('@')[0].replaceAll('.', '') === tagged.split('+')[0].replaceAll('.', '')
  );
}
export function isFamilyForward(mail, address) {
  const labels = mail.labelIds || [];
  return !labels.some(l => ['SPAM','TRASH','DRAFT'].includes(l)) && (mail.payload?.headers || []).some(
    h => /^(?:to|cc|delivered-to)$/i.test(h.name) && singleAddress(h.value) === address);
}

// Use the outer From address and the receiving Gmail server’s first authentication
// result. Quoted forwarding history and display names do not identify a member.
function memberForward(headers, isMember) {
  const from = headers.filter(h => /^from$/i.test(h.name));
  if (from.length !== 1) return false;
  const sender = singleAddress(from[0].value);
  if (!sender || !isMember(sender)) return false;
  const results = headers.find(h => /^authentication-results$/i.test(h.name))?.value || '';
  const [server, ...methods] = results.toLowerCase().split(';');
  if (server.trim() !== 'mx.google.com') return false;
  const domain = sender.split('@')[1];
  const checked = methods.map(method => method.replace(/\([^()]*\)/g, ' ').trim());
  const dmarc = checked.find(method => /^dmarc=/.test(method));
  if (dmarc && !/^dmarc=none\b/.test(dmarc))
    return /^dmarc=pass\s/.test(dmarc) && /\bheader\.from=([^\s;]+)/.exec(dmarc)?.[1] === domain;
  return checked.some(result =>
    (/^dkim=pass\s/.test(result) && (/\bheader\.d=([^\s;]+)/.exec(result)?.[1] === domain ||
      /\bheader\.i=[^\s;@]*@([^\s;]+)/.exec(result)?.[1] === domain)) ||
    (/^spf=pass\s/.test(result) && /\bsmtp\.mailfrom=([^\s;]+)/.exec(result)?.[1] === sender));
}

// Gmail keeps the original label when an existing installation updates.
export function automaticLabelIds(labels = []) {
  return labels.filter(label => ['Samdag/Auto', 'KinDay/Auto'].includes(label.name) && label.id).map(label => label.id);
}

export function approvedForward(mail, address, trustedLabels = [], isMember = () => false) {
  const labels = mail.labelIds || [];
  const headers = mail.payload?.headers || [];
  return isFamilyForward(mail,address) && (
    labels.some(id => trustedLabels.includes(id)) ||
    (labels.includes('SENT') && headers.some(h => /^from$/i.test(h.name) && isMailboxOwner(h.value,address))) ||
    memberForward(headers, isMember)
  );
}

export function approvedDirectNotice(mail, sources = []) {
  return sources.length > 0 && !(mail.labelIds || []).some(label => ['SPAM','TRASH','DRAFT','SENT'].includes(label)) &&
    memberForward(mail.payload?.headers || [], sender => plainMailbox(sender) &&
      sources.some(source => validGmailSource(source) && covers(source,sender)));
}
