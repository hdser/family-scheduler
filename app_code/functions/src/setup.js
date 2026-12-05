// Runs before any function is defined (index.js imports it first): ES modules evaluate their
// imports before their own code, so settings made in index.js itself would come too late.
import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/options";
import { defineBoolean } from "firebase-functions/params";

// APP_CHECK=true (functions/.env): the app's own calls (reading messages, invitations, your
// data…) are refused without an App Check token, i.e. from anything but the Team Sheet page.
// The widget's, calendar apps' and the Email Worker's requests go to /api and have their own keys.
export const APP_CHECK = defineBoolean("APP_CHECK", { default: false, description: "Refuse the app's calls without an App Check token" });

initializeApp();
setGlobalOptions({ region: "europe-west1", maxInstances: 10, enforceAppCheck: APP_CHECK });
