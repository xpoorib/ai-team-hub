'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Scale, ShieldAlert, CheckCircle2, AlertTriangle, RefreshCw, ChevronRight } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { fmtCost, fmtDate } from '@/lib/client';
import { Button, Card, EmptyState, Spinner, StatusPill } from '@/components/ui';
import type { Review, Run } from '@/lib/types';

interface JuryRun extends Run {
  reviewCount?: number;
  avgScore?: number;
}

export default function JuryPage() {
  const [runs, setRuns] = useState<JuryRun[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const all = await api.get<Run[]>('/runs?limit=60');
      const withJury: JuryRun[] = [];
      for (const r of all.filter((x) => x.kind === 'team')) {
        try {
          const revs = await api.get<Review[]>(`/runs/${r.id}/reviews`);
          if (revs.length) {
            const scores = revs.filter((x) => typeof x.score === 'number').map((x) => x.score!);
            withJury.push({
              ...r,
              reviewCount: revs.length,
              avgScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : undefined
            });
          }
        } catch {
          /* skip */
        }
      }
      setRuns(withJury);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openRun = async (runId: string) => {
    setSelected(runId);
    setError('');
    try {
      setReviews(await api.get<Review[]>(`/runs/${runId}/reviews`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to load reviews');
    }
  };

  const runJury = async (runId: string) => {
    setBusy(true);
    setError('');
    try {
      await api.post(`/runs/${runId}/jury`);
      await load();
      await openRun(runId);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Jury failed');
    } finally {
      setBusy(false);
    }
  };

  const active = runs.find((r) => r.id === selected) ?? null;
  const judge = reviews.find((r) => r.reviewerKey === 'judge');
  const reviewerReviews = reviews.filter((r) => r.reviewerKey !== 'judge');

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-zinc-50">
            <Scale className="h-5 w-5 text-violet-400" /> AI Jury · Review Center
          </h1>
          <p className="text-sm text-zinc-500">
            Six independent reviewers assess each solution before seeing each other — the judge synthesizes; critical issues block delivery.
          </p>
        </div>
        <Button size="sm" onClick={() => { setLoading(true); load(); }}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {error && <div className="mt-4 rounded-lg border border-rose-800/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">{error}</div>}

      <div className="mt-6 grid gap-4 lg:grid-cols-[340px_1fr]">
        <Card className="overflow-hidden">
          <div className="border-b border-hub-border px-4 py-3 text-xs font-medium uppercase tracking-wider text-zinc-400">
            Evaluated runs
          </div>
          {loading ? (
            <div className="flex items-center gap-2 p-4 text-sm text-zinc-500"><Spinner /> Loading…</div>
          ) : runs.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={<Scale className="h-8 w-8" />}
                title="No jury reviews yet"
                hint="Enable the AI Jury toggle when starting a run, or evaluate any completed run post-hoc from its detail page."
              />
            </div>
          ) : (
            <div className="divide-y divide-hub-border">
              {runs.map((r) => (
                <button
                  key={r.id}
                  onClick={() => openRun(r.id)}
                  className={`w-full px-4 py-3 text-left hover:bg-zinc-900/40 ${selected === r.id ? 'bg-indigo-500/10' : ''}`}
                >
                  <div className="flex items-center gap-2">
                    <StatusPill status={r.status} dotOnly />
                    <span className="min-w-0 flex-1 truncate text-sm text-zinc-200">{r.title ?? r.prompt}</span>
                    {typeof r.avgScore === 'number' && (
                      <span className={`text-xs font-semibold tabular-nums ${r.avgScore >= 70 ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {r.avgScore}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500">
                    <span>{r.reviewCount} reviews</span>
                    <span>·</span>
                    <span>{fmtDate(r.createdAt)}</span>
                    {r.status === 'blocked' && (
                      <span className="ml-auto inline-flex items-center gap-1 text-red-400">
                        <ShieldAlert className="h-3 w-3" /> blocked
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <div>
          {!active ? (
            <Card className="flex min-h-[300px] items-center justify-center p-8 text-center text-sm text-zinc-500">
              Select a run to inspect its independent reviews and the judge's decision.
            </Card>
          ) : (
            <div className="space-y-4">
              <Card className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-zinc-100">{active.title ?? active.prompt}</h2>
                      <StatusPill status={active.status} />
                    </div>
                    <div className="mt-1 text-xs text-zinc-500">
                      {fmtDate(active.createdAt)} · cost {fmtCost(active.cost)}
                      <Link href={`/runs/${active.id}`} className="ml-2 text-indigo-400 hover:text-indigo-300">open run →</Link>
                    </div>
                  </div>
                  <Button size="sm" onClick={() => runJury(active.id)} disabled={busy}>
                    {busy ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} Re-run jury
                  </Button>
                </div>
              </Card>

              {judge && (
                <Card className={`p-4 ${judge.verdict === 'ready' ? 'border-emerald-800/50' : 'border-red-900/60'}`}>
                  <div className="flex items-center gap-2">
                    {judge.verdict === 'ready'
                      ? <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                      : <ShieldAlert className="h-5 w-5 text-red-400" />}
                    <span className="text-sm font-semibold text-zinc-100">
                      Judge: {judge.verdict === 'ready' ? 'Ready for delivery' : 'Delivery blocked'}
                    </span>
                    {typeof judge.score === 'number' && (
                      <span className="ml-auto text-lg font-bold tabular-nums text-zinc-200">{judge.score}<span className="text-xs font-normal text-zinc-500">/100</span></span>
                    )}
                  </div>
                  {judge.summary && <p className="mt-2 text-sm leading-relaxed text-zinc-400">{judge.summary}</p>}
                  {judge.issues.length > 0 && (
                    <ul className="mt-3 space-y-1">
                      {judge.issues.map((i, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-xs text-red-300">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {i.title}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}

              <div className="grid gap-3 md:grid-cols-2">
                {reviewerReviews.map((r) => (
                  <Card key={r.id} className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-zinc-200">{r.reviewerName}</span>
                      {typeof r.score === 'number' && (
                        <span className={`text-sm font-bold tabular-nums ${r.score >= 70 ? 'text-emerald-400' : r.score >= 50 ? 'text-amber-400' : 'text-red-400'}`}>
                          {r.score}
                        </span>
                      )}
                    </div>
                    <div className="mt-1">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${r.verdict === 'block' ? 'bg-red-950 text-red-300' : 'bg-emerald-950 text-emerald-300'}`}>
                        {r.verdict === 'block' ? 'blocked' : 'passed'}
                      </span>
                    </div>
                    {r.summary && <p className="mt-2 text-xs leading-relaxed text-zinc-500">{r.summary}</p>}
                    {r.issues.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {r.issues.slice(0, 5).map((i, idx) => (
                          <li key={idx} className="text-xs">
                            <span className={`font-semibold ${i.severity === 'critical' ? 'text-red-400' : i.severity === 'major' ? 'text-amber-400' : 'text-zinc-500'}`}>
                              [{i.severity}]
                            </span>{' '}
                            <span className="text-zinc-400">{i.title}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {r.taskId && (
                      <Link href={`/runs/${active.id}`} className="mt-2 inline-flex items-center gap-0.5 text-[11px] text-indigo-400 hover:text-indigo-300">
                        task output <ChevronRight className="h-3 w-3" />
                      </Link>
                    )}
                  </Card>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
