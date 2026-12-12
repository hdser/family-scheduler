import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  deleteUser,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  linkWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  connectAuthEmulator,
  onAuthStateChanged,
} from 'firebase/auth';
import { getFirestore, collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, connectFirestoreEmulator } from 'firebase/firestore';
import { getMessaging, isSupported, getToken, deleteToken, onMessage } from 'firebase/messaging';
import { runtime } from './firebase-config.js';
const usesSamdagDomain = location.origin === 'https://samdag.com' && runtime.firebase.projectId === 'phoneapp-bf45e';
const app = initializeApp(usesSamdagDomain ? { ...runtime.firebase, authDomain: 'samdag.com' } : runtime.firebase);
const auth = getAuth(app);
const db = getFirestore(app);
if (runtime.emulators) {
  connectAuthEmulator(auth, location.protocol + '//' + location.hostname + (runtime.spark ? ':19089' : ':19099'), {
    disableWarnings: true,
  });
  connectFirestoreEmulator(db, location.hostname, runtime.spark ? 18089 : 18080);
}
export const observeAuth = (callback) => onAuthStateChanged(auth, callback);
let pendingGoogleLink;
export function forgetGoogleLink() {
  pendingGoogleLink = null;
}
function googleError(error) {
  if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/redirect-cancelled-by-user',
    'auth/user-cancelled'].includes(error.code)) return;
  if (error.code === 'auth/account-exists-with-different-credential') {
    const email = error.customData?.email;
    const credential = GoogleAuthProvider.credentialFromError(error);
    if (email && credential) {
      pendingGoogleLink = { email, credential };
      return { linkEmail: email };
    }
    throw Error('This address already has a Samdag account. Choose Continue with email to sign in.');
  }
  const reason = {
    'auth/popup-blocked': 'Allow the Google sign-in window in your browser, then try again.',
    'auth/network-request-failed': 'Connect to the internet, then try Google sign-in again.',
    'auth/operation-not-allowed': 'Google sign-in is unavailable on this site. You can continue with email.',
    'auth/unauthorized-domain': 'Google sign-in is unavailable on this site. You can continue with email.',
  }[error.code];
  throw Error(reason || 'Google sign-in could not finish. Try again or continue with email.');
}
export const completeGoogleRedirect = () => getRedirectResult(auth).catch(googleError);
export async function connectGoogle(password) {
  const link = pendingGoogleLink;
  if (!link) throw Error('Choose Continue with Google again.');
  let user;
  try {
    ({ user } = await signInWithEmailAndPassword(auth, link.email, password));
  } catch (error) {
    if (['auth/invalid-credential', 'auth/wrong-password'].includes(error.code))
      throw Error('Check your existing Samdag password and try again.');
    throw error;
  }
  try {
    if (pendingGoogleLink !== link || auth.currentUser?.uid !== user.uid || user.email?.toLowerCase() !== link.email.toLowerCase())
      throw Error('The active account changed.');
    await linkWithCredential(user, link.credential);
  } catch {
    throw Error('You signed in with your password. To connect Google, sign out and choose Continue with Google again.');
  } finally {
    forgetGoogleLink();
  }
}
export async function login(email, password, create = false) {
  if (email && create) {
    const result = await createUserWithEmailAndPassword(auth, email, password);
    await sendEmailVerification(result.user);
    return result;
  }
  if (email) return signInWithEmailAndPassword(auth, email, password);
  const provider = new GoogleAuthProvider();
  if (new URLSearchParams(location.search).has('invite')) provider.setCustomParameters({ prompt: 'select_account' });
  const mobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const sameOrigin = runtime.emulators || location.host === app.options.authDomain;
  return (mobile && sameOrigin ? signInWithRedirect(auth, provider) : signInWithPopup(auth, provider))
    .catch(googleError);
}
export const refreshUser = async () => {
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
};
export const verifyEmail = () => sendEmailVerification(auth.currentUser);
export const logout = () => signOut(auth);
export async function checkDeletedUser(uid) {
  const user = auth.currentUser;
  if (user?.uid !== uid) return;
  try {
    await user.reload();
  } catch (error) {
    if (!['auth/user-not-found', 'auth/user-token-expired', 'auth/invalid-user-token'].includes(error.code))
      throw error;
    if (auth.currentUser?.uid === uid) await signOut(auth);
  }
}
function deletionUser(uid) {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw Error('Your signed-in account changed. Open account settings again.');
  return user;
}
export async function deletionNeedsVerification(uid) {
  const token = await deletionUser(uid).getIdTokenResult();
  return Date.now() >= Date.parse(token.authTime) + 5 * 60_000;
}
export async function verifyDeletion(uid, method, password) {
  const user = deletionUser(uid);
  try {
    if (method === 'password') {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
    } else {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ login_hint: user.email || '' });
      await reauthenticateWithPopup(user, provider);
    }
    await deletionUser(uid).getIdToken(true);
  } catch (error) {
    if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(error.code)) return false;
    if (error.code === 'auth/user-mismatch') throw Error('Choose the Google account shown here.');
    if (['auth/invalid-credential', 'auth/wrong-password'].includes(error.code))
      throw Error('Check your Samdag password and try again.');
    throw error;
  }
  return true;
}
export async function deleteAccount(uid) {
  if (await deletionNeedsVerification(uid)) throw Object.assign(Error('Confirm your identity to delete this account.'),
    { code: 'auth/requires-recent-login' });
  if (runtime.spark) {
    const { householdRequest } = await import('./spark-households.js');
    await householdRequest(db, deletionUser(uid), 'delete-account', {});
    await deleteUser(deletionUser(uid));
  } else {
    deletionUser(uid);
    await request('delete-account', {});
    if (auth.currentUser?.uid === uid) await signOut(auth);
  }
}

export function watchDoc(path, callback, error) {
  return onSnapshot(
    doc(db, ...path),
    { includeMetadataChanges: true },
    (snapshot) => {
      // Spark offline data comes from the explicit, trusted household cache.
      if (runtime.spark && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)) return;
      if (snapshot.exists() || !snapshot.metadata.fromCache)
        callback(snapshot.exists() ? { ...snapshot.data(), id: snapshot.id } : null);
    },
    error,
  );
}
export function watchList(path, callback, error) {
  return onSnapshot(
    collection(db, ...path),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (runtime.spark && (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)) return;
      if (!snapshot.empty || !snapshot.metadata.fromCache)
        callback(snapshot.docs.map((d) => ({ ...d.data(), id: d.id })));
    },
    error,
  );
}
async function fundedReader(householdId, body) {
  if (runtime.readerDeployment) {
    const { scriptReader } = await import('./script-reader.js');
    return scriptReader(runtime.readerDeployment, householdId, await auth.currentUser.getIdToken(), body);
  }
  const { getFunctions, httpsCallable, connectFunctionsEmulator } = await import('firebase/functions');
  const functions = getFunctions(app, 'europe-west1');
  if (runtime.emulators) connectFunctionsEmulator(functions, location.hostname, 15001);
  const call = httpsCallable(functions, 'householdReader', { timeout:150000 });
  return (await call({householdId, ...body})).data;
}
export async function request(path, body, method = 'POST') {
  const user = auth.currentUser;
  if (!user) throw Error('Sign in to continue.');
  if (path === 'invites/accept') {
    await user.reload();
    await user.getIdToken(true);
  }
  if (runtime.spark) {
    try {
      const [prefix, hid, resource, name, id] = path.split('/').map(decodeURIComponent);
      if (runtime.fundedImports && prefix === 'households' && resource === 'funded-import' && method === 'POST')
        return fundedReader(hid, {action:'read', input:body.input, context:body.context});
      if (prefix === 'households' && resource === 'records' && id) {
        const { recordRequest } = await import('./spark-records.js');
        return await recordRequest(db, user, hid, name, id, body, method);
      }
      const { householdRequest } = await import('./spark-households.js');
      const result = await householdRequest(db, user, path, body || {}, method);
      if (runtime.fundedImports && prefix === 'households' && resource === 'settings' && method === 'GET') {
        try {
          return {...result, ...await fundedReader(hid, {action:'settings'})};
        } catch {
          return {...result, fundedImports:false, aiProviders:[], fundedReaderUnavailable:true};
        }
      }
      if (result === undefined) throw Object.assign(Error('This action requires the full-service edition.'), { status: 400 });
      return result;
    } catch (error) {
      if (error.status) throw error;
      const status = { 'permission-denied': 403, unauthenticated: 401, 'not-found': 404,
        'already-exists': 409, 'invalid-argument': 400, 'resource-exhausted': 429 }[error.code];
      if (status) throw Object.assign(Error(status === 403 ? 'Your account does not have permission for this change.' : error.message), { status });
      throw error;
    }
  }
  const response = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await user.getIdToken()) },
    ...(method === 'GET' ? {} : { body: JSON.stringify(body || {}) }),
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Object.assign(
      Error(
        data.message ||
          data.error?.message ||
          (typeof data.error === 'string' && data.error) ||
          'The server could not save this change.',
      ),
      { status: response.status, data },
    );
  return data;
}
export async function pushToken(enabled) {
  if (!(await isSupported())) throw Error('This browser does not support notifications.');
  const messaging = getMessaging(app);
  if (!enabled) {
    await deleteToken(messaging);
    return null;
  }
  if ((await Notification.requestPermission()) !== 'granted')
    throw Error('Notifications are off in the browser or Android settings.');
  const registration = await navigator.serviceWorker.ready;
  return getToken(messaging, { serviceWorkerRegistration: registration, vapidKey: runtime.vapidKey });
}
export async function foregroundNotifications() {
  if (!(await isSupported())) return;
  onMessage(getMessaging(app), async (message) => {
    if (Notification.permission !== 'granted') return;
    const r = await navigator.serviceWorker.ready;
    await r.showNotification(message.notification?.title || message.data?.title || 'Samdag', {
      body: message.notification?.body || message.data?.body,
      tag: message.data?.tag,
      data: { url: message.data?.url || message.fcmOptions?.link || '/' },
    });
  });
}

export async function exportAgenda(hid, names = ['people', 'clubs', 'events', 'routine', 'timetable', 'breaks', 'todos', 'teamSymbols']) {
  const household = doc(db, 'households', hid);
  const [detail, ...lists] = await Promise.all([getDocFromServer(household),
    ...names.map(name => getDocsFromServer(collection(household, name)))]);
  return { household: { ...detail.data(), id: hid },
    ...Object.fromEntries(names.map((name, i) => [name, lists[i].docs.map(row => ({ ...row.data(), id: row.id }))])) };
}
