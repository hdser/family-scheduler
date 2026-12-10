import { googleSyncSetup } from './google-sync-setup.js';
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
  if (familyMailAddress(s)) return 'View or copy your address';
  return isOwner(s) ? 'Connect a Gmail inbox' : 'Get the address from the household owner';
}

export function deviceChecks(s) {
  const check = s.foregroundMail || {};
  const reader = readerFor(s);
  const model = check.waitingForReader ? (check.waitingForReader === 'anthropic' ? 'Claude' : 'OpenAI') : reader.mode === 'personal' && reader.automatic ? reader.model : 'On-device rules';
  const status = !check.enabled ? 'Off' : s.online === false ? 'Waiting for internet' : check.reconnect ? 'Reconnect Gmail to resume'
    : check.waitingForReader ? 'Checks paused. Re-enter your API key in Import reader to resume.' : check.running ? 'Checking Gmail…' : check.error || (check.lastChecked ? 'Last checked ' + new Date(check.lastChecked).toLocaleString() + (check.lastCheckEmpty ? ' · No new approved notices.' : '') : 'On · Waiting for new forwards');
  const b = check.lastBatch;
  const summary = b ? '<p><strong>Last email check with activity</strong><br>' + H(new Date(b.at).toLocaleString()) +
    ' · ' + H(b.checked) + ' checked · ' + H(b.added) + ' calendar items added · ' + H(b.unchanged) +
    ' already on the schedule · ' + H(b.review) + ' left for review' +
    (b.noItems ? ' · ' + H(b.noItems) + ' with no schedule items found' : '') + '</p>' : '';
  return section('Check Gmail while KinDay is open', '<p role="status">' + H(status) + '</p>' + summary + '<p>Reader for these checks · ' + H(model) + '</p>' +
    '<p>Checks every five minutes and when you come back. Clear events and deadlines from family senders go straight onto the calendar. Unclear notices stay available for review.</p>' +
    '<div class="actions">' + btn(check.enabled ? (check.reconnect ? 'Reconnect Gmail' : 'Check now') : 'Turn on checks',
      'gmail-check-enable',{cls:'button primary',disabled:!s.online || check.running}) +
    (check.waitingForReader ? btn('Open import reader','import-reader') : '') +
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
    return [title, '<p>Use your existing Gmail inbox. KinDay gives your family an address like parent+kinday-…@gmail.com. Mail sent there lands in the same inbox.</p>' +
      '<ol class="forwarding-steps"><li><b>Connect an inbox.</b> Google asks for read-only access to the messages and settings of the entire Gmail account you choose.</li>' +
      '<li><b>Copy your family address.</b> The address includes the Gmail username you choose and a family tag. Everyone can forward a whole message to it from their own email app.</li>' +
      '<li><b>Turn on checks.</b> From the connected inbox, forward a notice with a clear date and time to the family address. Tap <b>Check now</b> to see it on your calendar. Use <b>Review forwarded mail</b> for older messages and notices that need a decision.</li></ol>' +
      '<form data-form="connect-family-mail">' +
      field('Existing Gmail tag (optional)', 'gmailTag', { attrs:'placeholder="e.g. board" maxlength="49" autocomplete="off" autocapitalize="none" spellcheck="false"' }) +
      '<p class="hint">If you already forward to parent+board@gmail.com, enter board to receive the same notices here. Leave blank for a new family address.</p>' +
      '<div class="actions"><button type="submit" class="button primary"' + (s.online === false ? ' disabled' : '') + '>Connect family Gmail</button>' + firstEmailGuide + '</div></form>' +
      (s.online === false ? '<p class="hint">Connect to the internet to choose an inbox.</p>' : '') + localNotice +
      '<section class="form-section"><h3>Why does Google show a warning?</h3><p>Google labels apps that have yet to complete verification for this mailbox permission. KinDay searches for mail addressed to your family and reads the selected message on this device. The permission itself covers the whole mailbox.</p>' +
      external('Google’s explanation of Gmail permissions', 'https://developers.google.com/workspace/gmail/api/auth/scopes') + '</section>' +
      rowButton('Add from email', 'Paste a message or open an .eml file on this device without connecting Gmail.', 'describe', '', 'mail', 'email')];
  const share = typeof globalThis.navigator?.share === 'function' ? btn('Share address', 'gmail-share', { value: address }) : '';
  return [title, localNotice + section('Your household address', copyBox(address, 'Copy address', 'Household forwarding address') + share +
      '<p>In your own email app, open one message, choose <b>Forward</b> and paste this address into <b>To</b>. Gmail receives it even when KinDay is closed. Everyone in the family uses this address.</p>') +
    (owner && s.gmailAvailable ? (connectedAddress(s) === address
      ? rowButton('Review forwarded mail', 'Choose older notices to add, including after a schedule reset.', 'forwarded-mail', '', 'inbox')
      : '<p>To review mail on this device, connect the Gmail account for this address.</p>' + connect) : '') +
    (owner && s.gmailAvailable && connectedAddress(s) === address ? '<div data-device-checks>' + deviceChecks(s) + '</div>' + firstEmailGuide : '') +
    (owner && s.privateFamily && s.gmailAvailable && connectedAddress(s) === address ? section('Club and school senders',
      '<p>Add an exact sender to include their original emails in this inbox. KinDay checks the sender with Gmail before reading. Approved emails use the reader selected for these checks while KinDay is open.</p>' +
      (s.settings?.gmailSources || []).map(sender => '<div class="actions"><span>' + H(sender) + '</span>' +
        btn('Remove', 'gmail-source-remove', { value:sender, title:'Remove ' + sender }) + '</div>').join('') +
      '<form data-form="gmail-source" data-sources="' + H(JSON.stringify(s.settings?.gmailSources || [])) + '"><label class="field">Club or school email address<input name="sender" type="email" placeholder="coach@example.com" required></label>' +
      submit('Add sender') + '</form>') : '') +
    (owner && s.privateFamily && !s.localFamily && connectedAddress(s) === address &&
      (s.gmailSyncAvailable || modal.lastGoogleRun || modal.pairPending) ? googleSyncSetup(modal, s.gmailSyncAvailable, s.online) : '') +
    (owner && s.gmailAvailable && connectedAddress(s) === address ? section('Family senders',
      (s.privateFamily ? '<p>In Family members, add each person’s forwarding email to their profile once. Their next clear notice to the family address is added automatically when Gmail confirms the sender. Clear the field to stop their automatic imports.</p>' :
        '<p>Members with editing access can forward from their household account email. Their next clear notice to the family address is added automatically when Gmail confirms the sender.</p>') +
        btn('Family members','people')) : '') +
    section('Reader for forwarded mail', '<p>Checks use on-device rules by default. To use your model for approved notices during this session, open Import reader and tick the automatic checks option. Unclear notices stay in Review forwarded mail.</p>' +
      (owner ? btn('Import reader', 'import-reader') : '')) +
    '<section class="form-section"><h3>Forward future messages automatically</h3><ol class="forwarding-steps"><li>On a computer, open the Gmail account that receives the original notices. Go to <b>Settings → See all settings → Forwarding and POP/IMAP</b> (or <b>Forwarding</b>). Choose <b>Add a forwarding address</b> and paste the full family address above.</li>' +
      '<li>Open the confirmation email in the receiving family inbox and confirm the address.</li>' +
      '<li>Back in the sending account, refresh Gmail. Open search options, enter the coach’s exact address under <b>From</b>, then select <b>Create filter → Forward it to</b>. Choose the verified family address and save the filter. Leave forwarding for all mail turned off.</li>' +
      '<li>The filter applies to new matching mail. Forward one existing notice manually to test. In KinDay, open <b>Review forwarded mail</b>, choose the items and tap <b>Add selected</b>.</li></ol>' +
      '<form data-form="gmail-filter" data-recipient="' + H(address) + '">' + field('Sender email', 'sender', { type:'email', required:true, attrs:'placeholder="coach@example.com"' }) +
      submit('Download Gmail filter') + '<p class="hint">In the sending account, open Filters and Blocked Addresses → Import filters, then choose the file.</p></form>' +
      '<p>If the original comes to the very same inbox, forward it manually or give the sender the tagged address. A forwarding filter belongs in a different sending mailbox.</p>' +
      external('Gmail forwarding instructions', 'https://support.google.com/mail/answer/10957?hl=en') + '</section>' +
    '<section class="form-section"><h3>A forwarded notice is missing</h3><p>Open the receiving family inbox in Gmail and check that the notice arrived at the exact tagged address. Check Spam and Trash. In KinDay, review mail as the owner and reconnect the receiving account if asked. To import the notice once, use Settings → Add from email.</p></section>' +
    (owner ? '<section class="form-section"><h3>Manage connection</h3><p>On another device, choose the same Gmail account to use this family address.</p>' +
      btn('Disconnect Gmail', 'gmail-disconnect', { disabled: s.privateFamily && !s.localFamily && s.online === false }) + '</section>' : '')];
}
