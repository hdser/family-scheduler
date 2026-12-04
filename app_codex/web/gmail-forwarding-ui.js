import { btn, external, field, H, isOwner, rowButton, section, submit } from './ui.js';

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

export function gmailForwardingView(s, copyBox) {
  const title = 'Email forwarding';
  const owner = isOwner(s), address = familyMailAddress(s);
  const localNotice = s.localFamily ? '<p class="hint">Connecting Gmail keeps this calendar on your device.</p>' : '';
  if (!owner && !address)
    return [title, '<p>Ask the household owner to share the family forwarding address. You can forward an email to it from any mail app.</p>'];
  const connect = btn('Connect family Gmail', 'gmail-connect', { cls: 'button primary', disabled: s.online === false });
  if (!address)
    return [title, '<p>Use one personal @gmail.com inbox for the family’s notices. A dedicated inbox keeps your everyday mail separate.</p>' +
      '<details><summary>Create a new family Gmail address</summary><ol class="forwarding-steps">' +
      '<li>Open Google signup, choose <b>For my personal use</b> if prompted, and create a Gmail address. Save its password and recovery details.</li>' +
      '<li>Come back here and tap <b>Connect family Gmail</b>. In Google’s chooser, select the new inbox. Choose <b>Use another account</b> if you see only your personal account.</li>' +
      '<li>KinDay will show a tagged address for this household. Copy the full address, including the part after the plus sign.</li></ol>' +
      external('Create a Gmail address', 'https://accounts.google.com/signup') + '</details>' +
      '<ol class="forwarding-steps"><li><b>Connect an inbox.</b> Google asks for read-only access to the messages and settings of the entire Gmail account you choose.</li>' +
      '<li><b>Copy your family address.</b> The address includes the Gmail username you choose and a family tag. Everyone can forward a whole message to it from their own email app.</li>' +
      '<li><b>Review what arrived.</b> Open “Review forwarded mail,” pick a message and save the events or to-dos you want.</li></ol>' +
      connect + (s.online === false ? '<p class="hint">Connect to the internet to choose an inbox.</p>' : '') + localNotice +
      '<details><summary>Why does Google show a warning?</summary><p>Google labels apps that have yet to complete verification for this mailbox permission. KinDay searches for mail addressed to your family and reads the selected message on this device. The permission itself covers the whole mailbox.</p>' +
      external('Google’s explanation of Gmail permissions', 'https://developers.google.com/workspace/gmail/api/auth/scopes') + '</details>' +
      rowButton('Add from email', 'Paste a message or open an .eml file on this device without connecting Gmail.', 'describe', '', 'mail', 'email')];
  const share = typeof globalThis.navigator?.share === 'function' ? btn('Share address', 'gmail-share', { value: address }) : '';
  return [title, localNotice + section('Your household address', copyBox(address, 'Copy address', 'Household forwarding address') + share +
      '<p>In your own email app, open one message, choose <b>Forward</b> and paste this address into <b>To</b>. Gmail receives it even when KinDay is closed. Everyone in the family uses this address.</p>') +
    (owner && s.gmailAvailable ? (connectedAddress(s) === address
      ? rowButton('Review forwarded mail', 'Choose what to add to your calendar.', 'forwarded-mail', '', 'inbox')
      : '<p>To review mail on this device, connect the Gmail account for this address.</p>' + connect) : '') +
    '<details><summary>Forward future messages automatically</summary><ol class="forwarding-steps"><li>On a computer, open the Gmail account that receives the original notices. Go to <b>Settings → See all settings → Forwarding and POP/IMAP</b> (or <b>Forwarding</b>). Choose <b>Add a forwarding address</b> and paste the full family address above.</li>' +
      '<li>Open the confirmation email in the receiving family inbox and confirm the address.</li>' +
      '<li>Back in the sending account, refresh Gmail. Open search options, enter the coach’s exact address under <b>From</b>, then select <b>Create filter → Forward it to</b>. Choose the verified family address and save the filter. Leave forwarding for all mail turned off.</li>' +
      '<li>The filter applies to new matching mail. Forward one existing notice manually to test. In KinDay, open <b>Review forwarded mail</b>, choose the items and tap <b>Add selected</b>.</li></ol>' +
      '<form data-form="gmail-filter" data-recipient="' + H(address) + '">' + field('Sender email', 'sender', { type:'email', required:true, attrs:'placeholder="coach@example.com"' }) +
      submit('Download Gmail filter') + '<p class="hint">In the sending account, open Filters and Blocked Addresses → Import filters, then choose the file.</p></form>' +
      external('Gmail forwarding instructions', 'https://support.google.com/mail/answer/10957?hl=en') + '</details>' +
    '<details><summary>A forwarded notice is missing</summary><p>Open the receiving family inbox in Gmail and check that the notice arrived at the exact tagged address. Check Spam and Trash. In KinDay, review mail as the owner and reconnect the receiving account if asked. To import the notice once, use Settings → Add from email.</p></details>' +
    (owner ? '<details><summary>Manage connection</summary><p>On another device, choose the same Gmail account to use this family address.</p>' +
      btn('Disconnect Gmail', 'gmail-disconnect', { disabled: s.privateFamily && !s.localFamily && s.online === false }) + '</details>' : '')];
}
