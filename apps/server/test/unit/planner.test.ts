import { describe, expect, it } from 'vitest';
import { parsePlan, extractJson, computeWaves, heuristicPlan } from '../../src/core/planner';
import { Store } from '../../src/db/store';
import { openDb } from '../../src/db';

function planJson(): string {
  return JSON.stringify({
    strategy: 'parallel research',
    tasks: [
      { key: 't1', title: 'Research', description: 'do research', role: 'researcher', dependsOn: [] },
      { key: 't2', title: 'Verify', description: 'verify', role: 'fact_checker', dependsOn: ['t1'] },
      { key: 't3', title: 'Write', description: 'write', role: 'writer', dependsOn: ['t1', 't2'] }
    ]
  });
}

describe('planner', () => {
  it('parses a valid plan', () => {
    const plan = parsePlan(planJson());
    expect(plan).toBeDefined();
    expect(plan!.tasks).toHaveLength(3);
    expect(plan!.tasks[2].dependsOn).toEqual(['t1', 't2']);
  });

  it('parses JSON wrapped in markdown fences and chatter', () => {
    const plan = parsePlan('Sure! Here is my plan:\n```json\n' + planJson() + '\n```\nLet me know if you need changes.');
    expect(plan).toBeDefined();
    expect(plan!.tasks).toHaveLength(3);
  });

  it('rejects plans with unknown dependency keys', () => {
    const bad = JSON.stringify({
      tasks: [{ key: 't1', title: 'A', description: '', role: 'researcher', dependsOn: ['t9'] }]
    });
    expect(parsePlan(bad)).toBeUndefined();
  });

  it('rejects cyclic plans', () => {
    const bad = JSON.stringify({
      tasks: [
        { key: 't1', title: 'A', description: '', role: 'researcher', dependsOn: ['t2'] },
        { key: 't2', title: 'B', description: '', role: 'writer', dependsOn: ['t1'] }
      ]
    });
    expect(parsePlan(bad)).toBeUndefined();
  });

  it('rejects invalid roles', () => {
    const bad = JSON.stringify({
      tasks: [{ key: 't1', title: 'A', description: '', role: 'ceo', dependsOn: [] }]
    });
    expect(parsePlan(bad)).toBeUndefined();
  });

  it('extracts balanced JSON', () => {
    expect(extractJson('prefix {"a": {"b": [1,2]}} suffix')).toEqual({ a: { b: [1, 2] } });
    expect(extractJson('no json here')).toBeUndefined();
  });

  it('computes correct topo waves', () => {
    const waves = computeWaves([
      { key: 't1', dependsOn: [] },
      { key: 't2', dependsOn: [] },
      { key: 't3', dependsOn: ['t1', 't2'] },
      { key: 't4', dependsOn: ['t3'] }
    ]);
    expect(waves).toEqual([['t1', 't2'], ['t3'], ['t4']]);
  });

  it('flushes cycles instead of deadlocking', () => {
    const waves = computeWaves([
      { key: 'a', dependsOn: ['b'] },
      { key: 'b', dependsOn: ['a'] }
    ]);
    expect(waves.length).toBe(1);
    expect(waves[0].sort()).toEqual(['a', 'b']);
  });

  it('builds a heuristic fallback plan from team agents', async () => {
    const db = await openDb('file::memory:');
    const store = new Store(db);
    const team = await store.createTeam({
      name: 'fallback',
      agents: [
        { role: 'planner', name: 'P' },
        { role: 'researcher', name: 'R' },
        { role: 'reviewer', name: 'V' },
        { role: 'writer', name: 'W' }
      ]
    });
    const plan = heuristicPlan(team.agents);
    expect(plan.tasks.map((t) => t.role)).toEqual(['researcher', 'reviewer', 'writer']);
    expect(plan.tasks[1].dependsOn).toEqual(['t1']);
    await db.close();
  });
});
