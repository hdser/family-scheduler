import { gcm } from '@noble/ciphers/aes';
import { automaticMailRows, emailIdentity } from '../shared/mail-import.js';

// The Apps Script editor supplies these services. Only Firebase requests use UrlFetchApp.
const props = () => PropertiesService.getUserProperties();
const utf8 = (s) => Uint8Array.from(Utilities.newBlob(s).getBytes());
const signed = (bytes) => Array.from(new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const b64 = (bytes) => Utilities.base64EncodeWebSafe(signed(bytes)).replace(/=+$/g, '');
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const mac = (key, text) =>
  Uint8Array.from(Utilities.computeHmacSha256Signature(signed(utf8(text)), signed(key)));

const stateKey = (config, name) => config.managed ? 'family.' + config.householdId + '.' + name : name;
function readState(config, name) { return props().getProperty(stateKey(config,name)); }
function writeState(config, name, value) { props().setProperty(stateKey(config,name),value); }
function request(url, data, token, method = 'post', form = false) {
  const payload = form
    ? Object.entries(data)
        .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v))
        .join('&')
    : JSON.stringify(data);
  const response = UrlFetchApp.fetch(url, {
    method,
    contentType: form ? 'application/x-www-form-urlencoded' : 'application/json',
    ...(method === 'get' || method === 'delete' ? {} : {payload}),
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    muteHttpExceptions: true,
    followRedirects: false,
  });
  const code = response.getResponseCode();
  if (code < 200 || code >= 300)
    throw Object.assign(Error('KinDay connection returned HTTP ' + code + '.'), {status:code});
  return JSON.parse(response.getContentText() || '{}');
}
function db(config) {
  return (
    'https://firestore.googleapis.com/v1/projects/' +
    encodeURIComponent(config.projectId) +
    '/databases/(default)/documents/privateVaults/' +
    config.householdId
  );
}
function signIn(config, pair = false) {
  const saved = readState(config,'refresh');
  let token, uid, refresh;
  if (saved) {
    const result = request(
      'https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(config.apiKey),
      { grant_type: 'refresh_token', refresh_token: saved },
      null,
      'post',
      true,
    );
    token = result.id_token;
    uid = result.user_id;
    refresh = result.refresh_token;
  } else {
    const user = request(
      'https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + encodeURIComponent(config.apiKey),
      { returnSecureToken: true },
    );
    token = user.idToken;
    uid = user.localId;
    refresh = user.refreshToken;
  }
  if (pair || !saved)
    request(
      db(config) + '/devices/' + uid,
      { fields: { role: { stringValue: 'mail' }, capability: { stringValue: config.capability } } },
      token,
      'patch',
    );
  writeState(config,'refresh', refresh);
  return token;
}
function singleAddress(header) {
  const raw = String(header || '')
    .trim()
    .toLowerCase();
  if (/^[^<>\s,;"]+@[^<>\s,;"]+$/.test(raw)) return raw;
  // Leave groups, lists and unusual recipient syntax for manual review.
  return /^(?:"[^"\r\n]*"|[^<>,;"\r\n]*)\s*<([^<>\s]+)>$/.exec(raw)?.[1] || '';
}
function isMailboxOwner(header, tagged) {
  const address = singleAddress(header);
  return (
    /^[a-z0-9.]+@gmail\.com$/.test(address) &&
    address.split('@')[0].replaceAll('.', '') === tagged.split('+')[0].replaceAll('.', '')
  );
}
function eligible(mail, config, trustedLabel) {
  const labels = mail.labelIds || [],
    headers = mail.payload?.headers || [];
  if (labels.some((l) => ['SPAM', 'TRASH', 'DRAFT'].includes(l))) return false;
  if (
    !headers.some(
      (h) => /^(?:to|cc|delivered-to)$/i.test(h.name) && singleAddress(h.value) === config.address,
    )
  )
    return false;
  return (
    (trustedLabel && labels.includes(trustedLabel)) ||
    (labels.includes('SENT') &&
      headers.some((h) => /^from$/i.test(h.name) && isMailboxOwner(h.value, config.address)))
  );
}
function body(part) {
  if (!part || part.filename || part.body?.attachmentId) return '';
  if (part.mimeType === 'text/plain' && part.body?.data && part.body.data.length <= 180000)
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(part.body.data)).getDataAsString('UTF-8');
  return (part.parts || []).map(body).filter(Boolean).join('\n');
}
export function delivery(config, row) {
  const key = Uint8Array.from(Utilities.base64DecodeWebSafe(config.deliveryKey + '='));
  const id = hex(mac(key, 'document\n' + emailIdentity(row)));
  const plaintext = JSON.stringify(row);
  // Domain-separated HMAC of the document and exact plaintext gives retries the same envelope.
  const iv = mac(key, 'nonce\n' + id + '\n' + plaintext).slice(0, 12);
  const aad = utf8(JSON.stringify(['family-team-sheet-vault', 1, config.householdId + '_' + id, 1]));
  const ciphertext = gcm(key, iv, aad).encrypt(utf8(plaintext));
  return { id, envelope: { v: 1, iv: b64(iv), ciphertext: b64(ciphertext) } };
}
export function runPage(config, state, now, google, send) {
  const end = state.end || Math.floor(now / 1000);
  if (end <= state.from) return state;
  const q =
    '{to:' +
    config.address +
    ' cc:' +
    config.address +
    ' deliveredto:' +
    config.address +
    '} after:' +
    (state.from - 1) +
    ' before:' +
    end;
  const page = google.list(q, state.page);
  const trustedLabel = page.messages?.length ? google.label() : '';
  for (const { id } of page.messages || []) {
    const meta = google.get(id, 'metadata');
    if (!meta || Number(meta.internalDate) < state.from * 1000 || !eligible(meta, config, trustedLabel))
      continue;
    const mail = google.get(id, 'full');
    if (!mail || !eligible(mail, config, trustedLabel)) continue;
    const plain = body(mail.payload);
    if (!plain || plain.length > 120000) continue;
    const subject = mail.payload.headers.find((h) => /^subject$/i.test(h.name))?.value || '';
    const date = new Date(Number(mail.internalDate));
    const today = Utilities.formatDate(date, config.timezone, 'yyyy-MM-dd');
    const text = 'Subject: ' + subject + '\nDate: ' + today + '\n\n' + plain;
    for (const row of automaticMailRows(text, { today, timezone: config.timezone, people: config.people }))
      send(delivery(config, row));
  }
  return page.nextPageToken ? { from: state.from, end, page: page.nextPageToken } : { from: end };
}
const gmail = {
  list: (q, pageToken) =>
    Gmail.Users.Messages.list('me', {
      q,
      maxResults: 20,
      fields: 'messages(id),nextPageToken',
      ...(pageToken ? { pageToken } : {}),
    }),
  label: () => (Gmail.Users.Labels.list('me').labels || []).find((l) => l.name === 'KinDay/Auto')?.id,
  get(id, format) {
    try {
      return Gmail.Users.Messages.get('me', id, {
        format,
        ...(format === 'metadata'
          ? {
              fields: 'id,internalDate,labelIds,payload(headers)',
              metadataHeaders: ['To', 'Cc', 'Delivered-To', 'From'],
            }
          : { fields: 'id,internalDate,labelIds,payload' }),
      });
    } catch (error) {
      if (/not found|requested entity was not found/i.test(String(error))) return null;
      throw error;
    }
  },
};
function report(config, token) {
  const database = 'projects/' + config.projectId + '/databases/(default)/documents';
  request(
    'https://firestore.googleapis.com/v1/' + database + ':commit',
    {
      writes: [
        {
          transform: {
            document: database + '/privateVaults/' + config.householdId + '/links/mail',
            fieldTransforms: [{ fieldPath: 'lastRun', setToServerValue: 'REQUEST_TIME' }],
          },
        },
      ],
    },
    token,
  );
  writeState(config,'reported', String(Date.now()));
}
function syncPage(config, token) {
  const saved = readState(config,'cursor');
  if (!saved) throw Error('Run installKinDay first.');
  let delivered = false;
  const next = runPage(config, JSON.parse(saved), Date.now(), gmail, ({ id, envelope }) => {
    delivered = true;
    token ||= signIn(config);
    request(
      db(config) + '/mailEvents/' + id,
      {
        fields: {
          v: { integerValue: '1' },
          iv: { stringValue: envelope.iv },
          ciphertext: { stringValue: envelope.ciphertext },
        },
      },
      token,
      'patch',
    );
  });
  if (delivered || Date.now() - Number(readState(config,'reported') || 0) >= 3600000)
    report(config, token || signIn(config));
  writeState(config,'cursor', JSON.stringify(next));
}
export function sync(config) {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return;
  try { syncPage(config); } finally { lock.releaseLock(); }
}
export function install(config) {
  const mailbox = Gmail.Users.getProfile('me').emailAddress.toLowerCase();
  if (!isMailboxOwner(mailbox, config.address))
    throw Error('Open this script in the Gmail account for the tagged address.');
  const token = signIn(config, true);
  if (!readState(config,'cursor'))
    writeState(config,'cursor', JSON.stringify({ from: Math.floor(Date.now() / 1000) }));
  if (!ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'syncKinDay'))
    ScriptApp.newTrigger('syncKinDay').timeBased().everyMinutes(5).create();
  report(config, token);
}
export function stop() {
  for (const trigger of ScriptApp.getProjectTriggers())
    if (trigger.getHandlerFunction() === 'syncKinDay') ScriptApp.deleteTrigger(trigger);
  props().deleteProperty('cursor');
  props().deleteProperty('refresh');
  props().deleteProperty('reported');
}

// One publisher deployment serves many callers. Google isolates user properties and triggers per account.
const familyIds = () => props().getKeys().filter(k => /^family\.[a-f0-9]{32}\.config$/.test(k)).map(k => k.split('.')[1]);
function pruneManagedTimer() {
  if (familyIds().length) return;
  for (const timer of ScriptApp.getProjectTriggers())
    if (timer.getHandlerFunction() === 'checkFamilyMail') ScriptApp.deleteTrigger(timer);
}
function removeFamily(config) {
  for (const key of ['config','cursor','reported','refresh']) props().deleteProperty(stateKey(config,key));
  pruneManagedTimer();
}
function locked(operation) {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(5000)) throw Error('A check is in progress. Try again in a moment.');
  try { return operation(); } finally { lock.releaseLock(); }
}
function readPair(project, householdId, key) {
  if (!/^[a-f0-9]{32}$/.test(householdId) || !/^[A-Za-z0-9_-]{43}$/.test(key))
    throw Error('Open automatic sync from the family’s Email forwarding screen.');
  const base = { ...project, householdId };
  const pairPath = db(base) + '/mailSetup/current';
  let doc;
  try { doc = request(pairPath, null, null, 'get'); }
  catch { throw Error('Setup expired or was cancelled. Open KinDay and start setup again.'); }
  const bytes = s => Uint8Array.from(Utilities.base64DecodeWebSafe(s + '='.repeat((4-s.length%4)%4)));
  const aad = utf8(JSON.stringify(['family-team-sheet-vault',1,householdId,0]));
  let input;
  try {
    const plain = gcm(bytes(key),bytes(doc.fields.iv.stringValue),aad).decrypt(bytes(doc.fields.ciphertext.stringValue));
    input = JSON.parse(Utilities.newBlob(signed(plain)).getDataAsString('UTF-8'));
  } catch { throw Error('A newer setup is available. Open KinDay and start setup again.'); }
  if (input.householdId !== householdId || !/^[a-f0-9]{32}$/.test(input.capability) ||
      !/^[A-Za-z0-9_-]{43}$/.test(input.deliveryKey) ||
      !/^[a-z0-9.]+\+(?:kinday-[a-f0-9]{12}|teamsheet-[a-f0-9]{24})@gmail\.com$/.test(input.address) ||
      !Array.isArray(input.people) || typeof input.timezone !== 'string')
    throw Error('Open the family and restart setup.');
  if (!isMailboxOwner(Gmail.Users.getProfile('me').emailAddress, input.address))
    throw Error('Choose the Google account that receives the family forwarding address.');
  const config = {...base, managed:true, capability:input.capability, deliveryKey:input.deliveryKey,
    address:input.address, timezone:input.timezone, people:input.people};
  return {config,doc};
}
export function previewFamily(project, householdId, key) {
  return readPair(project, householdId, key).config.address;
}
export function enableFamily(project, householdId, key) {
  return locked(() => {
    const {config,doc} = readPair(project, householdId, key);
    const data = JSON.stringify(config);
    if (utf8(data).length > 8500) throw Error('This household exceeds the Google sync profile limit.');
    const before = Object.fromEntries(['config','refresh','cursor','reported'].map(k => [k,readState(config,k)]));
    const previous = before.config;
    if (!previous && familyIds().length >= 12) throw Error('This Gmail account has reached its limit of connected calendars.');
    try {
      const token = signIn(config,true);
      if (!previous || JSON.parse(previous).capability !== config.capability)
        writeState(config,'cursor',JSON.stringify({from:Math.floor(Date.now()/1000)}));
      writeState(config,'config',data);
      if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'checkFamilyMail'))
        ScriptApp.newTrigger('checkFamilyMail').timeBased().everyMinutes(5).create();
      // Consume exactly the displayed setup and acknowledge the active timer in the same commit.
      const docRoot = 'projects/' + config.projectId + '/databases/(default)/documents';
      request('https://firestore.googleapis.com/v1/' + docRoot + ':commit',{writes:[
        {delete:doc.name, currentDocument:{updateTime:doc.updateTime}},
        {transform:{document:docRoot + '/privateVaults/' + householdId + '/links/mail',
          fieldTransforms:[{fieldPath:'lastRun',setToServerValue:'REQUEST_TIME'}]}}
      ]},token);
      writeState(config,'reported',String(Date.now()));
    } catch (error) {
      for (const [k,value] of Object.entries(before)) {
        if (value) writeState(config,k,value);
        else props().deleteProperty(stateKey(config,k));
      }
      pruneManagedTimer();
      throw error;
    }
    return true;
  });
}
export function checkFamilies() {
  locked(() => {
    let failed = false;
    for (const id of familyIds()) {
      const config = JSON.parse(props().getProperty('family.' + id + '.config'));
      try {
        const token = signIn(config);
        try { request(db(config) + '/grants/' + config.capability,null,token,'get'); }
        catch (error) {
          if (error.status !== 404) throw error;
          removeFamily(config);
          continue;
        }
        syncPage(config,token);
      } catch { failed = true; }
    }
    pruneManagedTimer();
    if (failed) throw Error('A family check could not finish. Google will retry at the next check.');
  });
}
