import test from 'node:test';
import assert from 'node:assert/strict';
import { usesFederation, validateFederation, workerCredentials } from '../functions/ai-identity.js';

const env = { SAMDAG_AI_AUTH:'federation', SAMDAG_AI_SERVICE_ACCOUNT:'worker@example.invalid',
  OPENAI_IDENTITY_PROVIDER_ID:'open-id', OPENAI_SERVICE_ACCOUNT_ID:'account-id',
  ANTHROPIC_FEDERATION_RULE_ID:'rule-id', ANTHROPIC_ORGANIZATION_ID:'org-id', ANTHROPIC_WORKSPACE_ID:'workspace-id' };

for (const provider of ['openai','anthropic']) test(provider + ' uses the worker identity only for the chosen audience', async () => {
  const calls = [];
  const credentials = await workerCredentials(provider, {env, request:async (url, options) => {
    calls.push(String(url));
    assert.equal(options.redirect, 'error');
    if (calls.length === 1) {
      assert.equal(url.hostname, 'metadata.google.internal');
      assert.equal(options.headers['Metadata-Flavor'], 'Google');
      assert.equal(url.searchParams.get('audience'), provider === 'openai' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com');
      return new Response('signed-identity');
    }
    const fields = JSON.parse(options.body);
    assert.equal(fields[provider === 'openai' ? 'subject_token' : 'assertion'], 'signed-identity');
    if (provider === 'anthropic') assert.equal(fields.workspace_id,'workspace-id');
    else assert.equal(fields.service_account_id,'account-id');
    return Response.json({token_type:'Bearer', access_token:'short-lived'});
  }});
  assert.equal(calls.length, 2);
  assert.equal(calls[1], provider === 'openai' ? 'https://auth.openai.com/oauth/token' : 'https://api.anthropic.com/v1/oauth/token');
  assert.deepEqual(credentials, {bearerToken:'short-lived'});
});

test('invalid federation config fails before use and upstream error bodies stay private', async () => {
  assert.equal(usesFederation({}), false);
  assert.throws(() => validateFederation(['openai'],{SAMDAG_AI_AUTH:'invalid'}));
  assert.throws(() => validateFederation(['openai'],{ ...env, OPENAI_SERVICE_ACCOUNT_ID:'' }));
  assert.throws(() => validateFederation(['openai'],{ ...env, SAMDAG_AI_SERVICE_ACCOUNT:'' }));
  await assert.rejects(workerCredentials('anthropic',{env, request:async () => new Response('secret-response',{status:403})}),
    {message:'The hosted reader could not authenticate with its provider.'});
});
