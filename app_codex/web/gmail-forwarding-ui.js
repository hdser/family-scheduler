import { btn, external, isOwner, rowButton, section } from './ui.js';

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
  const localNotice = s.localFamily ? '<p class="hint">Gmail is optional. Your calendar stays on this device when you connect a mailbox.</p>' : '';
  if (!owner && !address)
    return [title, '<p>Ask the household owner to share the family forwarding address. You can forward an email to it from any mail app.</p>'];
  const connect = btn('Connect family Gmail', 'gmail-connect', { cls: 'button primary', disabled: s.online === false });
  if (!address)
    return [title, '<p>Connect a Gmail inbox you control to get one forwarding address for your family.</p>' +
      connect + localNotice +
      '<p class="hint">' + (s.online === false ? 'Connect to the internet to choose a Gmail account. ' : '') +
      'Google grants read-only access to the inbox you choose. Team Sheet reads messages addressed to the family when you open them for review.</p>'];
  const share = typeof globalThis.navigator?.share === 'function' ? btn('Share address', 'gmail-share', { value: address }) : '';
  return [title, localNotice + section('Your household address', copyBox(address, 'Copy address', 'Household forwarding address') + share +
      '<p>In your mail app, tap <b>Forward</b> and paste this address in <b>To</b>. Share the same address with your family.</p>') +
    (owner && s.gmailAvailable ? (connectedAddress(s) === address
      ? rowButton('Review forwarded mail', 'Choose what to add to your calendar.', 'forwarded-mail', '', 'inbox')
      : '<p>To review mail on this device, connect the Gmail account for this address.</p>' + connect) : '') +
    '<details><summary>Forward future messages automatically</summary><p>In another Gmail account, add this address under <b>Forwarding and POP/IMAP</b>. Confirm it from the receiving inbox. Then create a filter for the school or club sender and choose <b>Forward it to</b>.</p>' +
      external('Gmail forwarding instructions', 'https://support.google.com/mail/answer/10957?hl=en') + '</details>' +
    (owner ? '<details><summary>Manage connection</summary><p>On another device, choose the same Gmail account to use this family address.</p>' +
      btn('Disconnect Gmail', 'gmail-disconnect', { disabled: s.privateFamily && !s.localFamily && s.online === false }) + '</details>' : '')];
}
