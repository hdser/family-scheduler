import { H } from './ui.js';

import { plainMailbox } from '../shared/gmail-approval.js';

export function gmailFilterXml(sender, recipient) {
  if (!plainMailbox(sender)) throw Error('Enter one sender’s full email address, such as coach@example.com.');
  if (!plainMailbox(recipient)) throw Error('Open Email forwarding to check your receiving address.');
  const now = new Date(), id = now.getTime(), updated = now.toISOString();
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:apps="http://schemas.google.com/apps/2006">
  <title>Mail Filters</title><id>tag:mail.google.com,2008:filters:${id}</id><updated>${updated}</updated>
  <author><name>Samdag</name></author>
  <entry>
    <category term="filter"/><title>Mail Filter</title><id>tag:mail.google.com,2008:filter:${id}</id>
    <updated>${updated}</updated><content/>
    <apps:property name="from" value="${H(sender)}"/>
    <apps:property name="forwardTo" value="${H(recipient)}"/>
  </entry>
</feed>`;
}
