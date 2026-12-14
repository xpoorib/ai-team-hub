'use client';

import { useEffect, useState } from 'react';
import { Coins, TrendingUp, Server, Users, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtCost, fmtTokens, fmtDate } from '@/lib/client';
import { Card, EmptyState, Spinner } from '@/components/ui';
import type { UsageSummary } from '@/lib/types';

export default function UsagePage() {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    api.get<UsageSummary>('/usage/summary').then(setUsage).catch(() => {}).finally(() => setLoading(false));
  };
  useEffect(load, []);

  if (loading && !usage) return <div className="flex items-center gap-2 text-sm text-zinc-500"><Spinner /> Loading usage…</div>;
  if (!usage) return <EmptyState title="No usage data yet" hint="Run your team and costs will appear here." />;

  const maxProviderCost = Math.max(0.0001, ...usage.byProvider.map((p) => p.cost));
  const maxDay = Math.max(0.0001, ...usage.byDay.map((d) => d.cost));

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-50">Usage & Costs</h1>
          <p className="text-sm text-zinc-500">Token spend across providers, roles and days (last 30 days).</p>
        </div>
        <button onClick={load} className="rounded-lg border border-hub-border bg-hub-panel p-2 text-zinc-400 hover:text-zinc-200">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Total spend</span>
            <Coins className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">{fmtCost(usage.totals.cost)}</div>
          <div className="text-xs text-zinc-500">{usage.totals.runs} runs</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Input tokens</span>
            <TrendingUp className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">{fmtTokens(usage.totals.inputTokens)}</div>
          <div className="text-xs text-zinc-500">prompt tokens</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Output tokens</span>
            <TrendingUp className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">{fmtTokens(usage.totals.outputTokens)}</div>
          <div className="text-xs text-zinc-500">completion tokens</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Providers used</span>
            <Server className="h-4 w-4 text-zinc-600" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">{usage.byProvider.length}</div>
          <div className="text-xs text-zinc-500">with spend</div>
        </Card>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-zinc-200"><Server className="h-4 w-4 text-indigo-400" /> By provider</div>
          <div className="mt-4 space-y-3">
            {usage.byProvider.length === 0 && <p className="text-xs text-zinc-500">No provider spend yet.</p>}
            {usage.byProvider.map((p) => (
              <div key={p.provider}>
                <div className="flex items-center justify-between text-xs">
                  <span className="truncate text-zinc-300">{p.provider}</span>
                  <span className="tabular-nums text-zinc-400">{fmtCost(p.cost)} · {p.tasks} tasks</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-900">
                  <div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" style={{ width: `${Math.max(2, (p.cost / maxProviderCost) * 100)}%` }} />
                </div>
                <div className="mt-0.5 text-[10px] text-zinc-600">{fmtTokens(p.inputTokens)} in / {fmtTokens(p.outputTokens)} out</div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-zinc-200"><Users className="h-4 w-4 text-violet-400" /> By role</div>
          <div className="mt-4 space-y-3">
            {usage.byRole.length === 0 && <p className="text-xs text-zinc-500">No role spend yet.</p>}
            {usage.byRole.map((r) => (
              <div key={r.role}>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-300">{r.role.replace(/_/g, ' ')}</span>
                  <span className="tabular-nums text-zinc-400">{fmtCost(r.cost)} · {r.tasks} tasks</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-900">
                  <div className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-pink-500" style={{ width: `${Math.max(2, (r.cost / Math.max(0.0001, ...usage.byRole.map((x) => x.cost))) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="mt-5 p-4">
        <div className="flex items-center gap-2 text-sm font-medium text-zinc-200"><TrendingUp className="h-4 w-4 text-emerald-400" /> Daily spend</div>
        <div className="mt-4 flex h-36 items-end gap-1.5">
          {usage.byDay.length === 0 && <p className="text-xs text-zinc-500">No daily data yet.</p>}
          {usage.byDay.map((d) => (
            <div key={d.day} className="group relative flex-1">
              <div
                className="w-full rounded-t bg-emerald-600/70 transition-colors group-hover:bg-emerald-500"
                style={{ height: `${Math.max(4, (d.cost / maxDay) * 130)}px` }}
                title={`${d.day}: ${fmtCost(d.cost)} (${d.runs} runs)`}
              />
            </div>
          ))}
        </div>
        {usage.byDay.length > 0 && (
          <div className="mt-2 flex justify-between text-[10px] text-zinc-600">
            <span>{fmtDate(new Date(usage.byDay[0].day).getTime())}</span>
            <span>{fmtDate(new Date(usage.byDay[usage.byDay.length - 1].day).getTime())}</span>
          </div>
        )}
      </Card>
    </div>
  );
}
