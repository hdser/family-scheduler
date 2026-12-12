import { googleSyncSetup } from './google-sync-setup.js';
import { suggestedGmailDomains } from '../shared/gmail-approval.js';
import { readerFor } from './import-reader.js';
import { btn, external, field, H, isOwner, rowButton, section, submit } from './ui.js';

export const firstEmailGuide = '<a class="button" href="/test-email.html" target="_blank" rel="noopener noreferrer">Try your first family email</a>';

function connectedAddress(s) {
  const config = s.settings?.gmailForwarding;
  return config?.status === 'connected' ? config.address : '';
}
export function familyMailAddress(s) {
  return (s.privateFamily && s.settings?.familyForwardingAddress) || (isOwner(s) && connectedAddress(s)) || '';
}

export function canUseFamilyGmail(s) {
  return s.spark && (s.mode === 'firebase' || s.privateFamily || s.localFamily) &&
    (s.gmailAvailable || (s.privateFamily && s.settings?.familyForwardingAddress));
}

export function gmailForwardingStatus(s) {
  if (familyMailAddress(s)) return isOwner(s) ? 'Manage senders and check Gmail' : 'View or copy your address';
  return isOwner(s) ? 'Connect a Gmail inbox' : 'Get the address from the household owner';
}

export function gmailCheckStatus(s) {
  const check = s.foregroundMail || {};
  return s.online === false ? 'Waiting for internet' : check.connecting ? 'Waiting for Google…' : check.connectionError ||
    (!check.enabled ? 'Off' : check.reconnect ? 'Reconnect Gmail to resume'
    : check.waitingForReader ? 'Gmail is connected. Enter your ' + (check.waitingForReader === 'anthropic' ? 'Claude' : 'OpenAI') + ' API key on this device to resume email checks.' : check.running ? 'Checking Gmail…' : check.error || (check.lastChecked ? 'Last checked ' + new Date(check.lastChecked).toLocaleString(undefined,{timeZone:s.household?.timezone}) + (check.lastCheckEmpty ? ' · No new approved notices.' : '') : 'On · Waiting for new notices'));
}
export function deviceChecks(s) {
  const check = s.foregroundMail || {};
  const reader = readerFor(s);
  const model = check.waitingForReader ? (check.waitingForReader === 'anthropic' ? 'Claude' : 'OpenAI') : reader.mode === 'personal' && reader.automatic ? reader.model : 'On-device rules';
  const connectReader = check.enabled && !check.reconnect && check.waitingForReader;
  const status = gmailCheckStatus(s);
  const b = check.lastBatch;
  const summary = b ? '<p><strong>Last email check with activity</strong><br>' + H(new Date(b.at).toLocaleString()) +
    ' · ' + H(b.checked) + ' checked · ' + H(b.added) + (b.added === 1 ? ' calendar item added · ' : ' calendar items added · ') + H(b.unchanged) +
    ' already on the schedule · ' + H(b.review) + ' left for review' +
    (b.noItems ? ' · ' + H(b.noItems) + ' with no schedule items found' : '') + '</p>' : '';
  return section('Check Gmail while Samdag is open', '<p role="status">' + H(status) + '</p>' + summary + btn('Reader for these checks · ' + model, 'import-reader', { cls:'text-button' }) +
    '<p>Checks every five minutes and when you return. Clear dates go onto your calendar. You can review uncertain notices.</p>' +
    (check.enabled ? '<label class="check-row"><input type="checkbox" name="rememberGmailAccess"' +
      (check.remembered ? ' checked' : '') + '>Remember Gmail on this device</label>' +
      '<p class="hint">Keep your current Gmail access encrypted here so checks resume after a refresh. Google sets when it expires.</p>' : '') +
    '<div class="actions">' + btn(connectReader ? 'Connect ' + model : check.enabled ? (check.reconnect ? 'Reconnect Gmail' : 'Check now') : 'Turn on checks',
      connectReader ? 'import-reader' : 'gmail-check-enable',{cls:'button primary',disabled:!s.online || check.running || check.connecting}) +
    (check.enabled ? btn('Turn off checks','gmail-check-disable') : '') + '</div>');
}

function forwardingOptions(s, address, copyBox, modal) {
  const share = typeof globalThis.navigator?.share === 'function' ? btn('Share address', 'gmail-share', { value: address }) : '';
  return ['Forward from another inbox',
    section('Your household address', '<p>Send a notice from another mailbox to this address.</p>' +
      copyBox(address, 'Copy address', 'Household forwarding address') + share) +
    (isOwner(s) && s.gmailAvailable && connectedAddress(s) === address ? section('Family senders',
      (s.privateFamily ? '<p>Add a forwarding email to a family member’s profile to approve their notices.</p>' :
        '<p>Household editors can forward notices from their account email.</p>') + btn('Family members','people')) : '') +
    (isOwner(s) && s.privateFamily && !s.localFamily && connectedAddress(s) === address &&
      (s.gmailSyncAvailable || modal.lastGoogleRun || modal.pairPending) ? googleSyncSetup(modal, s.gmailSyncAvailable, s.online) : '') +
    section('Forward future messages automatically',
      '<p>In the sending Gmail account, verify the household address, then create a filter for the sender.</p>' +
      external('Gmail forwarding instructions', 'https://support.google.com/mail/answer/10957?hl=en') +
      '<form data-form="gmail-filter" data-recipient="' + H(address) + '">' +
      field('Sender email', 'sender', { type:'email', required:true, attrs:'placeholder="coach@example.com"' }) +
      submit('Download Gmail filter') + '<p class="hint">In Gmail settings, open Filters and Blocked Addresses and choose Import filters.</p></form>')];
}

export function gmailForwardingView(s, copyBox, modal = {}) {
  const title = 'Gmail inbox';
  const owner = isOwner(s), address = familyMailAddress(s);
  if (!owner && !address)
    return [title, '<p>Ask the household owner for the address to send a notice.</p>'];
  if (address && (modal.name === 'gmail-forwarding' || !owner))
    return forwardingOptions(s, address, copyBox, modal);
  const connect = btn('Connect family Gmail', 'gmail-connect', { cls: 'button primary', disabled: s.online === false });
  if (!address)
    return [title, '<p>Connect the Gmail inbox that receives your school and club notices, then choose which senders to read.</p>' +
      '<p class="hint">Google asks for read-only access to the entire Gmail account you choose.</p>' +
      '<form data-form="connect-family-mail"><details><summary>Use an existing forwarding address</summary>' +
      field('Existing Gmail tag (optional)', 'gmailTag', { attrs:'placeholder="e.g. board" maxlength="49" autocomplete="off" autocapitalize="none" spellcheck="false"' }) +
      '<p class="hint">For parent+board@gmail.com, enter board.</p></details>' +
      '<div class="actions"><button type="submit" class="button primary"' + (s.online === false ? ' disabled' : '') + '>Connect family Gmail</button></div></form>' +
      (s.online === false ? '<p class="hint">Connect to the internet to choose an inbox.</p>' : '') +
      rowButton('Add from email', 'Paste a message or open an email file.', 'describe', '', 'mail', 'email') + firstEmailGuide];
  const sources = s.settings?.gmailSources || [];
  const canCheck = s.gmailAvailable && connectedAddress(s) === address;
  return [title, (canCheck ? section('Club and school senders',
      '<p>' + (sources.length ? 'Samdag checks mail from these senders.' : 'Add your first sender to start reading notices already in your inbox.') + '</p>' +
      sources.map(sender => '<div class="mail-sender-row"><span>' + H(sender) +
        (sender.includes('@') ? '' : '<small>Domain and subdomains</small>') + '</span>' +
        btn('Remove', 'gmail-source-remove', { cls:'text-button mail-remove', value:sender, title:'Remove ' + sender }) + '</div>').join('') +
      (modal.removedSender && !s.settings?.gmailSources?.includes(modal.removedSender) ? '<div class="mail-sender-row"><span role="status">Sender removed.</span>' +
        btn('Undo', 'gmail-source-undo', {cls:'text-button', title:'Undo removal of ' + modal.removedSender}) + '</div>' : '') +
      suggestedGmailDomains(sources).map(domain => btn('Use all senders from ' + domain,'gmail-source-domain',{value:domain})).join('') +
      '<form data-form="gmail-source" data-sources="' + H(JSON.stringify(sources)) + '"><label class="field">Club or school email address or domain<textarea name="sender" rows="2" autocapitalize="none" spellcheck="false" placeholder="coach@club.org or club.org" required></textarea></label>' +
      '<small class="field-note">Paste one or more addresses or domains, separated by commas or new lines. A domain includes its subdomains.</small>' +
      submit('Add sender') + '</form>') : '') +
    (canCheck ?
      '<div data-device-checks>' + deviceChecks(s) + '</div>' +
      rowButton('Review emails', 'Open a notice or review a suggested change.', 'forwarded-mail', '', 'inbox') +
      rowButton('Scan last 7 days', 'Check recent notices for events and deadlines.', 'gmail-week-scan', '', 'calendar') +
      rowButton('Matched invitations','See invitations linked to your calendar.', 'email-copies','','calendar') :
      (s.gmailAvailable ? '<p>Connect the household Gmail account to check mail on this device.</p>' + connect : '')) +
    rowButton('Forward from another inbox', '', 'gmail-forwarding', '', 'mail') +
    btn('Disconnect Gmail', 'gmail-disconnect', { cls:'text-button mail-remove', disabled:s.privateFamily && !s.localFamily && s.online === false })];
}
