import { describe, expect, it } from 'vitest';
import { ROLES, ROLE_ORDER, equivalentRoles, roleLabel, ALL_ROLES } from '../../src/core/roles';
import { parsePlan, heuristicPlan, computeWaves } from '../../src/core/planner';
import type { AgentRole } from '../../src/db/store';

describe('workforce roles', () => {
  it('defines all 16 specialist roles plus legacy roles', () => {
    const required = [
      'chief_orchestrator', 'project_manager', 'researcher', 'software_architect',
      'frontend_developer', 'backend_developer', 'android_developer', 'uiux_designer',
      'database_engineer', 'qa_engineer', 'security_auditor', 'code_reviewer',
      'technical_writer', 'data_analyst', 'creative_agent', 'deployment_engineer'
    ];
    for (const r of required) {
      expect(ROLES, `missing role ${r}`).toHaveProperty(r);
      expect(ROLES[r as AgentRole].label.length).toBeGreaterThan(0);
      expect(ROLES[r as AgentRole].defaultPrompt.length).toBeGreaterThan(40);
    }
    // legacy roles preserved
    for (const r of ['planner', 'coder', 'reviewer', 'designer', 'writer', 'fact_checker']) {
      expect(ROLES).toHaveProperty(r);
    }
  });

  it('ROLE_ORDER covers every role exactly once', () => {
    expect(new Set(ROLE_ORDER).size).toBe(ALL_ROLES.length);
    expect(ROLE_ORDER.length).toBe(ALL_ROLES.length);
  });

  it('maps equivalent roles for fallback assignment', () => {
    expect(equivalentRoles('code_reviewer')).toContain('reviewer');
    expect(equivalentRoles('technical_writer')).toContain('writer');
    expect(equivalentRoles('chief_orchestrator')).toContain('planner');
    expect(equivalentRoles('android_developer')).toEqual(['android_developer']);
  });

  it('roleLabel falls back to the key for unknown roles', () => {
    expect(roleLabel('android_developer')).toBe('Android Developer');
    expect(roleLabel('nope' as AgentRole)).toBe('nope');
  });

  it('accepts new specialist roles in planner JSON', () => {
    const plan = parsePlan(
      JSON.stringify({
        tasks: [
          { key: 't1', title: 'Architect', description: 'd', role: 'software_architect', dependsOn: [] },
          { key: 't2', title: 'Android', description: 'd', role: 'android_developer', dependsOn: ['t1'] },
          { key: 't3', title: 'Secure', description: 'd', role: 'security_auditor', dependsOn: ['t1'] },
          { key: 't4', title: 'Docs', description: 'd', role: 'technical_writer', dependsOn: ['t2', 't3'] }
        ]
      })
    );
    expect(plan).toBeDefined();
    expect(plan!.tasks).toHaveLength(4);
    expect(plan!.tasks[3].dependsOn).toEqual(['t2', 't3']);
  });

  it('heuristic plan skips orchestrator roles and sequences specialists', () => {
    const spec = heuristicPlan([
      { id: 'a1', teamId: 't', role: 'chief_orchestrator', name: 'CO', temperature: 0.4, tools: [], position: 0 },
      { id: 'a2', teamId: 't', role: 'android_developer', name: 'Droid', temperature: 0.4, tools: [], position: 1 },
      { id: 'a3', teamId: 't', role: 'qa_engineer', name: 'QA', temperature: 0.4, tools: [], position: 2 }
    ] as never);
    expect(spec.tasks.map((t) => t.role)).toEqual(['android_developer', 'qa_engineer']);
    expect(spec.tasks[1].dependsOn).toEqual(['t1']);
    expect(computeWaves(spec.tasks.map((t) => ({ key: t.key, dependsOn: t.dependsOn }))).length).toBe(2);
  });
});
