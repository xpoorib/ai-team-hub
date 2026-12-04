import type { Store } from '../db/store';

export interface UsageSummary {
  totals: { cost: number; runs: number; inputTokens: number; outputTokens: number };
  byProvider: Array<{ provider: string; cost: number; inputTokens: number; outputTokens: number; tasks: number }>;
  byDay: Array<{ day: string; cost: number; runs: number }>;
  byRole: Array<{ role: string; cost: number; tasks: number }>;
}

export class UsageService {
  constructor(private store: Store) {}

  async summary(projectId?: string, days = 30): Promise<UsageSummary> {
    const runs = await this.store.listRuns({ projectId, limit: 1000 });
    const tasksByRun = new Map<string, Awaited<ReturnType<Store['listTasks']>>>();
    for (const run of runs) {
      tasksByRun.set(run.id, await this.store.listTasks(run.id));
    }
    const totals = { cost: 0, runs: 0, inputTokens: 0, outputTokens: 0 };
    const byProvider = new Map<string, { cost: number; inputTokens: number; outputTokens: number; tasks: number }>();
    const byDay = new Map<string, { cost: number; runs: number }>();
    const byRole = new Map<string, { cost: number; tasks: number }>();
    const since = Date.now() - days * 86400_000;

    for (const run of runs) {
      if (run.createdAt < since) continue;
      totals.runs++;
      totals.cost += run.cost ?? 0;
      totals.inputTokens += run.usage?.inputTokens ?? 0;
      totals.outputTokens += run.usage?.outputTokens ?? 0;
      const day = new Date(run.createdAt).toISOString().slice(0, 10);
      const d = byDay.get(day) ?? { cost: 0, runs: 0 };
      d.cost += run.cost ?? 0;
      d.runs++;
      byDay.set(day, d);

      for (const t of tasksByRun.get(run.id) ?? []) {
        const key = t.providerName ?? 'unknown';
        const p = byProvider.get(key) ?? { cost: 0, inputTokens: 0, outputTokens: 0, tasks: 0 };
        p.cost += t.cost ?? 0;
        p.inputTokens += t.usage?.inputTokens ?? 0;
        p.outputTokens += t.usage?.outputTokens ?? 0;
        p.tasks++;
        byProvider.set(key, p);
        const r = byRole.get(t.role) ?? { cost: 0, tasks: 0 };
        r.cost += t.cost ?? 0;
        r.tasks++;
        byRole.set(t.role, r);
      }
    }
    return {
      totals: { ...totals, cost: Math.round(totals.cost * 1e4) / 1e4 },
      byProvider: [...byProvider.entries()].map(([provider, v]) => ({ provider, ...v, cost: Math.round(v.cost * 1e4) / 1e4 })).sort((a, b) => b.cost - a.cost),
      byDay: [...byDay.entries()].map(([day, v]) => ({ day, ...v, cost: Math.round(v.cost * 1e4) / 1e4 })).sort((a, b) => a.day.localeCompare(b.day)),
      byRole: [...byRole.entries()].map(([role, v]) => ({ role, ...v, cost: Math.round(v.cost * 1e4) / 1e4 })).sort((a, b) => b.cost - a.cost)
    };
  }
}
