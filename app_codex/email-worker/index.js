import PostalMime from 'postal-mime';

// On a Cloudflare receiving MX, only the first Authentication-Results field is authoritative.
// This parser accepts the conservative unquoted subset we need. Other shapes go to human review.
export function authenticatedFrom(headers) {
  const fields = headers.filter((h) => h.key.toLowerCase() === 'from');
  if (fields.length !== 1) return false;
  const first = headers.find((h) => h.key.toLowerCase() === 'authentication-results')?.value || '';
  // Ignore nested comments and quoted properties while retaining real clause boundaries.
  const clauses = [];
  let clause = '',
    depth = 0,
    quoted = false,
    escaped = false;
  for (const char of first.replace(/\r?\n[\t ]+/g, ' ')) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if ((depth || quoted) && char === '\\') {
      escaped = true;
      continue;
    }
    if (depth) {
      if (char === '(') depth++;
      else if (char === ')') depth--;
      continue;
    }
    if (quoted) {
      if (char === '"') quoted = false;
      continue;
    }
    if (char === '(') {
      depth = 1;
      clause += ' ';
      continue;
    }
    if (char === '"') {
      quoted = true;
      clause += '?';
      continue;
    }
    if (char === ')') return false;
    if (char === ';') {
      clauses.push(clause.trim());
      clause = '';
    } else clause += char;
  }
  if (depth || quoted || escaped) return false;
  clauses.push(clause.trim());
  const parts = clauses;
  if (!/^mx\.cloudflare\.net(?:\s+1)?$/i.test(parts.shift() || '')) return false;
  const dmarc = parts.filter((p) => /^dmarc\s*=/i.test(p));
  return dmarc.length === 1 && /^dmarc\s*=\s*pass(?:\s|$)/i.test(dmarc[0]);
}
export function sourceInstant(mail) {
  const dates = mail.headers.filter((h) => h.key.toLowerCase() === 'date');
  // In a manual forward, the outer Date is when the forwarder sent the wrapper.
  const wrapper =
    /^\s*(?:fwd?|vb|wg|tr)\s*:/iu.test(mail.subject || '') ||
    /(?:begin forwarded message|forwarded message|vidarebefordrat meddelande|original message)/iu.test(
      mail.text || textFromHtml(mail.html),
    ) ||
    mail.attachments?.some((a) => a.mimeType === 'message/rfc822');
  if (
    wrapper ||
    dates.length !== 1 ||
    !/(?:[+-]\d{4}|\b(?:GMT|UT|UTC))(?=\s|$)/i.test(dates[0].value) ||
    !/^\d{4}-\d\d-\d\dT/.test(mail.date || '')
  )
    return null;
  const instant = Date.parse(mail.date);
  return Number.isFinite(instant) && instant <= Date.now() + 300000 ? new Date(instant).toISOString() : null;
}
const hex = (data) => Array.from(new Uint8Array(data), (v) => v.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder();
function textFromHtml(html) {
  return String(html || '')
    .replace(/<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)>/gi, '')
    .replace(/<\/(?:p|tr|div|li)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}
export default {
  async email(message, env) {
    if (message.rawSize > 8 * 1024 * 1024) {
      message.setReject('Please send a message smaller than 8 MB.');
      return;
    }
    if (!/^https:\/\//.test(env.INBOUND_URL || '') || !env.INBOUND_HMAC_SECRET)
      throw Error('Relay is not configured.');
    const parsed = await PostalMime.parse(message.raw, { attachmentEncoding: 'base64' });
    const from = parsed.from?.address;
    if (!from) {
      message.setReject('The message needs a sender.');
      return;
    }
    const images = (parsed.attachments || [])
      .filter(
        (f) =>
          !f.related && ['application/pdf', 'image/jpeg', 'image/webp', 'image/png'].includes(f.mimeType),
      )
      .map((f) => ({ mediaType: f.mimeType, data: f.content }));
    const text = parsed.text || textFromHtml(parsed.html);
    if (
      text.length > 31500 ||
      images.length > 4 ||
      images.reduce((n, f) => n + f.data.length, 0) > 8 * 1024 * 1024
    ) {
      message.setReject('This notice is too large. Send selected text or fewer attachments.');
      return;
    }
    const body = JSON.stringify({
      to: message.to,
      from,
      fromName: parsed.from?.name || '',
      authenticated: authenticatedFrom(parsed.headers),
      sentAt: sourceInstant(parsed),
      messageId:
        parsed.messageId ||
        hex(
          await crypto.subtle.digest(
            'SHA-256',
            enc.encode(JSON.stringify([from, parsed.subject, text, images])),
          ),
        ),
      subject: parsed.subject || '',
      text,
      images,
    });
    const stamp = String(Date.now()),
      key = await crypto.subtle.importKey(
        'raw',
        enc.encode(env.INBOUND_HMAC_SECRET),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      );
    const signature = hex(await crypto.subtle.sign('HMAC', key, enc.encode(stamp + '.' + body)));
    const response = await fetch(env.INBOUND_URL, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'X-Mail-Timestamp': stamp,
        'X-Mail-Signature': signature,
      },
      body,
    });
    if ([400, 403, 404, 410, 413, 422, 429].includes(response.status)) {
      message.setReject(
        'This forwarding address or message could not be accepted. Check your family inbox settings and import quota.',
      );
      return;
    }
    if (!response.ok) throw Error('The receiving service is temporarily unavailable.');
  },
};
