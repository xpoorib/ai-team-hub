'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ListChecks, Pause, Play, Ban, ChevronRight, RefreshCw } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { fmtCost, fmtDate, fmtDuration } from '@/lib/client';
import { Button, Card, EmptyState, Spinner, StatusPill } from '@/components/ui';
import type { Run } from '@/lib/types';

const ACTIVE = ['queued', 'planning', 'running', 'paused'];

export default function QueuePage() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    try {
      setRuns(await api.get<Run[]>('/runs?limit=100'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to load runs');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (run: Run, action: 'pause' | 'resume' | 'cancel') => {
    setBusyId(run.id);
    setError('');
    try {
      await api.post(`/runs/${run.id}/${action}`);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Action failed');
    } finally {
      setBusyId('');
    }
  };

  const active = runs.filter((r) => ACTIVE.includes(r.status));
  const history = runs.filter((r) => !ACTIVE.includes(r.status));

  if (loading && !runs.length) return <div className="flex items-center gap-2 text-sm text-zinc-500"><Spinner /> Loading queue…</div>;

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-zinc-50">
            <ListChecks className="h-5 w-5 text-sky-400" /> Task Queue
          </h1>
          <p className="text-sm text-zinc-500">Monitor, pause, resume and stop running jobs. Interrupted runs resume from checkpoints after restarts.</p>
        </div>
        <Button size="sm" onClick={() => { setLoading(true); load(); }}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {error && <div className="mt-4 rounded-lg border border-rose-800/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">{error}</div>}

      <div className="mt-6">
        <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Active ({active.length})</h2>
        {active.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              icon={<ListChecks className="h-8 w-8" />}
              title="Queue is empty"
              hint="New team runs appear here while they execute."
              action={<Link href="/new" className="text-sm text-indigo-400 hover:text-indigo-300">Start a run →</Link>}
            />
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            {active.map((r) => (
              <Card key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <StatusPill status={r.status} />
                <Link href={`/runs/${r.id}`} className="group min-w-0 flex-1">
                  <div className="truncate text-sm text-zinc-200 group-hover:text-white">{r.title ?? r.prompt}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-500">
                    <span>{fmtDate(r.createdAt)}</span>
                    <span>·</span>
                    <span>{fmtDuration((r.finishedAt ?? Date.now()) - (r.startedAt ?? r.createdAt))}</span>
                    <span>·</span>
                    <span>{fmtCost(r.cost)}</span>
                    {r.checkpoint && <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">checkpoint: {r.checkpoint.phase}</span>}
                  </div>
                </Link>
                <div className="flex items-center gap-1.5">
                  {busyId === r.id ? (
                    <Spinner />
                  ) : (
                    <>
                      {r.status !== 'paused' && (
                        <Button size="sm" onClick={() => act(r, 'pause')} title="Pause"><Pause className="h-3.5 w-3.5" /> Pause</Button>
                      )}
                      {r.status === 'paused' && (
                        <Button size="sm" variant="primary" onClick={() => act(r, 'resume')} title="Resume"><Play className="h-3.5 w-3.5" /> Resume</Button>
                      )}
                      <Button size="sm" variant="danger" onClick={() => act(r, 'cancel')} title="Stop"><Ban className="h-3.5 w-3.5" /></Button>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <div className="mt-8">
        <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">Recent history ({history.length})</h2>
        <div className="mt-3 space-y-2">
          {history.slice(0, 30).map((r) => (
            <Link key={r.id} href={`/runs/${r.id}`} className="flex items-center gap-3 rounded-xl border border-hub-border bg-hub-panel px-4 py-2.5 hover:border-zinc-600">
              <StatusPill status={r.status} />
              <span className="min-w-0 flex-1 truncate text-sm text-zinc-300">{r.title ?? r.prompt}</span>
              <span className="hidden text-xs tabular-nums text-zinc-500 sm:block">{fmtCost(r.cost)}</span>
              <span className="hidden text-xs text-zinc-500 md:block">{fmtDate(r.finishedAt ?? r.createdAt)}</span>
              <ChevronRight className="h-4 w-4 text-zinc-600" />
            </Link>
          ))}
          {history.length === 0 && <p className="text-xs text-zinc-600">No completed runs yet.</p>}
        </div>
      </div>
    </div>
  );
}
