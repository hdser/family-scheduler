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
    : check.waitingForReader ? 'Gmail is connected. Enter your ' + (check.waitingForReader === 'anthropic' ? 'Claude' : 'OpenAI') + ' API key on this device to resume email checks.' : check.running ? 'Checking Gmail…' : check.error || (check.lastChecked ? 'Last checked ' + new Date(check.lastChecked).toLocaleString(undefined,{timeZone:s.household?.timezone}) + (check.lastCheckEmpty ? ' · No new approved notices.' : '') : 'On · Waiting for new forwards'));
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
  return section('Check Gmail while Samdag is open', '<p role="status">' + H(status) + '</p>' + summary + '<p>Reader for these checks · ' + H(model) + '</p>' +
    '<p>Checks every five minutes and when you come back. Clear events and deadlines from selected senders and approved forwards go straight onto the calendar. Unclear notices stay available for review.</p>' +
    (check.enabled ? '<label class="check-row"><input type="checkbox" name="rememberGmailAccess"' +
      (check.remembered ? ' checked' : '') + '>Remember Gmail on this device</label>' +
      '<p class="hint">Keep your current Gmail access encrypted here so checks resume after a refresh. Google sets when it expires.</p>' : '') +
    '<div class="actions">' + btn(connectReader ? 'Connect ' + model : check.enabled ? (check.reconnect ? 'Reconnect Gmail' : 'Check now') : 'Turn on checks',
      connectReader ? 'import-reader' : 'gmail-check-enable',{cls:'button primary',disabled:!s.online || check.running || check.connecting}) +
    (check.enabled ? btn('Turn off checks','gmail-check-disable') : '') + '</div>');
}

export function gmailForwardingView(s, copyBox, modal = {}) {
  const title = 'Email forwarding';
  const owner = isOwner(s), address = familyMailAddress(s);
  const localNotice = s.localFamily ? '<p class="hint">Connecting Gmail keeps this calendar on your device.</p>' : '';
  if (!owner && !address)
    return [title, '<p>Ask the household owner to share the family forwarding address. You can forward an email to it from any mail app.</p>'];
  const connect = btn('Connect family Gmail', 'gmail-connect', { cls: 'button primary', disabled: s.online === false });
  if (!address)
    return [title, '<p>Use your existing Gmail inbox. Choose which club and school senders Samdag reads directly.</p>' +
      '<ol class="forwarding-steps"><li><b>Connect an inbox.</b> Google asks for read-only access to the messages and settings of the entire Gmail account you choose.</li>' +
      '<li><b>Add a sender.</b> Enter the club’s email address or domain under Club and school senders.</li>' +
      '<li><b>Turn on checks.</b> New notices with clear dates can go straight onto the calendar. You can also review older notices or share your tagged address for occasional forwards.</li></ol>' +
      '<form data-form="connect-family-mail">' +
      field('Existing Gmail tag (optional)', 'gmailTag', { attrs:'placeholder="e.g. board" maxlength="49" autocomplete="off" autocapitalize="none" spellcheck="false"' }) +
      '<p class="hint">If you already forward to parent+board@gmail.com, enter board to receive the same notices here. Leave blank for a new family address.</p>' +
      '<div class="actions"><button type="submit" class="button primary"' + (s.online === false ? ' disabled' : '') + '>Connect family Gmail</button>' + firstEmailGuide + '</div></form>' +
      (s.online === false ? '<p class="hint">Connect to the internet to choose an inbox.</p>' : '') + localNotice +
      '<section class="form-section"><h3>Why does Google show a warning?</h3><p>Google labels apps that have yet to complete verification for this mailbox permission. Samdag searches for mail addressed to your family and reads the selected message on this device. The permission itself covers the whole mailbox.</p>' +
      external('Google’s explanation of Gmail permissions', 'https://developers.google.com/workspace/gmail/api/auth/scopes') + '</section>' +
      rowButton('Add from email', 'Paste a message or open an .eml file on this device without connecting Gmail.', 'describe', '', 'mail', 'email')];
  const share = typeof globalThis.navigator?.share === 'function' ? btn('Share address', 'gmail-share', { value: address }) : '';
  const sources = s.settings?.gmailSources || [];
  return [title, localNotice + (owner && s.gmailAvailable && connectedAddress(s) === address ? section('Club and school senders',
      '<p>Open the original notice in Gmail and expand the sender details. Add the <strong>From</strong> address, or its domain to include all senders there. Schools sometimes send through a platform and put the teacher’s reply address in the message. Notices to undisclosed recipients also qualify.</p>' +
      sources.map(sender => '<div class="mail-sender-row"><span>' + H(sender) +
        (sender.includes('@') ? '' : '<small>Domain and subdomains</small>') + '</span>' +
        btn('Remove', 'gmail-source-remove', { cls:'text-button mail-remove', value:sender, title:'Remove ' + sender }) + '</div>').join('') +
      (modal.removedSender && !s.settings?.gmailSources?.includes(modal.removedSender) ? '<div class="mail-sender-row"><span role="status">Sender removed.</span>' +
        btn('Undo', 'gmail-source-undo', {cls:'text-button', title:'Undo removal of ' + modal.removedSender}) + '</div>' : '') +
      suggestedGmailDomains(sources).map(domain => btn('Use all senders from ' + domain,'gmail-source-domain',{value:domain})).join('') +
      '<form data-form="gmail-source" data-sources="' + H(JSON.stringify(sources)) + '"><label class="field">Club or school email address or domain<input name="sender" type="text" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="coach@club.org or club.org" required></label>' +
      '<small class="field-note">Adding a domain replaces the individual entries it covers.</small>' +
      submit('Add sender') + '</form>') : '') +
    section('Your household address', copyBox(address, 'Copy address', 'Household forwarding address') + share +
      '<p>For a one-off notice, anyone in the family can forward it to this address. It lands in the connected Gmail inbox.</p>' +
      (owner ? btn('Disconnect Gmail', 'gmail-disconnect', { cls:'text-button mail-remove', disabled:s.privateFamily && !s.localFamily && s.online === false }) : '')) +
    (owner && s.gmailAvailable ? (connectedAddress(s) === address
      ? rowButton(s.settings.gmailSources?.length ? 'Review emails' : 'Review forwarded mail', 'Choose older notices to add or open an item already on your schedule.', 'forwarded-mail', '', 'inbox')
      : '<p>To review mail on this device, connect the Gmail account for this address.</p>' + connect) : '') +
    (owner && s.gmailAvailable && connectedAddress(s) === address ?
      rowButton('Scan last 7 days', 'Automatically add clear events and deadlines from approved senders. ' +
        (readerFor(s).mode === 'personal' && readerFor(s).automatic ? 'Approved notices use your AI reader. ' : '') +
        'Review only the notices that need a decision.', 'gmail-week-scan', '', 'calendar') +
      rowButton('Matched invitations','See which email invitations belong to activities already on the calendar.', 'email-copies','','calendar') +
      '<div data-device-checks>' + deviceChecks(s) + '</div>' + firstEmailGuide : '') +
    (owner && s.privateFamily && !s.localFamily && connectedAddress(s) === address &&
      (s.gmailSyncAvailable || modal.lastGoogleRun || modal.pairPending) ? googleSyncSetup(modal, s.gmailSyncAvailable, s.online) : '') +
    (owner && s.gmailAvailable && connectedAddress(s) === address ? section('Family senders',
      (s.privateFamily ? '<p>In Family members, add each person’s forwarding email to their profile once. Their next clear notice to the family address is added automatically when Gmail confirms the sender. Clear the field to stop their automatic imports.</p>' :
        '<p>Members with editing access can forward from their household account email. Their next clear notice to the family address is added automatically when Gmail confirms the sender.</p>') +
        btn('Family members','people')) : '') +
    section('Reader for forwarded mail', '<p>Checks use on-device rules by default. To use your model for approved notices, open Import reader and enable the Gmail checks option. Unclear notices stay in Review forwarded mail.</p>' +
      (owner ? btn('Import reader', 'import-reader') : '')) +
    '<section class="form-section"><h3>Forward future messages automatically</h3><ol class="forwarding-steps"><li>On a computer, open the Gmail account that receives the original notices. Go to <b>Settings → See all settings → Forwarding and POP/IMAP</b> (or <b>Forwarding</b>). Choose <b>Add a forwarding address</b> and paste the full family address above.</li>' +
      '<li>Open the confirmation email in the receiving family inbox and confirm the address.</li>' +
      '<li>Back in the sending account, refresh Gmail. Open search options, enter the coach’s exact address under <b>From</b>, then select <b>Create filter → Forward it to</b>. Choose the verified family address and save the filter. Leave forwarding for all mail turned off.</li>' +
      '<li>The filter applies to new matching mail. Forward one existing notice manually to test. In Samdag, open <b>Review forwarded mail</b>, choose the items and tap <b>Add selected</b>.</li></ol>' +
      '<form data-form="gmail-filter" data-recipient="' + H(address) + '">' + field('Sender email', 'sender', { type:'email', required:true, attrs:'placeholder="coach@example.com"' }) +
      submit('Download Gmail filter') + '<p class="hint">In the sending account, open Filters and Blocked Addresses → Import filters, then choose the file.</p></form>' +
      '<p>If the original already comes to the connected inbox, add its From address under Club and school senders.</p>' +
      external('Gmail forwarding instructions', 'https://support.google.com/mail/answer/10957?hl=en') + '</section>' +
    '<section class="form-section"><h3>A forwarded notice is missing</h3><p>Open the receiving family inbox in Gmail and check that the notice arrived at the exact tagged address. Check Spam and Trash. In Samdag, review mail as the owner and reconnect the receiving account if asked. To import the notice once, use Settings → Email & calendars → Add from email.</p></section>'];
}
