import { btn, canEdit, H, icon, isOwner, privacyLink } from './ui.js';
import { canUseFamilyGmail, firstEmailGuide } from './gmail-forwarding-ui.js';

export const guideTitle = 'How KinDay works';

function topic(id, title, steps, action) {
  const rows = steps.map(([glyph, label, detail]) =>
    '<li><span class="guide-mark">' + icon(glyph) + '</span><div><strong>' + H(label) +
    '</strong><p>' + H(detail) + '</p></div></li>').join('');
  return '<section class="guide-topic" data-topic="' + id + '"><h3>' + H(title) + '</h3>' +
    '<ol class="guide-steps">' + rows + '</ol>' + (action ? '<div class="actions">' + action + '</div>' : '') + '</section>';
}

function whereSaved(s) {
  if (s.deviceOnly) return 'This Android edition keeps your encrypted schedule on this phone and works in airplane mode.';
  if (s.localFamily) return 'This household’s encrypted calendar lives in this browser. You can turn on private sharing later.';
  if (s.privateFamily) return 'Your family’s devices encrypt calendar changes before syncing them. Firebase stores encrypted records and can see device IDs, access roles and sync activity.';
  if (s.mode === 'demo') return 'You’re exploring a fictional family. Changes to the demo stay on this device.';
  return 'You’re signed in to a shared household. Members see saved changes when their devices are online.';
}

function privacyGuide(s) {
  const reader = s.deviceOnly && !s.personalAi ? 'The offline reader processes messages and screenshots on this phone.' :
    'On-device rules read a notice here. Choosing Claude sends the selected notice and limited profile information to Anthropic. Your storage choice still determines where the saved event goes.';
  return '<section class="guide-topic"><h3>Your calendar and your reader</h3><p>' + reader + '</p>' + privacyLink + '</section>';
}

function phoneSteps(s) {
  if (s.deviceOnly || s.mode === 'demo') return [
    ['upload', 'Export on the first phone', 'In Settings, open Schedule files and choose “Export schedule and logos.”'],
    ['note', 'Transfer the file privately', 'Anyone with the exported JSON file can read the schedule.'],
    ['calendar', 'Import on the other phone', 'In the destination household, open “Import schedule or logos” and check the preview. The two copies change independently.'],
  ];
  if (!s.privateFamily) return [
    ['users', 'Ask the household owner', 'A name under Family members is a calendar profile. A separate invitation gives an adult access.'],
    ['mail', 'Send the invitation', 'Under Family members, the owner chooses “Invite an adult,” enters their email and selects their access.'],
    ['calendar', 'Open the link', 'The invited adult signs in with that email to open the shared schedule.'],
  ];
  return [
    s.localFamily ? ['settings', 'Turn on sharing', 'In Private household access, choose “Share across phones.” Keep the owner recovery link somewhere private.'] :
      ['users', 'Choose who gets access', 'The owner can share the calendar from Private household access. Adding a person’s name creates their calendar profile.'],
    ['mail', 'Send a private link', 'The owner sends an editor link to someone who can make changes or a viewer link to someone who only needs to read. Anyone holding that link has its access.'],
    ['calendar', 'Open it on the other phone', 'The link lets that device decrypt the same calendar. Saved changes sync when the phones are online.'],
  ];
}

function emailSteps(s) {
  const paste = btn('Add from email', 'describe', { value: 'email' });
  if (!s.deviceOnly && canUseFamilyGmail(s)) return {
    steps: [
      ['inbox', 'Connect one family inbox', 'In Email forwarding, the owner chooses “Connect family Gmail.” Google grants read-only access to the whole selected mailbox. Your existing Gmail address works. Reuse your existing plus tag or let KinDay create one. Add a club email address or domain to read its original notices while the app is open. A domain includes all of its sending addresses and subdomains.'],
      ['mail', 'Forward the whole message', 'Copy the family address. Everyone can forward to it from their own email app, even while the calendar is closed.'],
      ['tasks', 'Turn on checks', 'KinDay checks about every five minutes while open. Clear notices from recognized family emails are added automatically. Use “Review forwarded mail” for other notices. Under Email & calendars, Import reader lets you choose on-device rules or use your own AI key for approved forwards.'],
    ], action: btn('Email forwarding', 'forwarding') + (isOwner(s) ? firstEmailGuide : '') + (canEdit(s) ? paste : ''),
  };
  if (s.mode === 'firebase' && !s.spark && s.settings?.forwardingAvailable !== false && canEdit(s)) return {
    steps: [
      ['mail', 'Get the family address', 'Open Email forwarding to create or copy the receiving address.'],
      ['inbox', 'Forward a notice', 'Use Forward in your email app and send the whole message to that address.'],
      ['tasks', 'Check the household inbox', 'Clear notices from trusted senders can update the schedule automatically. Open the inbox to review anything uncertain.'],
    ], action: btn('Email forwarding', 'forwarding') + paste,
  };
  if (!canEdit(s)) return {
    steps: [
      ['mail', 'Send the email to an editor', 'A household editor can open the message and review its dates.'],
      ['calendar', 'Open your calendar', 'You can read the events the editor saves to your household.'],
    ],
  };
  return {
    steps: [
      ['mail', 'Bring the whole email', 'In Add from email, paste the message or open an email file (.eml).'],
      ['tasks', 'Check the suggestions', 'Tap “Find events and to-dos.” The app reads the text on this device. Choose the items you want.'],
      ['calendar', 'Add selected items', 'Check the dates and people, then tap “Add selected” to save them to your calendar.'],
    ], action: paste,
  };
}

export function helpGuide(s) {
  const editable = canEdit(s);
  const eventSteps = editable ? [
    ['plus', 'Tap +', 'Choose “Describe an event” or “Enter details.”'],
    ['edit', 'Review the details', 'For example, set the Autumn Cup meeting to 08:15 and the first game to 09:00.'],
    ['calendar', 'Save the event', 'Open its date in Calendar. The earlier meeting time tells you when to be there.'],
  ] : [
    ['calendar', 'Choose a date in Calendar', 'Tap an event to see its people, place and times.'],
    ['clock', 'Check the meeting time', 'A cup can have an 08:15 meeting and a 09:00 first game. Plan to arrive for the meeting.'],
  ];
  const access = s.privateFamily && !s.deviceOnly ? btn('Private household access', 'private-access') :
    !s.privateFamily && s.mode !== 'demo' ? btn('Family members', 'people') : '';
  const mail = emailSteps(s);
  return [guideTitle, '<p class="guide-intro">' + H(whereSaved(s)) + '</p>' +
    topic('calendar', editable ? 'Save an event' : 'View an event', eventSteps,
      editable ? btn('Add to calendar', 'add') : '') +
    (editable ? topic('images', 'Add from a photo or chat screenshot', [
      ['upload', 'Choose the image', 'Tap +, then “Import an image.” Choose a chat, invitation, school notice or timetable.'],
      ['note', 'Pick out what matters', s.deviceOnly && !s.personalAi ? 'Tap “Read on this device” to extract the text without sending the photo anywhere.' :
        'With on-device rules, tap “Read on this device.” If you choose an AI reader, you can add guidance such as “Only add the Friday practice for Alva.”'],
      ['calendar', 'Review the calendar entries', 'Check the people, dates and times before saving.'],
    ], btn('Import an image', 'import')) : '') +
    topic('phones', 'Use a second phone', phoneSteps(s), access) +
    topic('email', 'Bring in an email', mail.steps, mail.action) + privacyGuide(s)];
}
