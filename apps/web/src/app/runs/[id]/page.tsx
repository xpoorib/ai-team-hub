'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Ban, Download, FileDown, ThumbsUp, Layers, Pause, Play, Scale, MessagesSquare, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { connectToRun, fmtCost, fmtDuration, fmtTokens } from '@/lib/client';
import { useRunStore } from '@/lib/runStore';
import { FlowGraph } from '@/components/FlowGraph';
import { MarkdownView } from '@/components/MarkdownView';
import { Button, Card, RoleBadge, Spinner, StatusPill, EmptyState } from '@/components/ui';
import type { Run, Task, Review, AgentMessage } from '@/lib/types';

export default function RunDetailPage() {
  const params = useParams<{ id: string }>();
  const { run, tasks, streams, live, connected, setRun, setTasks, applyEvent, reset } = useRunStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'result' | 'tasks' | 'cost' | 'jury' | 'messages'>('result');
  const [reviews, setReviews] = useState<Review[]>([]);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [juryBusy, setJuryBusy] = useState(false);
  const disconnectRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    reset();
    api.get<{ run: Run; tasks: Task[] }>(`/runs/${params.id}`).then(({ run, tasks }) => {
      setRun(run);
      setTasks(tasks);
    });
    return () => reset();
  }, [params.id]);

  useEffect(() => {
    disconnectRef.current = connectToRun(params.id, applyEvent, () => undefined);
    return () => {
      disconnectRef.current?.();
    };
  }, [params.id]);

  const selected = tasks.find((t) => t.id === selectedId) ?? null;
  const writer = tasks.find((t) => t.role === 'writer' && t.status === 'done');
  const isActive = run ? ['queued', 'planning', 'running'].includes(run.status) : false;
  const isPaused = run?.status === 'paused';
  const isTeam = run?.kind === 'team';
  const isCompare = run?.kind === 'compare';
  const candidates = useMemo(() => tasks.filter((t) => t.key.startsWith('c')).sort((a, b) => a.createdAt - b.createdAt), [tasks]);
  const mergeTask = tasks.find((t) => t.key === 'merge');

  const duration = run ? (run.finishedAt ?? Date.now()) - (run.startedAt ?? run.createdAt) : 0;

  const pauseRun = async () => {
    try {
      await api.post(`/runs/${params.id}/pause`);
      if (run) setRun({ ...run, status: 'paused' });
    } catch (e) { alert((e as Error).message); }
  };

  const resumeRun = async () => {
    try {
      await api.post(`/runs/${params.id}/resume`);
      if (run) setRun({ ...run, status: 'running' });
    } catch (e) { alert((e as Error).message); }
  };

  const runPostHocJury = async () => {
    setJuryBusy(true);
    try {
      await api.post(`/runs/${params.id}/jury`);
      const revs = await api.get<Review[]>(`/runs/${params.id}/reviews`);
      setReviews(revs);
      const fresh = await api.get<{ run: Run }>(`/runs/${params.id}`);
      setRun(fresh.run);
      setTab('jury');
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setJuryBusy(false);
    }
  };

  const loadReviewsAndMessages = async () => {
    try {
      const [revs, msgs] = await Promise.all([
        api.get<Review[]>(`/runs/${params.id}/reviews`),
        api.get<AgentMessage[]>(`/runs/${params.id}/messages`)
      ]);
      setReviews(revs);
      setMessages(msgs);
    } catch { /* endpoints may 404 on old runs */ }
  };

  useEffect(() => {
    if (!run) return;
    if (run.kind === 'team') loadReviewsAndMessages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.id, run?.status]);

  const vote = async (taskId: string, delta: number) => {
    await api.post(`/runs/${params.id}/tasks/${taskId}/vote`, { vote: delta });
    setTasks(tasks.map((t) => (t.id === taskId ? { ...t, vote: (t.vote ?? 0) + delta } : t)));
  };

  const cancel = async () => {
    await api.post(`/runs/${params.id}/cancel`);
  };

  if (!run) return <div className="mx-auto max-w-6xl text-sm text-zinc-500">Loading run…</div>;

  return (
    <div className="mx-auto max-w-7xl">
      {/* header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="truncate text-xl font-semibold text-zinc-50">{run.title ?? run.prompt}</h1>
            <StatusPill status={run.status} />
            {live && <span className="flex items-center gap-1 text-xs text-violet-300"><Spinner className="h-3 w-3" /> live</span>}
            {!connected && isActive && <span className="text-xs text-amber-400">reconnecting…</span>}
          </div>
          <p className="mt-1 line-clamp-2 max-w-3xl text-sm text-zinc-500">{run.prompt}</p>
        </div>
        <div className="no-print flex items-center gap-1.5">
          {isActive && (
            <Button size="sm" onClick={pauseRun}>
              <Pause className="h-3.5 w-3.5" /> Pause
            </Button>
          )}
          {isPaused && (
            <Button variant="primary" size="sm" onClick={resumeRun}>
              <Play className="h-3.5 w-3.5" /> Resume
            </Button>
          )}
          {isActive && (
            <Button variant="danger" size="sm" onClick={cancel}>
              <Ban className="h-3.5 w-3.5" /> Cancel
            </Button>
          )}
          {isTeam && !isActive && !isPaused && run.status !== 'blocked' && (
            <Button size="sm" onClick={runPostHocJury} disabled={juryBusy} title="Evaluate an already-delivered result with the AI Jury">
              {juryBusy ? <Spinner /> : <Scale className="h-3.5 w-3.5" />} Run jury
            </Button>
          )}
          <a href={`/api/v1/runs/${run.id}/export?format=md`} target="_blank">
            <Button size="sm" variant="subtle">
              <Download className="h-3.5 w-3.5" /> Markdown
            </Button>
          </a>
          <a href={`/api/v1/runs/${run.id}/export?format=pdf`} target="_blank">
            <Button size="sm" variant="subtle">
              <FileDown className="h-3.5 w-3.5" /> PDF
            </Button>
          </a>
        </div>
      </div>

      {/* stats bar */}
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-zinc-500">
        <span>mode <span className="text-zinc-300">{run.mode}</span></span>
        <span>tokens <span className="text-zinc-300">{fmtTokens(run.usage?.inputTokens ?? 0)} in / {fmtTokens(run.usage?.outputTokens ?? 0)} out</span></span>
        <span>cost <span className="text-zinc-300">{fmtCost(run.cost)}</span></span>
        <span>duration <span className="text-zinc-300">{fmtDuration(duration)}</span></span>
        <span>tasks <span className="text-zinc-300">{tasks.filter((t) => t.status === 'done').length}/{tasks.length} done</span></span>
        {run.error && <span className="text-rose-400">error: {run.error}</span>}
      </div>

      {isCompare ? (
        <CompareGrid tasks={candidates} streams={streams} run={run} mergeTask={mergeTask} onVote={vote} />
      ) : (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_380px]">
          <div>
            <Card className="overflow-hidden">
              <div className="border-b border-hub-border px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-zinc-400">Live workflow</div>
              <FlowGraph tasks={tasks} selectedId={selectedId ?? undefined} onSelect={setSelectedId} className="h-[430px] w-full" />
            </Card>

            {/* final result */}
            <Card className="mt-4">
              <div className="flex items-center gap-1 border-b border-hub-border px-3 py-2">
                {(['result', 'tasks', 'cost', 'jury', 'messages'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium capitalize ${tab === t ? 'bg-indigo-500/10 text-indigo-300' : 'text-zinc-400 hover:text-zinc-200'}`}
                  >
                    {t === 'jury' && <Scale className="h-3 w-3" />}
                    {t === 'messages' && <MessagesSquare className="h-3 w-3" />}
                    {t}
                    {t === 'jury' && reviews.length > 0 && (
                      <span className="rounded-full bg-zinc-800 px-1.5 text-[10px] text-zinc-400">{reviews.length}</span>
                    )}
                    {t === 'messages' && messages.length > 0 && (
                      <span className="rounded-full bg-zinc-800 px-1.5 text-[10px] text-zinc-400">{messages.length}</span>
                    )}
                  </button>
                ))}
                {tab === 'result' && writer && (
                  <span className="ml-auto text-xs text-zinc-500">
                    {writer.agentName} · {writer.providerName} · {writer.model}
                  </span>
                )}
              </div>
              <div className="p-4">
                {tab === 'result' &&
                  (run.result ? (
                    <MarkdownView text={run.result} />
                  ) : isActive ? (
                    <p className="flex items-center gap-2 text-sm text-zinc-500">
                      <Spinner /> Working — final result will appear when the Writer finishes.
                    </p>
                  ) : (
                    <p className="text-sm text-zinc-500">{run.error ? 'The run failed — check task errors in the Tasks tab.' : 'No result.'}</p>
                  ))}
                {tab === 'tasks' && (
                  <div className="space-y-2">
                    {tasks.map((t) => (
                      <button key={t.id} onClick={() => setSelectedId(t.id)} className="flex w-full items-center gap-3 rounded-lg border border-hub-border px-3 py-2 text-left hover:border-zinc-600">
                        <RoleBadge role={t.role} />
                        <span className="min-w-0 flex-1 truncate text-sm text-zinc-200">{t.title}</span>
                        {t.attempts > 1 && <span className="text-xs text-amber-400">{t.attempts} attempts</span>}
                        <StatusPill status={t.status} dotOnly />
                        <span className="w-16 text-right text-xs tabular-nums text-zinc-500">{fmtCost(t.cost)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {tab === 'cost' && (
                  <div className="space-y-2">
                    {tasks.filter((t) => t.usage).map((t) => (
                      <div key={t.id} className="flex items-center gap-3 rounded-lg border border-hub-border px-3 py-2 text-sm">
                        <span className="min-w-0 flex-1 truncate text-zinc-200">{t.title}</span>
                        <span className="text-xs text-zinc-500">{t.providerName} · {t.model}</span>
                        <span className="w-28 text-right text-xs tabular-nums text-zinc-400">{fmtTokens(t.usage?.inputTokens)} in / {fmtTokens(t.usage?.outputTokens)} out</span>
                        <span className="w-16 text-right text-xs tabular-nums text-zinc-300">{fmtCost(t.cost)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {tab === 'jury' && (
                  <JuryPanel
                    reviews={reviews}
                    busy={juryBusy}
                    onRerun={runPostHocJury}
                    canRun={!isActive && !isPaused}
                  />
                )}
                {tab === 'messages' && (
                  messages.length === 0 ? (
                    <EmptyState
                      icon={<MessagesSquare className="h-8 w-8" />}
                      title="No agent messages yet"
                      hint="Agents exchange messages during team runs (send_message tool) and the orchestrator dispatches clarifying questions through the inbox."
                    />
                  ) : (
                    <div className="space-y-2">
                      {messages.map((m) => (
                        <div key={m.id} className="rounded-lg border border-hub-border px-3 py-2">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-medium text-zinc-300">{m.fromName}</span>
                            <span className="text-zinc-600">→</span>
                            <span className="font-medium text-zinc-300">{m.toRole ?? 'team'}</span>
                            <span className="ml-auto text-[10px] text-zinc-600">
                              {new Date(m.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-zinc-400">{m.content}</p>
                          <div className="mt-1.5 text-[10px] uppercase tracking-wide text-zinc-600">{m.kind}</div>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            </Card>
          </div>

          {/* task detail panel */}
          <div>
            <Card className="sticky top-6">
              <div className="border-b border-hub-border px-4 py-2.5 text-xs font-medium uppercase tracking-wider text-zinc-400">Task detail</div>
              {selected ? (
                <div className="p-4">
                  <div className="flex items-center gap-2">
                    <RoleBadge role={selected.role} />
                    <span className="text-sm font-medium text-zinc-100">{selected.title}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
                    <span>agent <span className="text-zinc-300">{selected.agentName ?? '—'}</span></span>
                    <span>provider <span className="text-zinc-300">{selected.providerName ?? '—'}</span></span>
                    <span>model <span className="text-zinc-300">{selected.model ?? '—'}</span></span>
                    <span>attempts <span className="text-zinc-300">{selected.attempts}</span></span>
                    <span>cost <span className="text-zinc-300">{fmtCost(selected.cost)}</span></span>
                    <span>deps <span className="text-zinc-300">{selected.dependsOn.join(', ') || 'none'}</span></span>
                    {selected.verdict && <span className={selected.verdict === 'approve' ? 'text-emerald-400' : 'text-amber-400'}>verdict: {selected.verdict}</span>}
                  </div>
                  {selected.description && <p className="mt-2 text-xs leading-relaxed text-zinc-400">{selected.description}</p>}
                  {selected.error && <p className="mt-2 rounded-lg border border-rose-800/50 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">{selected.error}</p>}

                  {selected.toolTrace && selected.toolTrace.length > 0 && (
                    <div className="mt-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Tool calls</div>
                      {selected.toolTrace.map((t, i) => (
                        <div key={i} className="mt-1.5 rounded-lg border border-hub-border bg-zinc-950/50 p-2 text-xs">
                          <div className="font-mono text-indigo-300">{t.tool}({JSON.stringify(t.args)})</div>
                          <div className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap font-mono text-[10px] leading-snug text-zinc-500">{t.result.slice(0, 400)}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Output</div>
                    <div className="mt-1.5 max-h-[420px] overflow-y-auto rounded-lg border border-hub-border bg-zinc-950/50 p-3">
                      {(streams[selected.id] && selected.status === 'running') || (selected.status === 'running' && !selected.output) ? (
                        <pre className="stream-cursor whitespace-pre-wrap font-sans text-xs leading-relaxed text-zinc-300">{streams[selected.id] ?? 'waiting for first tokens…'}</pre>
                      ) : selected.output ? (
                        <MarkdownView text={selected.output} />
                      ) : selected.status === 'pending' ? (
                        <p className="text-xs text-zinc-600">Waiting for upstream tasks…</p>
                      ) : (
                        <p className="text-xs text-zinc-600">No output.</p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="px-4 py-6 text-center text-xs text-zinc-600">Click a node in the workflow graph to inspect its live stream, tools and cost.</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function JuryPanel({ reviews, busy, onRerun, canRun }: { reviews: Review[]; busy: boolean; onRerun: () => void; canRun: boolean }) {
  const judge = reviews.find((r) => r.reviewerKey === 'judge');
  const reviewers = reviews.filter((r) => r.reviewerKey !== 'judge');
  if (reviews.length === 0) {
    return (
      <EmptyState
        icon={<Scale className="h-8 w-8" />}
        title="No jury reviews for this run"
        hint={canRun ? 'Evaluate this run post-hoc with the independent jury.' : 'Enable the AI Jury toggle when starting a run to review the deliverable before release.'}
        action={canRun ? <Button size="sm" onClick={onRerun} disabled={busy}>{busy ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} Run jury now</Button> : undefined}
      />
    );
  }
  return (
    <div className="space-y-3">
      {judge && (
        <div className={`rounded-xl border p-4 ${judge.verdict === 'ready' ? 'border-emerald-800/50 bg-emerald-950/20' : 'border-red-900/60 bg-red-950/20'}`}>
          <div className="flex items-center gap-2">
            <Scale className={`h-5 w-5 ${judge.verdict === 'ready' ? 'text-emerald-400' : 'text-red-400'}`} />
            <span className="text-sm font-semibold text-zinc-100">
              {judge.verdict === 'ready' ? 'Judge: Ready for delivery' : 'Judge: Delivery blocked'}
            </span>
            {typeof judge.score === 'number' && (
              <span className="ml-auto text-xl font-bold tabular-nums text-zinc-100">{judge.score}<span className="text-xs font-normal text-zinc-500">/100</span></span>
            )}
          </div>
          {judge.summary && <p className="mt-2 text-sm leading-relaxed text-zinc-400">{judge.summary}</p>}
          {judge.issues.length > 0 && (
            <ul className="mt-2 space-y-1">
              {judge.issues.map((i, idx) => (
                <li key={idx} className="text-xs text-red-300">• [{i.severity}] {i.title}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {reviewers.map((r) => (
          <div key={r.id} className="rounded-lg border border-hub-border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-zinc-200">{r.reviewerName}</span>
              <div className="flex items-center gap-2">
                {typeof r.score === 'number' && <span className={`text-sm font-bold tabular-nums ${r.score >= 70 ? 'text-emerald-400' : 'text-amber-400'}`}>{r.score}</span>}
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${r.verdict === 'block' ? 'bg-red-950 text-red-300' : 'bg-emerald-950 text-emerald-300'}`}>
                  {r.verdict === 'block' ? 'block' : 'pass'}
                </span>
              </div>
            </div>
            {r.summary && <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">{r.summary}</p>}
            {r.issues.length > 0 && (
              <ul className="mt-1.5 space-y-0.5">
                {r.issues.slice(0, 4).map((i, idx) => (
                  <li key={idx} className="text-[11px]">
                    <span className={i.severity === 'critical' ? 'text-red-400' : i.severity === 'major' ? 'text-amber-400' : 'text-zinc-500'}>[{i.severity}]</span>{' '}
                    <span className="text-zinc-400">{i.title}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {canRun && (
        <div className="flex justify-end">
          <Button size="sm" onClick={onRerun} disabled={busy}>{busy ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} Re-run jury</Button>
        </div>
      )}
    </div>
  );
}

function CompareGrid({ tasks, streams, run, mergeTask, onVote }: { tasks: Task[]; streams: Record<string, string>; run: Run; mergeTask?: Task; onVote: (id: string, d: number) => void }) {
  const winners = [...tasks].sort((a, b) => (b.vote ?? 0) - (a.vote ?? 0));
  const topId = winners[0]?.vote ? winners[0].id : undefined;
  return (
    <div className="mt-4">
      <div className="flex items-center gap-2 text-xs text-zinc-500">
        <Layers className="h-3.5 w-3.5" />
        Same prompt → {tasks.length} AIs in parallel. Vote on the best answer{run.options.mergeWith ? ' — the merge task combines them at the end.' : '.'}
      </div>
      <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(tasks.length, 4)}, minmax(0, 1fr))` }}>
        {tasks.map((t) => (
          <Card key={t.id} className={`flex flex-col overflow-hidden ${topId === t.id ? 'ring-1 ring-emerald-500/60' : ''}`}>
            <div className="flex items-center gap-2 border-b border-hub-border px-3 py-2.5">
              <StatusPill status={t.status} dotOnly />
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-zinc-200">{t.providerName}</div>
                <div className="truncate text-[10px] text-zinc-500">{t.model}</div>
              </div>
              <div className="ml-auto flex items-center gap-1">
                <button onClick={() => onVote(t.id, 1)} className={`rounded-md border px-1.5 py-1 transition-colors ${topId === t.id ? 'border-emerald-700 text-emerald-300' : 'border-hub-border text-zinc-400 hover:text-emerald-300'}`} title="Vote best answer">
                  <ThumbsUp className="h-3 w-3" />
                </button>
                <span className="w-5 text-center text-xs tabular-nums text-zinc-400">{t.vote ?? 0}</span>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3" style={{ maxHeight: 520 }}>
              {t.status === 'done' && t.output ? (
                <MarkdownView text={t.output} />
              ) : streams[t.id] ? (
                <pre className="stream-cursor whitespace-pre-wrap font-sans text-xs leading-relaxed text-zinc-300">{streams[t.id]}</pre>
              ) : t.error ? (
                <p className="text-xs text-rose-400">{t.error}</p>
              ) : (
                <p className="text-xs text-zinc-600">{t.status === 'running' ? 'waiting for first tokens…' : 'queued'}</p>
              )}
            </div>
          </Card>
        ))}
      </div>
      {mergeTask && (
        <Card className="mt-4">
          <div className="border-b border-hub-border px-4 py-2.5 text-xs font-medium text-zinc-300">
            Merged result <span className="text-zinc-500">· {mergeTask.providerName} · {mergeTask.model}</span>
          </div>
          <div className="p-4">
            {mergeTask.status === 'done' ? (
              <MarkdownView text={mergeTask.output ?? ''} />
            ) : (
              <pre className="stream-cursor whitespace-pre-wrap font-sans text-xs text-zinc-300">{streams[mergeTask.id] ?? 'merging…'}</pre>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
