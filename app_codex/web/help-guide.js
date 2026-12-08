import { btn, canEdit, H, icon, isOwner } from './ui.js';
import { canUseFamilyGmail, firstEmailGuide } from './gmail-forwarding-ui.js';

export const guideTitle = 'How KinDay works';

function topic(id, title, steps, action, openTopic) {
  const rows = steps.map(([glyph, label, detail]) =>
    '<li><span class="guide-mark">' + icon(glyph) + '</span><div><strong>' + H(label) +
    '</strong><p>' + H(detail) + '</p></div></li>').join('');
  return '<details class="guide-topic" name="guide-topic" data-topic="' + id + '"' +
    (id === openTopic ? ' open' : '') + '><summary>' + H(title) + '</summary>' +
    '<ol class="guide-steps">' + rows + '</ol>' + (action ? '<div class="actions">' + action + '</div>' : '') + '</details>';
}

function whereSaved(s) {
  if (s.deviceOnly) return 'This Android edition keeps your encrypted schedule on this phone and works in airplane mode.';
  if (s.localFamily) return 'This household’s encrypted calendar lives in this browser. You can turn on private sharing later.';
  if (s.privateFamily) return 'Your family’s devices encrypt calendar changes before syncing them. Firebase stores encrypted records and can see device IDs, access roles and sync activity.';
  if (s.mode === 'demo') return 'You’re exploring a fictional family. Changes to the demo stay on this device.';
  return 'You’re signed in to a shared household. Members see saved changes when their devices are online.';
}

function compareEditions(openTopic) {
  return '<details class="guide-topic" name="guide-topic" data-topic="editions"' +
    (openTopic === 'editions' ? ' open' : '') + '><summary>Compare the two editions</summary>' +
    '<div class="guide-editions"><div><strong>KinDay Local for Android</strong><p>Event → encrypted calendar on this phone.</p>' +
    '<p>Works in airplane mode, even on first launch. Transfer a backup file to give another phone its own copy.</p></div>' +
    '<div><strong>KinDay on the web</strong><p>Event → browser calendar → optional encrypted sync → family phones.</p>' +
    '<p>Keep the calendar in one browser or invite others to share updates. The owner can also connect a family Gmail inbox.</p></div></div></details>';
}

function phoneSteps(s) {
  if (s.deviceOnly || s.mode === 'demo') return [
    ['upload', 'Export on the first phone', 'In Settings, choose “Export schedule and logos.”'],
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
      ['inbox', 'Connect one family inbox', 'In Email forwarding, the owner chooses “Connect family Gmail.” Google grants read-only access to the whole selected mailbox. Your existing Gmail address works. KinDay creates a plus tag for this family.'],
      ['mail', 'Forward the whole message', 'Copy the family address. Everyone can forward to it from their own email app, even while the calendar is closed.'],
      ['tasks', 'Turn on checks', 'KinDay checks about every five minutes while open. Clear notices from recognized family emails are added automatically. Use “Review forwarded mail” for other notices. In Settings, Import reader lets you choose on-device rules or use your own AI key for approved forwards.'],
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

export function helpGuide(s, modal) {
  const openTopic = modal.topic === undefined ? 'calendar' : modal.topic;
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
      editable ? btn('Add to calendar', 'add') : '', openTopic) +
    (editable ? topic('images', 'Add from a photo or chat screenshot', [
      ['upload', 'Choose the image', 'Tap +, then “Import an image.” Choose a chat, invitation, school notice or timetable.'],
      ['note', 'Pick out what matters', s.deviceOnly && !s.personalAi ? 'Read the image alongside the form and enter the details.' :
        'You can leave the description empty, or say something like “Only add the Friday practice for Alva.” Choose a reader to send the image for review, or enter details yourself.'],
      ['calendar', 'Review the calendar entries', 'Check the people, dates and times before saving.'],
    ], btn('Import an image', 'import'), openTopic) : '') +
    topic('phones', 'Use a second phone', phoneSteps(s), access, openTopic) +
    topic('email', 'Bring in an email', mail.steps, mail.action, openTopic) + compareEditions(openTopic)];
}
