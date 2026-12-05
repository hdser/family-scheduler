// The same deployment setting selects the choices returned by the API and the worker's bound secrets.
export function hostedProviders() {
  const values = (process.env.KINDAY_AI_PROVIDERS || 'anthropic').split(',').map((value) => value.trim());
  if (values.some((value) => !['openai', 'anthropic'].includes(value)))
    throw Error('Unknown KINDAY_AI_PROVIDERS value.');
  return [...new Set(values)];
}
