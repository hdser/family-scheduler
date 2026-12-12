import { extractForPeople } from '../shared/ai-extract.js';

export async function scriptReader(deployment, householdId, token, body, request = fetch) {
  const url = 'https://script.google.com/macros/s/' + encodeURIComponent(deployment) + '/exec';
  async function send(payload) {
    // Apps Script handles simple POSTs and serves the JSON response through a Google redirect.
    const response = await request(url, {method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({...payload,householdId,token}),
      signal:AbortSignal.timeout(150000)});
    if (!response.ok) throw Error('Could not reach the Samdag household reader.');
    const result = await response.json();
    if (result.error) throw Error(result.error);
    return result.data;
  }
  if (body.action === 'settings') return send({action:'settings'});
  return extractForPeople({input:body.input,context:body.context,readSchedule:({input,context}) => {
    const {text,images,hint,mailSender,imageDescription} = input;
    return send({action:'read',input:{text,images,hint,mailSender,imageDescription},context});
  }});
}
