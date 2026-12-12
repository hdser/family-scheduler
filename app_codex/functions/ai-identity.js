// Runs only in the import worker. Family input never selects an identity endpoint or audience.
export const federationSettings = [
  'SAMDAG_AI_AUTH', 'SAMDAG_AI_SERVICE_ACCOUNT', 'KINDAY_AI_AUTH', 'KINDAY_AI_SERVICE_ACCOUNT', 'OPENAI_WIF_AUDIENCE', 'OPENAI_IDENTITY_PROVIDER_ID',
  'OPENAI_SERVICE_ACCOUNT_ID', 'ANTHROPIC_WIF_AUDIENCE', 'ANTHROPIC_FEDERATION_RULE_ID',
  'ANTHROPIC_ORGANIZATION_ID', 'ANTHROPIC_WORKSPACE_ID',
];

export function usesFederation(env = process.env) {
  const mode = env.SAMDAG_AI_AUTH || env.KINDAY_AI_AUTH || 'api-key';
  if (!['federation', 'api-key'].includes(mode)) throw Error('Unknown SAMDAG_AI_AUTH value.');
  return mode === 'federation';
}

function exchangeConfig(provider, env) {
  if (provider === 'openai' && env.OPENAI_IDENTITY_PROVIDER_ID && env.OPENAI_SERVICE_ACCOUNT_ID)
    return {
      endpoint: 'https://auth.openai.com/oauth/token',
      audience: env.OPENAI_WIF_AUDIENCE || 'https://api.openai.com/v1',
      tokenField: 'subject_token',
      fields: {
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
        identity_provider_id: env.OPENAI_IDENTITY_PROVIDER_ID,
        service_account_id: env.OPENAI_SERVICE_ACCOUNT_ID,
      },
    };
  if (provider === 'anthropic' && env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID)
    return {
      endpoint: 'https://api.anthropic.com/v1/oauth/token',
      audience: env.ANTHROPIC_WIF_AUDIENCE || 'https://api.anthropic.com',
      tokenField: 'assertion',
      fields: {
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        federation_rule_id: env.ANTHROPIC_FEDERATION_RULE_ID,
        organization_id: env.ANTHROPIC_ORGANIZATION_ID,
        ...(env.ANTHROPIC_WORKSPACE_ID ? { workspace_id: env.ANTHROPIC_WORKSPACE_ID } : {}),
      },
    };
  throw Error('Configure workload identity for the selected AI provider.');
}

export function aiServiceAccount(env = process.env) {
  return env.SAMDAG_AI_SERVICE_ACCOUNT || env.KINDAY_AI_SERVICE_ACCOUNT;
}

export function validateFederation(providers, env = process.env) {
  if (!usesFederation(env)) return;
  if (!aiServiceAccount(env)) throw Error('Set SAMDAG_AI_SERVICE_ACCOUNT to the import worker service account.');
  for (const provider of providers) exchangeConfig(provider, env);
}

export async function workerCredentials(provider, { env = process.env, request = fetch } = {}) {
  const { endpoint, audience, fields, tokenField } = exchangeConfig(provider, env);
  const identity = new URL('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity');
  identity.search = new URLSearchParams({ audience, format: 'full' }).toString();
  try {
    const signed = await request(identity, {
      headers: { 'Metadata-Flavor': 'Google' }, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!signed.ok) throw Error();
    const assertion = (await signed.text()).trim();
    if (!assertion || /\s/.test(assertion)) throw Error();
    const exchanged = await request(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, [tokenField]: assertion }),
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!exchanged.ok) throw Error();
    const token = await exchanged.json();
    if (token.token_type?.toLowerCase() !== 'bearer' || typeof token.access_token !== 'string' ||
        !token.access_token || /\s/.test(token.access_token)) throw Error();
    return { bearerToken: token.access_token };
  } catch {
    // Upstream errors can contain claims or credentials. Only return a stable, safe failure.
    throw Error('The hosted reader could not authenticate with its provider.');
  }
}
