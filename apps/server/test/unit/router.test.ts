import { describe, expect, it } from 'vitest';
import { capabilitiesFor, selectModel, taskTypeForRole, type TaskType } from '../../src/core/router';

describe('model capability registry', () => {
  it('reports registry capabilities for known models', () => {
    const gpt = capabilitiesFor('gpt-4o');
    expect(gpt.source).toBe('registry');
    expect(gpt.capabilities).toContain('vision');
    expect(gpt.capabilities).toContain('coding');
    expect(gpt.contextWindow).toBe(128000);

    const claude = capabilitiesFor('claude-3-7-sonnet-latest');
    expect(claude.source).toBe('registry');
    expect(claude.capabilities).toContain('reasoning');
  });

  it('never claims capabilities for unknown models', () => {
    const mystery = capabilitiesFor('totally-made-up-model-9000');
    expect(mystery.source).toBe('unknown');
    expect(mystery.capabilities).toEqual([]);
  });

  it('honors explicitly declared capabilities', () => {
    const declared = capabilitiesFor('my-finetune', ['coding']);
    expect(declared.source).toBe('declared');
    expect(declared.capabilities).toEqual(['coding']);
  });
});

describe('task-type routing', () => {
  it('maps roles to task types', () => {
    expect(taskTypeForRole('android_developer')).toBe('android');
    expect(taskTypeForRole('security_auditor')).toBe('security');
    expect(taskTypeForRole('chief_orchestrator')).toBe('plan');
    expect(taskTypeForRole('mystery')).toBe('general');
  });

  it('prefers capable models over cheap-but-irrelevant ones', () => {
    const candidates = [
      { model: 'llama-3.1-8b-instant', costIn: 0.05, costOut: 0.08, latencyClass: 'fast' as const },
      { model: 'claude-3-7-sonnet-latest', costIn: 3, costOut: 15 },
      { model: 'mystery-uncapable', costIn: 1, costOut: 1 }
    ];
    const best = selectModel('code', candidates);
    expect(best?.model).toBe('claude-3-7-sonnet-latest');
    expect(best?.reasons).toContain('coding');
  });

  it('prefers local models when asked', () => {
    const candidates = [
      { model: 'gpt-4o', costIn: 2.5, costOut: 10 },
      { model: 'llama3.2', costIn: 0, costOut: 0 }
    ];
    const best = selectModel('write', candidates, { preferLocal: true });
    expect(best?.model).toBe('llama3.2');
    expect(best?.reasons).toContain('local');
  });

  it('returns undefined for no candidates', () => {
    expect(selectModel('general' as TaskType, [])).toBeUndefined();
  });

  it('routes research tasks to web-search-capable models', () => {
    const candidates = [
      { model: 'gpt-4o', costIn: 2.5, costOut: 10 },
      { model: 'sonar', costIn: 1, costOut: 1 }
    ];
    const research = selectModel('research', candidates);
    expect(research?.model).toBe('sonar');
    expect(research?.reasons).toContain('webSearch');
  });
});
