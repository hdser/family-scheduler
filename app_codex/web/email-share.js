export function isEmailFile(file) {
  return file?.type === 'message/rfc822' || /\.eml$/i.test(file?.name || '');
}

export function looksLikeEmail(text) {
  return /^(?:subject|ämne|from|från):\s*\S/im.test(text) ||
    /(?:forwarded message|vidarebefordrat meddelande|ursprungligt meddelande|original message)/i.test(text) ||
    /^(?:hej|hejsan|hello|hi|dear)\b[^\n.!?]{0,80}(?:[,!.]|\n)\s*\S/imu.test(text);
}

export function sharedInput(form) {
  const files = form.getAll('files').filter(file => typeof file !== 'string' && file.size);
  const title = String(form.get('title') || '').trim(), body = String(form.get('text') || '').trim();
  const url = String(form.get('url') || '').trim();
  if (files.some(isEmailFile)) {
    if (files.length !== 1) throw Error('Share one email file at a time.');
    return { kind: 'email', text: '', files };
  }
  // Share intents frequently omit the originating application. Only use the
  // email review when the text itself has a subject/header or a letter greeting.
  const mailText = !files.length && (looksLikeEmail(body) || (title && !url && body.includes('\n')));
  const heading = mailText ? (title && !/^(?:subject|ämne):/im.test(body) ? 'Subject: ' + title : '') : title;
  return { kind: mailText ? 'email' : null, text: [heading, body, url].filter(Boolean).join('\n'), files };
}
