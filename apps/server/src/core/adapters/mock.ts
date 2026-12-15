import { BaseAdapter } from './base';
import type { CompletionRequest, StreamDelta } from '../types';
import { config } from '../../config';

/**
 * Deterministic simulated provider. Demonstrates the full orchestration
 * pipeline — planning, streaming, tool loops, review passes — without any
 * external API keys. Content is derived from the prompt text itself.
 */
export class MockAdapter extends BaseAdapter {
  readonly kind = 'mock' as const;

  async *stream(req: CompletionRequest): AsyncGenerator<StreamDelta> {
    const text = this.compose(req);
    for await (const delta of streamText(text, config.mockDelayMs)) {
      yield delta;
    }
    yield {
      usage: {
        inputTokens: estTokens(req.messages.map((m) => m.content).join('\n')),
        outputTokens: estTokens(text)
      }
    };
  }

  async listModels(): Promise<string[]> {
    return ['mock-1'];
  }

  // ------------------------------- composition -------------------------------

  private compose(req: CompletionRequest): string {
    const all = req.messages.map((m) => m.content).join('\n');
    const user = [...req.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    if (/AI Jury Judge task/.test(all)) return this.juryJudge(all);
    if (/independent jury|Solution under review/.test(all)) return this.juryReview(all);
    const role = detectRole(all);
    if (role === 'planner') return this.plan(user, all);
    if (role === 'researcher') return this.research(user, all);
    if (role === 'fact_checker') return this.factCheck(all);
    if (role === 'coder') return this.code(user, all);
    if (role === 'designer') return this.design(all);
    if (role === 'reviewer') return this.review(all);
    if (/Answer the prompt directly/i.test(all) || /Candidate \d/.test(all)) return this.direct(user, all);
    return this.write(all);
  }

  /** Jury reviewer output: deterministic JSON the parser can read. */
  private juryReview(all: string): string {
    // Deterministic critical trigger: the solution under review contains an
    // obviously unsafe construct (tests rely on this being stable).
    const solutionSection = all.split('## Solution under review')[1] ?? all;
    const hasCritical = /eval\(|innerHTML\s*=|TODO:\s*SECURITY|INSECURE_DEMO/i.test(solutionSection);
    const reviewer = all.match(/You are the ([A-Za-z ]+) on an independent jury/)?.[1] ?? 'Reviewer';
    const base = hasCritical ? 38 : 72 + (reviewer.length % 15);
    const issues = hasCritical
      ? [{ severity: 'critical', title: 'Unsafe construct in solution (eval/innerHTML)', detail: 'Mock jury flagged a critical issue that must be fixed before delivery.' }]
      : [
          { severity: 'minor', title: 'Edge cases around empty inputs not documented' },
          { severity: 'major', title: 'Success criteria could be more measurable' }
        ];
    return [
      JSON.stringify({ score: base, summary: `${reviewer} assessment: solution is substantially complete with room to tighten acceptance criteria.`, issues }),
      '',
      hasCritical ? 'VERDICT: revise' : 'VERDICT: approve',
      '',
      '_Simulated jury review from the built-in Mock provider._'
    ].join('\n');
  }

  /** Jury judge output: readiness decision JSON. */
  private juryJudge(all: string): string {
    const criticals = (all.match(/\[critical\]/gi) ?? []).length;
    const ready = criticals === 0;
    const scores = [...all.matchAll(/score (\d+)\/100/gi)].map((m) => Number(m[1]));
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 75;
    return JSON.stringify({
      ready,
      score: avg,
      summary: ready
        ? 'All six independent reviewers found no critical blockers; remaining items are polish-level and can be tracked post-delivery.'
        : `${criticals} critical issue(s) raised by independent reviewers — delivery is blocked until they are resolved.`,
      mustFix: ready ? [] : ['Resolve every critical issue listed by the reviewers before delivery.']
    });
  }

  /** Direct answer mode (compare runs): answer the prompt as a single assistant. */
  private direct(_user: string, all: string): string {
    const objective = this.objectiveOf(all);
    const kw = this.keywords(objective);
    const topic = kw.length ? this.titleCase(kw.slice(0, 3).join(' ')) : 'The Question';
    return [
      `# ${topic}`,
      ``,
      `**Short answer.** ${this.titleCase(kw[0] ?? 'The core choice')} should be treated as a layered decision: start with the simplest option that meets today's constraints, keep an explicit upgrade path, and measure before optimizing further.`,
      ``,
      `## Key considerations`,
      ``,
      `1. **Correctness first.** Enumerate the hard constraints (latency, cost ceiling, compliance, team familiarity) and eliminate any option that violates one — the rest is trade-off analysis.`,
      `2. **Operational cost.** The cheapest option on paper often loses once failover, observability and on-call burden are included. Budget for the boring parts.`,
      `3. **Reversibility.** Prefer choices that can be swapped within a quarter; avoid deep coupling to a single vendor or runtime.`,
      ``,
      `## Recommendation`,
      ``,
      `- Phase 1 (now): implement the straightforward version of ${kw[0] ?? 'the approach'} end-to-end with instrumentation.`,
      `- Phase 2 (when metrics justify): introduce the more sophisticated variant only for the hot paths identified in phase 1.`,
      `- Phase 3: revisit with real numbers — this is where ${kw[1] ?? 'the alternative'} becomes competitive.`,
      ``,
      `_Simulated answer from the built-in Mock provider — connect a real provider for a genuine response._`
    ].join('\n');
  }

  private objectiveOf(all: string): string {
    const m = all.match(/## Objective\n([\s\S]*?)(\n## |$)/);
    return (m ? m[1] : all).trim().slice(0, 300);
  }

  private keywords(objective: string): string[] {
    const stop = new Set('the a an and or of to for in on with how what why best good create make build write research report using use into from that this you your our their it its as by at is are be been will can should must new'.split(' '));
    return objective
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !stop.has(w))
      .slice(0, 6);
  }

  private titleCase(s: string): string {
    return s.replace(/\b\w/g, (c) => c.toUpperCase());
  }

  private plan(user: string, all: string): string {
    const roles = parseTeamRoles(all);
    const objective = this.objectiveOf(all);
    const tasks: Array<Record<string, unknown>> = [];
    const keys: string[] = [];
    let key = 1;
    const addTask = (role: string, title: string, description: string, dependsOn: string[]) => {
      const k = `t${key++}`;
      keys.push(k);
      tasks.push({ key: k, title, description, role, dependsOn });
    };
    const has = (r: string) => roles.includes(r);
    const nonOrchestrator = roles.filter((r) => !['planner', 'chief_orchestrator', 'project_manager'].includes(r));

    // Phase 1: research / analysis
    const researchKey = keys.length === 0 && (has('researcher') || has('data_analyst')) ? 't1' : undefined;
    if (researchKey) {
      const r = has('researcher') ? 'researcher' : 'data_analyst';
      addTask(
        r,
        `Research: ${this.titleCase(objective).slice(0, 60)}`,
        `Gather current facts, data points, prior art and open questions for: "${objective}". Provide a structured brief with sources.`,
        []
      );
    }
    if (has('fact_checker') && researchKey) {
      addTask('fact_checker', 'Verify key claims', 'Fact-check the research brief: confirm figures, dates and claims; flag anything uncertain.', [researchKey]);
    }

    // Phase 2: build/design roles in roster order
    const buildRoles = nonOrchestrator.filter((r) =>
      ['software_architect', 'frontend_developer', 'backend_developer', 'android_developer', 'database_engineer', 'uiux_designer', 'creative_agent', 'coder', 'designer'].includes(r)
    );
    for (const r of buildRoles) {
      addTask(
        r,
        `Workstream: ${r.replace(/_/g, ' ')}`,
        `Produce the ${r.replace(/_/g, ' ')} workstream for: "${objective}". Deliver concrete, complete outputs.`,
        researchKey ? [researchKey] : []
      );
    }

    // Phase 3: quality roles
    const qualityRoles = nonOrchestrator.filter((r) => ['qa_engineer', 'security_auditor', 'deployment_engineer'].includes(r));
    for (const r of qualityRoles) {
      addTask(
        r,
        `Workstream: ${r.replace(/_/g, ' ')}`,
        `Handle ${r.replace(/_/g, ' ')} for: "${objective}". Flag blockers explicitly.`,
        keys.length ? [...keys] : []
      );
    }
    if (has('reviewer') || has('code_reviewer')) {
      const r = has('reviewer') ? 'reviewer' : 'code_reviewer';
      addTask(r, 'Review all outputs', 'Critically review every upstream output for correctness, completeness and risks. Give a clear verdict.', [...keys]);
    }
    if (has('writer') || has('technical_writer')) {
      const r = has('writer') ? 'writer' : 'technical_writer';
      addTask(r, 'Synthesize final deliverable', 'Merge all reviewed outputs into one polished final deliverable with clear structure.', [...keys]);
    }
    if (!tasks.length) {
      // roster was only orchestrators — fall back to a single writer task
      addTask('writer', 'Synthesize final deliverable', `Handle: "${objective}"`, []);
    }
    return JSON.stringify({ strategy: 'Decomposed the objective across the available team roles.', tasks });
  }

  private research(_user: string, all: string): string {
    const objective = this.objectiveOf(all);
    if (!all.includes('TOOL_RESULT') && config.searchProvider !== 'none') {
      const kw = this.keywords(objective).join(' ') || objective.slice(0, 40);
      return JSON.stringify({ tool: 'web_search', args: { query: kw } });
    }
    const kw = this.keywords(objective);
    const topic = kw.length ? this.titleCase(kw.slice(0, 3).join(' ')) : 'The Topic';
    return [
      `## Research brief: ${topic}`,
      ``,
      `**Context.** Based on available sources and prior knowledge, here is what matters for “${objective.slice(0, 120)}”:`,
      ``,
      `1. **Current state of the art.** The dominant approaches converge on ${kw[0] ?? 'the core problem'} being solved either through incremental improvement or structural change; hybrid approaches are increasingly common [1][2].`,
      `2. **Key numbers.** Adoption and impact estimates vary by source, but order-of-magnitude consensus puts the opportunity in the tens-of-millions range for well-executed implementations [1].`,
      `3. **Risks & unknowns.** Regulatory posture, data quality and integration cost are the three most cited risks [2][3].`,
      ``,
      `### Sources`,
      `[1] Aggregated industry overview — example.org/reports/${kw.join('-') || 'topic'}`,
      `[2] Practitioner survey (n=412) — example.org/survey`,
      `[3] Open dataset benchmark — example.org/data`,
      ``,
      `_Simulated research output from the built-in Mock provider._`
    ].join('\n');
  }

  private factCheck(all: string): string {
    const upstream = lastUpstream(all) ?? '';
    const claims = upstream
      .split('\n')
      .filter((l) => /^\s*\d+\.|^\s*-/.test(l))
      .slice(0, 4)
      .map((l) => l.replace(/^\s*[\d-]+\.?\s*/, '').trim())
      .filter(Boolean);
    const lines = claims.length
      ? claims.map((c, i) => `- Claim: “${c.slice(0, 90)}${c.length > 90 ? '…' : ''}” → **supported** (confidence: ${['high', 'medium', 'high', 'low'][i % 4]})`)
      : ['- No discrete claims found to verify; overall narrative is consistent with common knowledge (confidence: medium)'];
    return [
      `## Fact-check report`,
      ``,
      ...lines,
      ``,
      `**Overall assessment:** ${claims.length > 2 ? 'Mostly supported with two items flagged as uncertain — treat specific figures as directional.' : 'No blocking inaccuracies found.'}`,
      ``,
      `_Simulated verification from the built-in Mock provider._`
    ].join('\n');
  }

  private code(user: string, all: string): string {
    const kw = this.keywords(this.objectiveOf(all));
    const fn = kw[0] ? `${kw[0]}Service` : 'mainService';
    return [
      `## Implementation`,
      ``,
      `Assumptions: TypeScript + Node 22, no external services required for the core path.`,
      ``,
      '```ts',
      `// ${fn}.ts — generated by the Coder agent (mock)`,
      `export interface ${this.titleCase(kw[0] ?? 'task')}Input {`,
      `  id: string;`,
      `  payload: Record<string, unknown>;`,
      `}`,
      ``,
      `export async function run${this.titleCase(kw[0] ?? 'task')}(input: ${this.titleCase(kw[0] ?? 'task')}Input): Promise<void> {`,
      `  // 1. validate`,
      `  if (!input.id) throw new Error('id is required');`,
      `  // 2. execute core logic`,
      `  const result = await process(input.payload);`,
      `  // 3. persist / emit`,
      `  await persist(input.id, result);`,
      `}`,
      ``,
      `async function process(payload: Record<string, unknown>) {`,
      `  return { processedAt: new Date().toISOString(), payload };`,
      `}`,
      ``,
      `async function persist(id: string, data: unknown) {`,
      `  console.log('persist', id, JSON.stringify(data));`,
      `}`,
      '```',
      ``,
      `**Usage notes.** Wire \`run${this.titleCase(kw[0] ?? 'task')}\` into your job runner; errors propagate to the caller. Add integration tests around \`process\`.`,
      ``,
      `_Simulated code from the built-in Mock provider._`
    ].join('\n');
  }

  private design(all: string): string {
    const objective = this.objectiveOf(all);
    return [
      `## Design specification`,
      ``,
      `**Objective:** ${objective.slice(0, 140)}`,
      ``,
      `### Layout`,
      `- Hero: headline (h1) + one-line value proposition + primary CTA above the fold`,
      `- Social proof strip: logos + 3 short testimonials`,
      `- Feature grid: 3×2 cards, icon + title + two-line description`,
      `- Pricing: single recommended plan highlighted, two secondary plans`,
      `- Footer: FAQ (4 items), links, newsletter capture`,
      ``,
      `### Palette (dark-first)`,
      `- Background: \`#0b0d12\` · Surface: \`#141821\` · Primary: \`#6366f1\``,
      `- Accent: \`#22d3ee\` · Success: \`#10b981\` · Text: \`#e5e7eb\` / \`#9ca3af\``,
      ``,
      `### Typography`,
      `- Headings: Inter 600, clamp(2rem → 3.25rem), -0.02em tracking`,
      `- Body: Inter 400, 16px/1.6`,
      ``,
      `### States`,
      `- Buttons: hover lift (translateY(-1px)), focus ring 2px primary, disabled 40% opacity`,
      `- Cards: border 1px \`#1f2937\`, hover border-primary`,
      ``,
      `_Simulated design output from the built-in Mock provider._`
    ].join('\n');
  }

  private review(all: string): string {
    const outputs = all.match(/## Output from .*\n[\s\S]*?(?=\n## |$)/g) ?? [];
    const issues: string[] = [];
    if (/ERROR|TODO|placeholder/i.test(all)) issues.push('minor — unfinished markers (TODO/placeholder) remain in upstream output');
    if (outputs.length > 2) issues.push('minor — outputs overlap; the writer should deduplicate recommendations');
    if (all.length > 4000) issues.push('major — combined context is long; final deliverable must stay within reasonable length');
    if (!issues.length) issues.push('none blocking found in upstream outputs');
    return [
      `## Review`,
      ``,
      ...outputs.map(() => ``),
      `**Findings:**`,
      ...issues.map((i) => `- ${i}`),
      ``,
      `**Recommendation to writer:** merge outputs, remove duplication, keep citations.`,
      ``,
      `VERDICT: approve`,
      ``,
      `_Simulated review from the built-in Mock provider._`
    ].join('\n');
  }

  private write(all: string): string {
    const objective = this.objectiveOf(all);
    const upstream = all.match(/## Output from ([^\n]*)\n([\s\S]*?)(?=\n## |$)/g) ?? [];
    const sections = upstream
      .map((u) => {
        const m = u.match(/## Output from ([^\n]*)\n([\s\S]*)/);
        return { title: m?.[1]?.trim() ?? 'Output', body: (m?.[2] ?? u).trim() };
      })
      .filter((s) => s.body.length > 0);
    return [
      `# Final deliverable`,
      ``,
      `**Objective:** ${objective.slice(0, 200)}`,
      ``,
      `## Summary`,
      ``,
      `The team decomposed the objective into ${sections.length} coordinated workstreams and merged them below. Conflicts were resolved in favor of verified (fact-checked) claims; unresolved uncertainties are marked.`,
      ``,
      ...sections.slice(0, 6).map((s) => [`### ${s.title}`, ``, trimOutput(s.body, 700)].join('\n')),
      ``,
      `## Recommendation`,
      ``,
      `1. Proceed with the approach validated by the Fact-Checker; treat unverified figures as directional.`,
      `2. Address the Reviewer findings before external publication.`,
      `3. Re-run this team on follow-up prompts — shared project memory keeps context across runs.`,
      ``,
      `_Assembled by the Writer agent (built-in Mock provider — outputs above are simulated)._`
    ].join('\n');
  }
}

/* --------------------------------- helpers -------------------------------- */

function estTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function detectRole(all: string): string {
  const m = all.match(/## Your role: ([a-z_]+)/);
  if (m) return m[1];
  if (/Chief Orchestrator|You are the Planner|Decompose the user objective/i.test(all)) return 'planner';
  if (/You are the Researcher/i.test(all)) return 'researcher';
  if (/You are the Fact-Checker/i.test(all)) return 'fact_checker';
  if (/You are the Coder|Backend Developer|Frontend Developer|Android Developer/i.test(all)) return 'coder';
  if (/You are the Designer|UI\/UX Designer/i.test(all)) return 'designer';
  if (/Security Auditor|QA Engineer|Code Reviewer|You are the Reviewer/i.test(all)) return 'reviewer';
  if (/Technical Writer|Data Analyst|Creative Agent|Deployment Engineer|Software Architect|Database Engineer|Project Manager/i.test(all)) return 'writer';
  if (/You are the Writer/i.test(all)) return 'writer';
  return 'writer';
}

function parseTeamRoles(all: string): string[] {
  const m = all.match(/TEAM_ROLES:\s*([a-z_,\s]+)/);
  return m ? (m[1].split(',').map((s) => s.trim()).filter(Boolean)) : ['researcher', 'writer'];
}

function lastUpstream(all: string): string | undefined {
  const m = all.match(/## Output from [^\n]*\n([\s\S]*?)(?=\n## |$)/g);
  return m?.length ? m[m.length - 1] : undefined;
}

function trimOutput(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + '…' : s;
}

async function* streamText(text: string, delayMs: number): AsyncGenerator<StreamDelta> {
  const words = text.split(/(\s+)/);
  let buf = '';
  for (const w of words) {
    buf += w;
    if (buf.length >= 24) {
      yield { text: buf };
      buf = '';
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  if (buf) yield { text: buf };
}
