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
export function approvedForward(mail, address, trustedLabel) {
  const labels = mail.labelIds || [];
  return isFamilyForward(mail,address) && (
    (trustedLabel && labels.includes(trustedLabel)) ||
    (labels.includes('SENT') && (mail.payload?.headers || []).some(
      h => /^from$/i.test(h.name) && isMailboxOwner(h.value,address)))
  );
}
