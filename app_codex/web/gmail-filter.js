import { H } from './ui.js';

// Gmail's From field also supports search expressions. Accept a single literal mailbox.
function plainMailbox(value) {
  if (typeof value !== 'string' || value.length > 254 || value !== value.trim()) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local.length <= 64 && /^[a-z0-9][a-z0-9_%&'+-]*(?:\.[a-z0-9_%&'+-]+)*$/i.test(local) &&
    domain.includes('.') && domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

export function gmailFilterXml(sender, recipient) {
  if (!plainMailbox(sender)) throw Error('Enter one sender’s full email address, such as coach@example.com.');
  if (!plainMailbox(recipient)) throw Error('Open Email forwarding to check your receiving address.');
  const now = new Date(), id = now.getTime(), updated = now.toISOString();
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:apps="http://schemas.google.com/apps/2006">
  <title>Mail Filters</title><id>tag:mail.google.com,2008:filters:${id}</id><updated>${updated}</updated>
  <author><name>Family Team Sheet</name></author>
  <entry>
    <category term="filter"/><title>Mail Filter</title><id>tag:mail.google.com,2008:filter:${id}</id>
    <updated>${updated}</updated><content/>
    <apps:property name="from" value="${H(sender)}"/>
    <apps:property name="forwardTo" value="${H(recipient)}"/>
  </entry>
</feed>`;
}
