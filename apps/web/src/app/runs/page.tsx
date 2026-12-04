'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ListChecks } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtCost, fmtDate } from '@/lib/client';
import { Card, EmptyState, StatusPill } from '@/components/ui';
import type { Run } from '@/lib/types';

export default function RunsPage() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [filter, setFilter] = useState<string>('all');

  useEffect(() => {
    api.get<Run[]>('/runs?limit=100').then(setRuns).catch(() => {});
  }, []);

  const filtered = runs.filter((r) => filter === 'all' || r.status === filter);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-zinc-50">Runs</h1>
          <p className="text-sm text-zinc-500">Every team workflow and comparison you&apos;ve executed.</p>
        </div>
        <div className="flex gap-1.5">
          {['all', 'running', 'completed', 'failed', 'cancelled'].map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-full border px-3 py-1 text-xs capitalize transition-colors ${filter === f ? 'border-indigo-500/70 bg-indigo-500/10 text-indigo-300' : 'border-hub-border text-zinc-400 hover:border-zinc-600'}`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-6">
          <EmptyState icon={<ListChecks className="h-8 w-8" />} title="No runs" hint="Start from the New run page." />
        </div>
      ) : (
        <Card className="mt-5 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-hub-border text-left text-xs uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-2.5 font-medium">Prompt</th>
                <th className="px-3 py-2.5 font-medium">Kind</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 text-right font-medium">Tokens</th>
                <th className="px-3 py-2.5 text-right font-medium">Cost</th>
                <th className="px-4 py-2.5 text-right font-medium">Started</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="border-b border-hub-border/50 transition-colors last:border-0 hover:bg-zinc-800/20">
                  <td className="max-w-[380px] px-4 py-2.5">
                    <Link href={`/runs/${r.id}`} className="line-clamp-1 text-zinc-200 hover:text-indigo-300">
                      {r.title ?? r.prompt}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-zinc-500">{r.kind}</td>
                  <td className="px-3 py-2.5">
                    <StatusPill status={r.status} />
                  </td>
                  <td className="px-3 py-2.5 text-right text-xs tabular-nums text-zinc-400">{(r.usage?.inputTokens ?? 0) + (r.usage?.outputTokens ?? 0)}</td>
                  <td className="px-3 py-2.5 text-right text-xs tabular-nums text-zinc-400">{fmtCost(r.cost)}</td>
                  <td className="px-4 py-2.5 text-right text-xs text-zinc-500">{fmtDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
