// Read the body on this device. The template stays detached and inert, including
// tracking images and links. Keep table cells on one line per schedule row.
export function plainBody(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const body = template.content;
  for (const hidden of body.querySelectorAll('head,title,style,script,noscript,template,iframe,object,[hidden],[aria-hidden="true"]'))
    hidden.remove();
  for (const element of body.querySelectorAll('[style]')) {
    if (element.style?.display === 'none' || element.style?.visibility === 'hidden') element.remove();
  }
  for (const block of body.querySelectorAll('br,p,div,tr,li,h1,h2,h3,h4,h5,h6,blockquote,section')) {
    block.before('\n');
    block.after('\n');
  }
  for (const row of body.querySelectorAll('tr')) {
    if (row.cells.length > 1)
      for (const cell of row.cells) cell.textContent = cell.textContent.replace(/\s+/gu, ' ').trim() + ' ';
  }
  return body.textContent.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function readEmailFile(file) {
  if (!file?.size || (!/\.eml$/i.test(file.name || '') && file.type !== 'message/rfc822'))
    throw Error('Choose an email saved as an .eml file.');
  if (file.size > 6 * 1024 * 1024) throw Error('Choose an email file smaller than 6 MB.');
  const { default: PostalMime } = await import('postal-mime');
  const options = { maxNestingDepth: 32, maxHeadersSize: 128 * 1024 };
  let mail;
  try {
    mail = await PostalMime.parse(await file.arrayBuffer(), options);
    // Some clients forward the original message as the only attachment.
    if (!mail.text?.trim() && !mail.html?.trim() && mail.attachments.length === 1 &&
        mail.attachments[0].mimeType === 'message/rfc822')
      mail = await PostalMime.parse(mail.attachments[0].content, options);
  } catch {
    throw Error('KinDay could not read this email file. You can paste the original message instead.');
  }
  const body = mail.text?.trim() || (mail.html && plainBody(mail.html));
  if (!body) throw Error('This email has no readable message text. If the schedule is in an image, import the image.');
  const date = mail.headers.find(header => header.key === 'date')?.value;
  const from = mail.from?.address && (mail.from.name ? mail.from.name + ' <' + mail.from.address + '>' : mail.from.address);
  const headers = [from && 'From: ' + from.replace(/[\r\n]+/g, ' '), mail.subject && 'Subject: ' + mail.subject, date && 'Date: ' + date].filter(Boolean);
  return [...headers, '', body].join('\n').trim();
}
