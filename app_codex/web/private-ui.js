import { btn, field, googleSignInButton, isOwner, privacyLink, rowButton, section, submit } from './ui.js';

export function privateWelcome(s) {
  const openDevice = s.deviceFamilyAvailable ? btn('Open family on this device', 'private-device-open', { cls: 'button primary' }) : '';
  const create = btn('Create a private household', 'private-create', { cls: openDevice ? 'button' : 'button primary' });
  if (s.deviceOnly) return '<div class="welcome-actions">' + (openDevice || create) + '</div>';
  return '<section class="welcome-group"><h2>Private household</h2><p>Create a calendar or open a family link.</p>' +
    '<div class="welcome-actions">' + openDevice + create + btn('Open a private household', 'private-open') + '</div></section>' +
    '<section class="welcome-group"><h2>Existing account</h2><p>Sign in to open or copy your original calendar.</p>' +
    '<div class="welcome-actions">' + googleSignInButton + btn('Continue with email', 'auth') + '</div></section>';
}

export function privateAccess(s) {
  if (!s.privateFamily) return ['Private household access', '<p>Open your private household first.</p>'];
  if (s.localFamily) return ['Private household access',
    section('On this device', '<p>Your schedule is stored in this browser. Download a backup before clearing its data or changing phones.</p>' +
      btn('Export schedule and logos', 'schedule-export') + (s.deviceOnly ? '' : btn('Share across phones', 'private-share-local'))) +
    section('This device', btn('Close this family', 'private-device-close') +
      btn('Delete from this device', 'private-delete', { cls: 'button danger' }))];
  return ['Private household access',
    (isOwner(s) ? section('Share with family', '<p>Anyone with a link can open this household with the access you choose. Send it directly to the intended person.</p>' +
      rowButton('Create editor link', 'Can view and change the schedule.', 'private-link', 'editor', 'users') +
      rowButton('Create viewer link', 'Can read the schedule.', 'private-link', 'viewer', 'users') +
      '<section class="form-section"><h3>Revoke shared links</h3>' +
      btn('Revoke editor link', 'private-revoke', { id: 'editor' }) +
      btn('Revoke viewer link', 'private-revoke', { id: 'viewer' }) + '</section>') +
      section('Owner recovery', '<p>Keep this link in your password manager. It restores full control of the household.</p>' +
      btn('Show recovery link', 'private-link', { id: 'owner' })) : '') +
    section('This device', privateTrust(s) + btn('Leave this device', 'private-leave')) +
    (isOwner(s) ? section('Household data', btn('Delete private household', 'private-delete', { cls: 'button danger' })) : '')];
}
function privateTrust(s) {
  const trusted = s.trustedDevice ?? s.settings?.trustedDevice;
  return '<p>' + (trusted ? 'This device keeps the key and an encrypted copy of your calendar so you can reopen it offline.' :
    'Trust a phone you control to keep an encrypted offline calendar here. Otherwise, reopen the family with your private link while connected.') + '</p>' +
    btn(trusted ? 'Forget saved key' : 'Trust this device', 'trusted-device', { value: trusted ? 'false' : 'true' });
}

export function privatePanel(s, m, copyBox) {
  switch (m.name) {
    case 'private-create':
      return ['Create a private household', '<form data-form="private-create">' +
        field('Household name', 'name', { required: true, attrs: 'maxlength="70" autocomplete="off"' }) +
        field('Time zone', 'timezone', { value: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', required: true }) +
        '<p class="hint">Importing a board export? You can leave the names blank and bring in your family profiles after setup.</p>' +
        field('Children’s names', 'children', { attrs: 'placeholder="Names, separated by commas"' }) +
        field('Adults’ names', 'adults', { attrs: 'placeholder="Names, separated by commas"' }) +
        (s.deviceOnly ? '<p class="hint">Your household and calendar stay on this phone. Export a backup from Settings.</p>' :
        '<fieldset><legend>Where to keep your schedule</legend>' +
        '<label class="check-row storage-choice"><input type="radio" name="storage" value="local" checked aria-describedby="local-storage-note"><span>On this device</span></label>' +
        '<p class="storage-note" id="local-storage-note">Only this browser keeps the calendar. Export a backup before clearing its data.</p>' +
        '<label class="check-row storage-choice"><input type="radio" name="storage" value="shared" aria-describedby="sync-storage-note"><span>Sync privately across phones</span></label>' +
        '<p class="storage-note" id="sync-storage-note">Your device encrypts the calendar. Anyone with a family link can open it with the access you grant.</p></fieldset>') +
        '<div class="setup-privacy">' + privacyLink + '</div>' +
        submit('Create household') + '</form>'];
    case 'private-open':
      return ['Open a private household', '<form data-form="private-open"><label class="field">Private link or access code' +
        '<textarea name="link" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" required></textarea></label>' +
        submit('Open household') + '</form>'];
    case 'private-access':
      return privateAccess(s);
    case 'private-share-local':
      return ['Share across phones', '<p>Create an encrypted shared copy of this schedule. After it is verified, you can invite family members with private links.</p>' +
        btn('Create shared copy', 'private-share-now', { cls: 'button primary' })];
    case 'private-recovery':
      return ['Save your recovery link', '<p>You’ll need this link to reopen your household if you lose this device. Save it somewhere only you can access.</p>' +
        btn('Show recovery link', 'private-link', { id: 'owner', cls: 'button primary' }) + privateTrust(s)];
    case 'private-link': {
      if (!m.link || !s.privateFamily || !isOwner(s) || s.household?.id !== m.household) return privateAccess(s);
      const owner = m.id === 'owner';
      const code = new URL(m.link).hash.slice('#family='.length);
      const share = !owner && typeof navigator.share === 'function' ? btn('Share link', 'share-invite', { value: m.link }) : '';
      return [owner ? 'Owner recovery link' : m.id === 'viewer' ? 'Viewer link' : 'Editor link',
        (owner ? '<p>Keep this link private. It grants owner access, including deletion.</p>' : '') +
        copyBox(m.link, 'Copy link', 'Private link') + share +
        '<section class="form-section"><h3>Use an access code instead</h3>' + copyBox(code, 'Copy code', 'Access code') + '</section>'];
    }
    case 'private-migrate':
      return ['Copy to a private household', '<p>Copy your people, clubs, schedule and to-dos to this device. You can enable encrypted sharing afterward.</p>' +
        '<p>Your original Firebase household and sign-in account will still exist. You can return to that account to export or delete its data.</p>' +
        btn('Create private copy', 'private-migrate-now', { cls: 'button primary' })];
  }
}
