import { aiModels, claudeScheduleResult, claudeToolBody, scheduleTask } from '../shared/ai-extract.js';

const denied = 'This account does not have funded AI access to this household.';
const unavailable = 'The Samdag reader is unavailable. Try again later.';
const inactive = {fundedImports:false,aiProviders:[]};

function fail(message) { throw new ReaderError(message); }
class ReaderError extends Error {}

// Firestore verifies the signature, project and expiry of the same bearer token.
// Its rules allow reading accountClosures/{uid} only for that signed-in person.
function membership(project, household, token) {
  let uid;
  try {
    uid = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(token.split('.')[1])).getDataAsString()).sub;
  } catch { fail(denied); }
  if (typeof uid !== 'string' || !uid || uid.includes('/') || uid.length > 128) fail(denied);
  const documents = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(project) + '/databases/(default)/documents/';
  const get = path => UrlFetchApp.fetch(documents + path, {headers:{Authorization:'Bearer ' + token},
    followRedirects:false,muteHttpExceptions:true});
  const read = path => {
    const response = get(path), code = response.getResponseCode();
    if ([401,403,404].includes(code)) fail(denied);
    if (code !== 200) fail(unavailable);
    return JSON.parse(response.getContentText()).fields;
  };
  const id = encodeURIComponent(uid), home = 'households/' + encodeURIComponent(household);
  const role = read(home + '/members/' + id).role?.stringValue;
  if (!['owner','adult'].includes(role)) fail(denied);
  const closure = get('accountClosures/' + id).getResponseCode();
  if ([200,401,403].includes(closure)) fail(denied);
  if (closure !== 404) fail(unavailable);
  const fields = read(home);
  if (fields.deletedAt || fields.deleting?.booleanValue) fail(denied);
  return fields.timezone.stringValue;
}

function requestTask(input, context) {
  const images = input?.images || [];
  if (!context || JSON.stringify(context).length > 96000 || !Array.isArray(context.people) || context.people.length > 60 ||
      typeof (input?.text ?? '') !== 'string' || !Array.isArray(images) || images.length > 4)
    fail('Use a smaller selection of schedule entries.');
  let bytes = 0;
  for (const image of images) {
    if (!['image/png','image/jpeg','image/webp'].includes(image?.mediaType) ||
        typeof image.data !== 'string' || !image.data.length || image.data.length % 4 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data)) fail('Choose a JPEG, PNG or WebP image.');
    bytes += image.data.length / 4 * 3 - (image.data.match(/=*$/)[0].length);
  }
  if (bytes > 6 * 1024 * 1024) fail('Use up to 6 MB of images per import.');
  if (input.mailSender != null && (typeof input.mailSender !== 'string' || input.mailSender.length > 512))
    fail('The sender address is too long.');
  const hint = input.hint || {};
  const personId = /^p[0-9]{1,2}$/.test(hint.personId) ? hint.personId : null;
  const kind = ['school','work','event'].includes(hint.kind) ? hint.kind : null;
  return scheduleTask({text:input.text,images,mailSender:input.mailSender,imageDescription:input.imageDescription,
    hint:{personId,kind}}, context);
}

function quota(properties, household, month, reserve) {
  const key = 'usage.' + household;
  const current = () => {
    const record = JSON.parse(properties.getProperty(key) || '{}');
    return record.month === month ? record.count : 0;
  };
  if (!reserve) return {month,count:current(),limit:40};
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const count = current();
    if (count >= 40) fail('Your household has used its 40 AI imports this month.');
    properties.setProperty(key, JSON.stringify({month,count:count + 1}));
  } finally { lock.releaseLock(); }
}

// This separate owner-operated script has only the external-request OAuth scope.
export function handle(project, data) {
  const properties = PropertiesService.getScriptProperties();
  const {householdId,token,action} = data;
  if (typeof householdId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(householdId) ||
      typeof token !== 'string' || token.length > 16000 || !['settings','read'].includes(action)) fail(denied);
  const key = properties.getProperty('ANTHROPIC_API_KEY');
  const enabled = (properties.getProperty('FUNDED_HOUSEHOLDS') || '').split(',').map(id => id.trim()).includes(householdId);
  if (!enabled) {
    if (action === 'settings') return inactive;
    fail(denied);
  }
  let timezone;
  try { timezone = membership(project,householdId,token); }
  catch (error) {
    if (action === 'settings' && error instanceof ReaderError && error.message === denied) return inactive;
    throw error;
  }
  if (!key) fail(unavailable);
  const model = properties.getProperty('ANTHROPIC_MODEL') || aiModels.anthropic;
  const month = Utilities.formatDate(new Date(),timezone,'yyyy-MM');
  if (action === 'settings') return {fundedImports:true,aiProviders:['anthropic'],aiModels:{anthropic:model},
    usage:quota(properties,householdId,month,false)};
  const task = requestTask(data.input,{...data.context,timezone});
  quota(properties,householdId,month,true);
  const response = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method:'post',contentType:'application/json',headers:{'x-api-key':key,'anthropic-version':'2023-06-01'},
    payload:JSON.stringify(claudeToolBody({...task,model})),muteHttpExceptions:true,followRedirects:false,
  });
  if (response.getResponseCode() !== 200) fail('Claude could not complete this household import. Check Samdag’s provider account or try again later.');
  return claudeScheduleResult(JSON.parse(response.getContentText()));
}

export function post(project, event) {
  let result;
  try {
    if (!event?.postData || event.postData.contents.length > 8600000) fail('This import is too large.');
    result = {data:handle(project,JSON.parse(event.postData.contents))};
  } catch (error) {
    result = {error:error instanceof ReaderError ? error.message : unavailable};
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
