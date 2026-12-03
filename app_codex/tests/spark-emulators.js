import config from '../firebase.spark.json' with { type: 'json' };

// Separate from the Functions test suite so both can run at once.
export const projectId = 'demo-team-sheet-spark';
export const host = '127.0.0.1';
export const ports = Object.fromEntries(['auth', 'firestore', 'hosting', 'hub', 'logging']
  .map(service => [service, config.emulators[service].port]));
export const origin = 'http://' + host + ':' + ports.hosting;
export const authOrigin = 'http://' + host + ':' + ports.auth;
