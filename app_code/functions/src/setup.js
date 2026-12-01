// Runs before any function is defined (index.js imports it first): ES modules evaluate their
// imports before their own code, so settings made in index.js itself would come too late.
import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/options";

initializeApp();
setGlobalOptions({ region: "europe-west1", maxInstances: 10 });
