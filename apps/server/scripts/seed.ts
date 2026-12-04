/**
 * Seeds the hub with the three example team workflows, starter templates
 * and a demo project. Safe to run multiple times (idempotent by name).
 *
 *   npm run seed -w apps/server
 */
import { openDb } from '../src/db';
import { Store } from '../src/db/store';
import type { AgentInput } from '../src/db/store';
import { createLogger } from '../src/util/log';

const log = createLogger('seed');

const EXAMPLE_TEAMS: Array<{ name: string; description: string; mode: 'sequential' | 'parallel'; agents: AgentInput[] }> = [
  {
    name: 'Research & Report Squad',
    description: 'Example workflow: research a topic, verify the facts, and write a report.',
    mode: 'parallel',
    agents: [
      { role: 'planner', name: 'Atlas (Planner)' },
      { role: 'researcher', name: 'Scout (Researcher)', tools: ['web_search'] },
      { role: 'fact_checker', name: 'Verity (Fact-Checker)', tools: ['web_search'] },
      { role: 'reviewer', name: 'Kritik (Reviewer)' },
      { role: 'writer', name: 'Quill (Writer)' }
    ]
  },
  {
    name: 'Debug & Improve Crew',
    description: 'Example workflow: debug code, review the fix, and improve the implementation.',
    mode: 'sequential',
    agents: [
      { role: 'planner', name: 'Trace (Planner)' },
      { role: 'coder', name: 'Patch (Coder)' },
      { role: 'reviewer', name: 'Kritik (Reviewer)' },
      { role: 'writer', name: 'Scribe (Writer)' }
    ]
  },
  {
    name: 'Landing Page Studio',
    description: 'Example workflow: design and build a product landing page.',
    mode: 'parallel',
    agents: [
      { role: 'planner', name: 'Vega (Planner)' },
      { role: 'designer', name: 'Muse (Designer)' },
      { role: 'coder', name: 'Forge (Coder)' },
      { role: 'reviewer', name: 'Kritik (Reviewer)' },
      { role: 'writer', name: 'Copy (Writer)' }
    ]
  }
];

const EXAMPLE_TEMPLATES = [
  {
    name: 'Research and write a report',
    description: 'Full research pipeline: brief → verification → polished report.',
    tags: ['research', 'report'],
    body: `Research and write a report on: {{topic}}

Requirements:
- Cover the current state, key players, notable data points and risks.
- Verify every important claim with sources.
- Finish with a clear executive summary and recommendations.`
  },
  {
    name: 'Debug and improve code',
    description: 'Paste code; the team finds the bug, fixes it and reviews the fix.',
    tags: ['code', 'debug'],
    body: `Debug and improve the following code:

\`\`\`{{language}}
{{code}}
\`\`\`

The expected behavior is: {{expected}}
Please identify the root cause, provide a corrected version, review it, and summarize the changes.`
  },
  {
    name: 'Create a product landing page',
    description: 'Design direction + working implementation for a landing page.',
    tags: ['design', 'landing-page'],
    body: `Create a product landing page for: {{product}}

Product description: {{description}}
Target audience: {{audience}}

Deliverables: design spec (layout, palette, typography) and a single-file HTML/Tailwind implementation.`
  }
];

async function main(): Promise<void> {
  const db = await openDb();
  const store = new Store(db);

  if (!(await store.listProviders()).some((p) => p.kind === 'mock')) {
    await store.createProvider({
      id: 'prov_mock_builtin',
      name: 'Mock AI (built-in demo)',
      kind: 'mock',
      models: ['mock-1'],
      defaultModel: 'mock-1',
      priority: 900,
      enabled: true,
      local: true
    });
    log.info('created Mock provider');
  }

  const teams = await store.listTeams();
  for (const t of EXAMPLE_TEAMS) {
    if (teams.some((x) => x.name === t.name)) continue;
    await store.createTeam({ ...t });
    log.info(`created team "${t.name}"`);
  }

  const templates = await store.listTemplates();
  for (const t of EXAMPLE_TEMPLATES) {
    if (templates.some((x) => x.name === t.name)) continue;
    await store.createTemplate(t);
    log.info(`created template "${t.name}"`);
  }

  const projects = await store.listProjects();
  if (!projects.some((p) => p.name === 'Demo Project')) {
    await store.createProject({
      name: 'Demo Project',
      description: 'Shared workspace with memory for your first AI team runs.'
    });
    log.info('created project "Demo Project"');
  }

  log.info('seed complete ✔');
  await db.close();
}

main().catch((e) => {
  log.error(`seed failed: ${e.stack ?? e.message}`);
  process.exit(1);
});
