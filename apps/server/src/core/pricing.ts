/**
 * Public per-million-token prices (USD) for common models, used when a
 * provider has no explicit price override. Rough estimates for planning
 * purposes only — always prefer provider billing data when available.
 */
export interface ModelPrice {
  input: number; // USD per 1M input tokens
  output: number; // USD per 1M output tokens
}

const PRICES: Array<{ match: RegExp; price: ModelPrice }> = [
  { match: /^gpt-4o(-mini)?-audio/, price: { input: 2.5, output: 10 } },
  { match: /^gpt-4o-mini/, price: { input: 0.15, output: 0.6 } },
  { match: /^gpt-4o/, price: { input: 2.5, output: 10 } },
  { match: /^gpt-4\.1-mini/, price: { input: 0.4, output: 1.6 } },
  { match: /^gpt-4\.1/, price: { input: 2, output: 8 } },
  { match: /^o[34]-mini/, price: { input: 1.1, output: 4.4 } },
  { match: /^o1/, price: { input: 15, output: 60 } },
  { match: /^gpt-4(-32k| turbo)?/, price: { input: 10, output: 30 } },
  { match: /^gpt-3\.5/, price: { input: 0.5, output: 1.5 } },
  { match: /^claude-3-7-sonnet/, price: { input: 3, output: 15 } },
  { match: /^claude-3-5-sonnet/, price: { input: 3, output: 15 } },
  { match: /^claude-3-5-haiku/, price: { input: 0.8, output: 4 } },
  { match: /^claude-3-haiku/, price: { input: 0.25, output: 1.25 } },
  { match: /^claude-(3-)?opus/, price: { input: 15, output: 75 } },
  { match: /^gemini-2\.0-flash/, price: { input: 0.1, output: 0.4 } },
  { match: /^gemini-2\.0/, price: { input: 1.25, output: 10 } },
  { match: /^gemini-1\.5-flash/, price: { input: 0.075, output: 0.3 } },
  { match: /^gemini-1\.5-pro/, price: { input: 1.25, output: 5 } },
  { match: /^llama-3\.3-70b/, price: { input: 0.59, output: 0.79 } },
  { match: /^llama-3\.\d-\d+b/, price: { input: 0.05, output: 0.08 } },
  { match: /^mixtral-8x7b/, price: { input: 0.24, output: 0.24 } },
  { match: /^sonar-reasoning/, price: { input: 1, output: 5 } },
  { match: /^sonar-pro/, price: { input: 3, output: 15 } },
  { match: /^sonar/, price: { input: 1, output: 1 } }
];

export function lookupPrice(model?: string): ModelPrice | undefined {
  if (!model) return undefined;
  const m = model.toLowerCase();
  return PRICES.find((p) => p.match.test(m))?.price;
}

export function computeCost(
  usage: { inputTokens: number; outputTokens: number },
  model?: string,
  override?: Record<string, { input: number; output: number }>
): number {
  if (!usage) return 0;
  const price = (model && override?.[model]) || lookupPrice(model) || { input: 0, output: 0 };
  const cost = (usage.inputTokens / 1_000_000) * price.input + (usage.outputTokens / 1_000_000) * price.output;
  return Math.round(cost * 1e6) / 1e6; // keep 6 decimal places
}

export function estimateTokens(text: string): { inputTokens: number; outputTokens: number } {
  // rough approximation: 1 token ≈ 4 chars
  const t = Math.ceil(text.length / 4);
  return { inputTokens: t, outputTokens: 0 };
}
