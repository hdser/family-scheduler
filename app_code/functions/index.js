// Team Sheet's server functions (Firebase Cloud Functions, EU region).
//   api               HTTPS, served at /api/** through Hosting: the widget's key and feed
//   createWidgetCode  callable: a one-time code to connect the Android widget
//   sendTestPush      callable: a test notification to the caller's phones
//   readMessage       callable: Claude reads a message or screenshot for the add sheet

import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/options";

initializeApp();
setGlobalOptions({ region: "europe-west1", maxInstances: 10 });

export { api } from "./src/api.js";
export { createWidgetCode } from "./src/widget.js";
export { sendTestPush } from "./src/push.js";
export { readMessage } from "./src/ai.js";
