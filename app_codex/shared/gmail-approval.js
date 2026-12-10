// Gmail's From field also supports search expressions. Accept a single literal mailbox.
export function plainMailbox(value) {
  if (typeof value !== 'string' || value.length > 254 || value !== value.trim()) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local.length <= 64 && /^[a-z0-9][a-z0-9_%&'+-]*(?:\.[a-z0-9_%&'+-]+)*$/i.test(local) &&
    domain.includes('.') && domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

// Restrict the tag to characters that are literal in a Gmail search query.
export function isFamilyGmailAddress(value) {
  return typeof value === 'string' && /^[a-z0-9]+(?:\.[a-z0-9]+)*\+[a-z0-9][a-z0-9._-]{0,47}@gmail\.com$/u.test(value);
}

export function familyMailQuery(address, sources = []) {
  if (!isFamilyGmailAddress(address)) throw Error('Reconnect Gmail to check the household address.');
  if (sources.length > 20 || !sources.every(plainMailbox)) throw Error('Check the selected sender addresses.');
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

export function approvedForward(mail, address, trustedLabel, isMember = () => false) {
  const labels = mail.labelIds || [];
  const headers = mail.payload?.headers || [];
  return isFamilyForward(mail,address) && (
    (trustedLabel && labels.includes(trustedLabel)) ||
    (labels.includes('SENT') && headers.some(h => /^from$/i.test(h.name) && isMailboxOwner(h.value,address))) ||
    memberForward(headers, isMember)
  );
}

export function approvedDirectNotice(mail, sources = []) {
  return sources.length > 0 && !(mail.labelIds || []).some(label => ['SPAM','TRASH','DRAFT','SENT'].includes(label)) &&
    memberForward(mail.payload?.headers || [], sender => sources.includes(sender));
}
