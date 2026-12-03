import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modalContent } from '../web/flows.js';
import { onboarding } from '../web/screens.js';

test('a signed-out invite opens account sign-in before household setup', () => {
  const html = onboarding({ mode: 'firebase', user: null }, { invite: 'example-invite' });
  assert.match(html, /Join a household/);
  assert.match(html, /Continue with email/);
  assert.doesNotMatch(html, /Create household|Accept invitation|Use a different account/);
});

test('sign-in becomes available only after switching accounts has finished', () => {
  const invite = 'example-invite';
  const previous = { email: 'previous@example.com', emailVerified: true };
  for (const user of [previous, null]) {
    const pending = onboarding({ mode: 'firebase', user }, { invite, switchingAccount: true });
    assert.match(pending, /Switching accounts/);
    assert.doesNotMatch(pending, /Continue with email|Continue with Google|Accept invitation|Use a different account/);
    const signingOut = onboarding({ mode: 'firebase', spark: true, user }, { switchingAccount: true });
    assert.match(signingOut, /Signing out/);
    assert.doesNotMatch(signingOut, /Continue with email|Continue with Google/);
  }
  const ready = onboarding({ mode: 'firebase', user: null }, { invite, switchingAccount: false });
  assert.match(ready, /Continue with email/);
});

for (const verified of [false, true]) {
  test('an invitation shows account switching and the next step for a ' + (verified ? 'verified' : 'new') + ' caregiver', () => {
    const user = { email: 'parent@example.com', emailVerified: verified };
    const state = { mode: 'firebase', user };
    const token = 'example-invite';
    const firstUse = onboarding(state, { invite: token });
    const [, existingHousehold] = modalContent({ ...state, household: { id: 'existing' } }, {}, { name: 'invite', id: token });
    for (const html of [firstUse, existingHousehold]) {
      assert.match(html, /parent@example\.com/);
      assert.match(html, /Use a different account/);
      if (verified) {
        assert.match(html, /Accept invitation/);
        assert.match(html, /data-id="example-invite"/);
      } else {
        assert.match(html, /I verified my email/);
        assert.doesNotMatch(html, /Accept invitation<\/button>/);
      }
    }
  });
}
