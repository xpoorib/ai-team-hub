'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Play, GitCompareArrows, ChevronRight, Coins, ListChecks, Server, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtCost, fmtTokens, fmtDate } from '@/lib/client';
import { StatusPill, Card, Button, EmptyState } from '@/components/ui';
import type { Run, UsageSummary, Provider, Team } from '@/lib/types';

export default function DashboardPage() {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);

  useEffect(() => {
    api.get<UsageSummary>('/usage/summary').then(setUsage).catch(() => {});
    api.get<Run[]>('/runs?limit=8').then(setRuns).catch(() => {});
    api.get<Provider[]>('/providers').then(setProviders).catch(() => {});
    api.get<Team[]>('/teams').then(setTeams).catch(() => {});
  }, []);

  const maxProviderCost = Math.max(1, ...(usage?.byProvider.map((p) => p.cost) ?? [1]));

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-50">Dashboard</h1>
          <p className="text-sm text-zinc-500">Your AI team operations center.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/new">
            <Button variant="primary">
              <Play className="h-3.5 w-3.5" /> New team run
            </Button>
          </Link>
          <Link href="/compare">
            <Button>
              <GitCompareArrows className="h-3.5 w-3.5" /> Compare AIs
            </Button>
          </Link>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Spend (30d)</span>
            <Coins className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">{fmtCost(usage?.totals.cost ?? 0)}</div>
          <div className="text-xs text-zinc-500">{fmtTokens(usage?.totals.inputTokens ?? 0)} in · {fmtTokens(usage?.totals.outputTokens ?? 0)} out</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Runs (30d)</span>
            <ListChecks className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">{usage?.totals.runs ?? 0}</div>
          <div className="text-xs text-zinc-500">team + compare runs</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Providers</span>
            <Server className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">{providers.filter((p) => p.enabled).length}</div>
          <div className="text-xs text-zinc-500">{providers.filter((p) => p.enabled && p.kind !== 'mock').length} connected · mock built-in</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Teams</span>
            <Users className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">{teams.length}</div>
          <div className="text-xs text-zinc-500">{teams.reduce((n, t) => n + t.agents.length, 0)} agents total</div>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-200">Recent runs</h2>
            <Link href="/runs" className="text-xs text-indigo-400 hover:text-indigo-300">
              View all <ChevronRight className="inline h-3 w-3" />
            </Link>
          </div>
          {runs.length === 0 ? (
            <div className="mt-3">
              <EmptyState
                title="No runs yet"
                hint="Send your first prompt to a team — the Mock provider works out of the box, no API keys needed."
                action={
                  <Link href="/new">
                    <Button variant="primary" size="sm">
                      <Play className="h-3 w-3" /> New run
                    </Button>
                  </Link>
                }
              />
            </div>
          ) : (
            <table className="mt-3 w-full text-sm">
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-t border-hub-border/60">
                    <td className="py-2 pr-3">
                      <Link href={`/runs/${r.id}`} className="line-clamp-1 max-w-[420px] text-zinc-200 hover:text-indigo-300">
                        {r.title ?? r.prompt}
                      </Link>
                    </td>
                    <td className="px-2 py-2">
                      <StatusPill status={r.status} />
                    </td>
                    <td className="px-2 py-2 text-right text-xs text-zinc-500">{fmtDate(r.createdAt)}</td>
                    <td className="py-2 text-right text-xs tabular-nums text-zinc-400">{fmtCost(r.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold text-zinc-200">Spend by provider</h2>
          {!usage || usage.byProvider.length === 0 ? (
            <p className="mt-3 text-xs text-zinc-500">No usage yet. Costs appear here once your runs consume tokens.</p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {usage.byProvider.slice(0, 6).map((p) => (
                <div key={p.provider}>
                  <div className="flex justify-between text-xs">
                    <span className="truncate text-zinc-300">{p.provider}</span>
                    <span className="tabular-nums text-zinc-400">{fmtCost(p.cost)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-zinc-800">
                    <div className="h-1.5 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" style={{ width: `${Math.max(3, (p.cost / maxProviderCost) * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
