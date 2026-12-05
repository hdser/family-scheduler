import { btn, external } from './ui.js';

export function googleSyncSetup(modal) {
  const status = modal.lastGoogleRun ? 'Google last checked in ' + new Date(modal.lastGoogleRun).toLocaleString() + '.' : 'Awaiting the first check-in from Google.';
  return '<details><summary>Check Gmail every 5 minutes</summary><p role="status">' + status + '</p><p>Google can check for new forwards while all your devices are closed. Set this up once on a computer using the Gmail account for the family address.</p>' +
    '<ol class="forwarding-steps"><li>Open a blank private Apps Script project. In <b>Project Settings</b>, enable <b>Show “appsscript.json” manifest file in editor</b>.</li>' +
    '<li>In <b>Editor → appsscript.json</b>, replace the contents with the copied manifest and save.</li>' +
    '<li>In <b>Code.gs</b>, replace the contents with your copied family script and save. Keep the project private. The script includes the family address, profile names and a credential for submitting encrypted imports.</li>' +
    '<li>Select <b>installKinDay → Run</b> and approve Google’s permissions. Open <b>Triggers</b> to see the timer. <b>Executions</b> shows every check and any errors. KinDay receives a check-in on installation, on delivery and hourly while idle.</li></ol>' +
    external('Open Google Apps Script', 'https://script.google.com/home/projects/create') + '<div class="actions">' +
    btn('Copy manifest', 'gmail-script-manifest') + btn('Copy family script', 'gmail-script-code') + '</div>' +
    '<p>Test with a new forward from this Gmail account containing one clearly dated event. For mail forwarded by another person or a sender-specific filter, apply the Gmail label <b>KinDay/Auto</b> on arrival to approve automatic import. Other mail, attachments, changes and uncertain dates stay available in <b>Review forwarded mail</b>.</p>' +
    '<p>To stop, run <b>stopKinDay</b> in the script. Disconnecting Gmail here also revokes its access to the family. Copy a fresh script after changing the family profiles.</p></details>';
}
export async function scriptFile(type, getConfig) {
  const manifest = type === 'manifest';
  const response = await fetch('/google-sync/' + (manifest ? 'appsscript.json' : 'runner.txt'), {credentials:'same-origin'});
  if (!response.ok) throw Error('Could not load Google sync setup. Check your connection and try again.');
  const text = await response.text();
  if (manifest) { if (JSON.parse(text).runtimeVersion !== 'V8') throw Error('Refresh KinDay to use Google sync.'); return text; }
  if (!text.includes('KinDayRunner')) throw Error('Refresh KinDay to use Google sync.');
  const config = await getConfig();
  return 'const KINDAY = ' + JSON.stringify(config) + ';\n' + text + '\nfunction installKinDay(){ KinDayRunner.install(KINDAY); }\nfunction syncKinDay(){ KinDayRunner.sync(KINDAY); }\nfunction stopKinDay(){ KinDayRunner.stop(); }\n';
}
