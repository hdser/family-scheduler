import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, sendEmailVerification } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, terminate } from 'firebase/firestore';
import { authOrigin, host, ports, projectId } from './spark-emulators.js';
import { verifyEmail } from './connected-household.js';

export async function createClient(t, label) {
  const instance = randomUUID();
  const app = initializeApp({ projectId, apiKey: 'demo', appId: '1:123:web:spark' }, instance);
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, authOrigin, { disableWarnings: true });
  connectFirestoreEmulator(db, host, ports.firestore);
  t.after(async () => { await terminate(db); await deleteApp(app); });
  const email = label + '-' + instance + '@example.com';
  const { user } = await createUserWithEmailAndPassword(auth, email, 'Local-fixture-password-42');
  return { db, user };
}

export async function verify(user) {
  await sendEmailVerification(user);
  await verifyEmail(user.email, authOrigin, projectId);
  await user.reload();
  await user.getIdToken(true);
  assert.equal(user.emailVerified, true);
}
