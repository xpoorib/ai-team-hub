'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Users, Sparkles, ChevronRight, Cpu, Activity } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtCost, fmtDate, fmtTokens } from '@/lib/client';
import { Card, EmptyState, RoleBadge, Spinner, StatusPill } from '@/components/ui';
import { ROLES_CLIENT } from '@/lib/roles';
import type { Run, Team, Task } from '@/lib/types';

interface AgentStats {
  teamId: string;
  teamName: string;
  agents: Array<{
    id: string;
    name: string;
    role: string;
    spawned: boolean;
    providerId?: string;
    model?: string;
    tasks: number;
    done: number;
    cost: number;
    tokens: number;
  }>;
}

export default function WorkforcePage() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [stats, setStats] = useState<AgentStats[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.get<Team[]>('/teams'), api.get<Run[]>('/runs?limit=50')])
      .then(async ([t, r]) => {
        setTeams(t);
        setRuns(r);
        // aggregate per-agent stats from recent run tasks
        const byAgent = new Map<string, AgentStats['agents'][number]>();
        for (const run of r.slice(0, 30)) {
          if (run.kind !== 'team') continue;
          try {
            const detail = await api.get<{ tasks: Task[] }>(`/runs/${run.id}`);
            for (const task of detail.tasks) {
              if (!task.agentId) continue;
              const key = task.agentId;
              let entry = byAgent.get(key);
              if (!entry) {
                entry = {
                  id: key,
                  name: task.agentName ?? key,
                  role: task.role,
                  spawned: false,
                  tasks: 0,
                  done: 0,
                  cost: 0,
                  tokens: 0
                };
                byAgent.set(key, entry);
              }
              entry.tasks++;
              if (task.status === 'done') entry.done++;
              entry.cost += task.cost ?? 0;
              entry.tokens += (task.usage?.inputTokens ?? 0) + (task.usage?.outputTokens ?? 0);
            }
          } catch {
            /* run may be gone */
          }
        }
        const grouped: AgentStats[] = t.map((team) => ({
          teamId: team.id,
          teamName: team.name,
          agents: team.agents.map((a) => ({
            id: a.id,
            name: a.name,
            role: a.role,
            spawned: Boolean((a as { spawned?: boolean }).spawned),
            providerId: a.providerId,
            model: a.model,
            tasks: byAgent.get(a.id)?.tasks ?? 0,
            done: byAgent.get(a.id)?.done ?? 0,
            cost: byAgent.get(a.id)?.cost ?? 0,
            tokens: byAgent.get(a.id)?.tokens ?? 0
          }))
        }));
        setStats(grouped);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const totalAgents = teams.reduce((n, t) => n + t.agents.length, 0);
  const activeRuns = runs.filter((r) => ['queued', 'planning', 'running', 'paused'].includes(r.status)).length;

  if (loading) return <div className="flex items-center gap-2 text-sm text-zinc-500"><Spinner /> Loading workforce…</div>;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-50">AI Workforce</h1>
          <p className="text-sm text-zinc-500">Your specialists across all teams — including dynamically spawned agents.</p>
        </div>
        <div className="flex gap-2 text-xs">
          <span className="rounded-lg border border-hub-border bg-hub-panel px-3 py-1.5 text-zinc-400">
            <Users className="mr-1.5 inline h-3.5 w-3.5" /> {totalAgents} agents
          </span>
          <span className="rounded-lg border border-hub-border bg-hub-panel px-3 py-1.5 text-zinc-400">
            <Activity className="mr-1.5 inline h-3.5 w-3.5" /> {activeRuns} active runs
          </span>
        </div>
      </div>

      {stats.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<Users className="h-8 w-8" />}
            title="No teams yet"
            hint="Create a team to staff your first AI workforce."
            action={<Link href="/teams" className="text-sm text-indigo-400 hover:text-indigo-300">Create a team →</Link>}
          />
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          {stats.map((group) => (
            <Card key={group.teamId} className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-hub-border px-4 py-3">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-indigo-400" />
                  <span className="text-sm font-semibold text-zinc-100">{group.teamName}</span>
                  <span className="text-xs text-zinc-500">{group.agents.length} agents</span>
                </div>
                <Link href={`/teams/${group.teamId}`} className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300">
                  Manage <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="divide-y divide-hub-border">
                {group.agents.map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-zinc-900/40">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-zinc-200">{a.name}</span>
                        <RoleBadge role={a.role} />
                        {a.spawned && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-violet-800/60 bg-violet-950/60 px-2 py-0.5 text-[10px] font-medium text-violet-300">
                            <Sparkles className="h-3 w-3" /> spawned
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500">
                        {ROLES_CLIENT[a.role as keyof typeof ROLES_CLIENT]?.label ?? a.role}
                        {a.model ? ` · ${a.model}` : a.providerId ? ' · auto model' : ' · default routing'}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-xs tabular-nums text-zinc-400">
                      <span title="Tasks completed">{a.done}/{a.tasks} tasks</span>
                      <span title="Tokens used">{fmtTokens(a.tokens)} tok</span>
                      <span title="Cost" className="w-16 text-right">{fmtCost(a.cost)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* live activity strip */}
      {activeRuns > 0 && (
        <Card className="mt-5 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-zinc-200">
            <Activity className="h-4 w-4 text-amber-400" /> Live activity
          </div>
          <div className="mt-3 space-y-2">
            {runs.filter((r) => ['queued', 'planning', 'running', 'paused'].includes(r.status)).slice(0, 6).map((r) => (
              <Link key={r.id} href={`/runs/${r.id}`} className="flex items-center gap-3 rounded-lg border border-hub-border px-3 py-2 hover:border-zinc-600">
                <StatusPill status={r.status} />
                <span className="min-w-0 flex-1 truncate text-sm text-zinc-300">{r.title ?? r.prompt}</span>
                <span className="text-xs text-zinc-500">{fmtDate(r.createdAt)}</span>
              </Link>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
