import { describe, expect, it } from 'vitest';
import { lookupPrice, computeCost, estimateTokens } from '../../src/core/pricing';

describe('pricing', () => {
  it('matches known models with prefix rules', () => {
    expect(lookupPrice('gpt-4o')).toBeDefined();
    expect(lookupPrice('gpt-4o-mini-2024-07-18')).toEqual(lookupPrice('gpt-4o-mini'));
    expect(lookupPrice('claude-3-5-sonnet-20240620')).toEqual({ input: 3, output: 15 });
    expect(lookupPrice('gemini-1.5-flash-latest')).toEqual({ input: 0.075, output: 0.3 });
    expect(lookupPrice('totally-unknown-model')).toBeUndefined();
  });

  it('computes costs from token usage', () => {
    // gpt-4o: $2.50 in / $10 out per 1M
    const cost = computeCost({ inputTokens: 1_000_000, outputTokens: 100_000 }, 'gpt-4o');
    expect(cost).toBeCloseTo(2.5 + 1.0, 6);
  });

  it('prefers the provider price override', () => {
    const cost = computeCost({ inputTokens: 1_000_000, outputTokens: 0 }, 'gpt-4o', { 'gpt-4o': { input: 5, output: 20 } });
    expect(cost).toBeCloseTo(5, 6);
  });

  it('unknown models cost nothing but still count tokens', () => {
    expect(computeCost({ inputTokens: 1000, outputTokens: 1000 }, 'mystery-model')).toBe(0);
    expect(estimateTokens('abcd'.repeat(100)).inputTokens).toBe(100);
  });
});
