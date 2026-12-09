// Team Sheet's server functions (Firebase Cloud Functions, EU region).
//   api               HTTPS, served at /api/** through Hosting: the widget's key and feed
//   createWidgetCode  callable: a one-time code to connect the Android widget
//   sendTestPush      callable: a test notification to the caller's phones
//   readMessage       callable: Claude reads a message or screenshot for the add sheet
//   createInvite, acceptInvite  callables: invite a parent or a viewer by link
//   createFeed, revokeFeed      callables: private calendar feeds (served by api at /api/ics/)
//   onBoardWrite, replanReminders, sendReminders  reminders and change alerts (reminders.js)
//   rotateInbox, applyReview, dismissReview  email intake: the address and Needs review
//   exportHousehold, deleteHousehold, deleteAccount  your data: download it, or delete it

import "./src/setup.js"; // first: the region and the Admin SDK, before any function is defined

export { api } from "./src/api.js";
export { createWidgetCode } from "./src/widget.js";
export { sendTestPush } from "./src/push.js";
export { readMessage } from "./src/ai.js";
export { acceptInvite, createInvite } from "./src/invites.js";
export { createFeed, revokeFeed } from "./src/feeds.js";
export { onBoardWrite, replanReminders, sendReminders } from "./src/reminders.js";
export { rotateInbox } from "./src/inbox.js";
export { applyReview, dismissReview } from "./src/review.js";
export { deleteAccount, deleteHousehold, exportHousehold } from "./src/data.js";
