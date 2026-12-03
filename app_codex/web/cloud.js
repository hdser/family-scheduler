import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut,
  connectAuthEmulator,
  onAuthStateChanged,
} from 'firebase/auth';
import { getFirestore, collection, doc, onSnapshot, connectFirestoreEmulator } from 'firebase/firestore';
import { getMessaging, isSupported, getToken, deleteToken, onMessage } from 'firebase/messaging';
import { runtime } from './firebase-config.js';
const app = initializeApp(runtime.firebase);
const auth = getAuth(app);
const db = getFirestore(app);
if (runtime.emulators) {
  connectAuthEmulator(auth, location.protocol + '//' + location.hostname + ':19099', {
    disableWarnings: true,
  });
  connectFirestoreEmulator(db, location.hostname, 18080);
}
export const observeAuth = (callback) => onAuthStateChanged(auth, callback);
export async function login(email, password, create = false) {
  if (email && create) {
    const result = await createUserWithEmailAndPassword(auth, email, password);
    await sendEmailVerification(result.user);
    return result;
  }
  if (email) return signInWithEmailAndPassword(auth, email, password);
  const provider = new GoogleAuthProvider();
  if (new URLSearchParams(location.search).has('invite')) provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}
export const refreshUser = async () => {
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true);
};
export const verifyEmail = () => sendEmailVerification(auth.currentUser);
export const logout = () => signOut(auth);
export function watchDoc(path, callback, error) {
  return onSnapshot(
    doc(db, ...path),
    { includeMetadataChanges: true },
    (snapshot) => {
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
      if (!snapshot.empty || !snapshot.metadata.fromCache)
        callback(snapshot.docs.map((d) => ({ ...d.data(), id: d.id })));
    },
    error,
  );
}
export async function request(path, body, method = 'POST') {
  const user = auth.currentUser;
  if (!user) throw Error('Sign in to continue.');
  if (path === 'invites/accept') {
    await user.reload();
    await user.getIdToken(true);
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
    await r.showNotification(message.notification?.title || message.data?.title || 'Family Team Sheet', {
      body: message.notification?.body || message.data?.body,
      tag: message.data?.tag,
      data: { url: message.data?.url || message.fcmOptions?.link || '/' },
    });
  });
}
