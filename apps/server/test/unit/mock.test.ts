import { describe, expect, it } from 'vitest';
import { MockAdapter } from '../../src/core/adapters/mock';
import { parseToolCall } from '../../src/core/executor';
import { parseVerdict } from '../../src/core/executor';

async function collect(adapter: MockAdapter, messages: Array<{ role: 'system' | 'user'; content: string }>): Promise<{ text: string; usage: { inputTokens: number; outputTokens: number } }> {
  let text = '';
  let usage: { inputTokens: number; outputTokens: number } | undefined;
  for await (const delta of adapter.stream({ messages, model: 'mock-1' })) {
    if (delta.text) text += delta.text;
    if (delta.usage) usage = delta.usage;
  }
  return { text, usage: usage! };
}

const ROLE = (r: string) => `## Your role: ${r}`;

describe('mock provider', () => {
  it('produces a valid plan JSON for the planner role', async () => {
    const adapter = new MockAdapter({ id: 'm', name: 'mock', kind: 'mock' });
    const { text } = await collect(adapter, [
      { role: 'system', content: 'planner prompt' },
      { role: 'user', content: `${ROLE('planner')}\n## Objective\nWrite a report on K8s cost optimization\nTEAM_ROLES: researcher, fact_checker, reviewer, writer` }
    ]);
    const plan = JSON.parse(text);
    expect(plan.tasks.length).toBeGreaterThanOrEqual(3);
    expect(plan.tasks.some((t: { role: string }) => t.role === 'researcher')).toBe(true);
    expect(plan.tasks.some((t: { role: string }) => t.role === 'writer')).toBe(true);
    // dependencies reference existing keys
    for (const t of plan.tasks) {
      for (const d of t.dependsOn) {
        expect(plan.tasks.some((x: { key: string }) => x.key === d)).toBe(true);
      }
    }
  });

  it('researcher emits a web_search tool call when search is enabled and no result yet', async () => {
    const adapter = new MockAdapter({ id: 'm', name: 'mock', kind: 'mock' });
    const { text } = await collect(adapter, [
      { role: 'system', content: 'research' },
      { role: 'user', content: `${ROLE('researcher')}\n## Objective\nedge inference trends\nTools\n{"tool": "web_search", "args": {"query": "x"}} protocol available` }
    ]);
    expect(() => JSON.parse(text)).not.toThrow();
    expect(JSON.parse(text).tool).toBe('web_search');
  });

  it('researcher produces a summary after receiving TOOL_RESULT', async () => {
    const adapter = new MockAdapter({ id: 'm', name: 'mock', kind: 'mock' });
    const { text } = await collect(adapter, [
      { role: 'system', content: 'research' },
      { role: 'user', content: `${ROLE('researcher')}\n## Objective\nedge inference trends\nTOOL_RESULT for "web_search":\n[1] Some result` }
    ]);
    expect(text).toContain('Research brief');
    expect(text).toContain('[1]');
  });

  it('reviewer always ends with a parseable verdict', async () => {
    const adapter = new MockAdapter({ id: 'm', name: 'mock', kind: 'mock' });
    const { text } = await collect(adapter, [
      { role: 'system', content: 'review' },
      { role: 'user', content: `${ROLE('reviewer')}\n## Objective\nreview stuff\n## Output from Something\ncontent here` }
    ]);
    expect(parseVerdict(text)).toBe('approve');
  });

  it('streams tokens and reports usage', async () => {
    const adapter = new MockAdapter({ id: 'm', name: 'mock', kind: 'mock' });
    const { text, usage } = await collect(adapter, [
      { role: 'system', content: 'writer' },
      { role: 'user', content: `${ROLE('writer')}\n## Objective\nsummarize` }
    ]);
    expect(text.length).toBeGreaterThan(50);
    expect(usage.outputTokens).toBeGreaterThan(10);
    expect(usage.inputTokens).toBeGreaterThan(10);
  });

  it('parses tool-call JSON from model text', () => {
    expect(parseToolCall('{"tool": "web_search", "args": {"query": "k8s costs"}}')).toEqual({ tool: 'web_search', args: { query: 'k8s costs' } });
    expect(parseToolCall('I will answer directly without tools.')).toBeUndefined();
    expect(parseToolCall('{"tool": 42}')).toBeUndefined();
  });

  it('parses verdicts', () => {
    expect(parseVerdict('VERDICT: approve')).toBe('approve');
    expect(parseVerdict('VERDICT: revise')).toBe('revise');
    expect(parseVerdict('no verdict')).toBeUndefined();
  });
});
