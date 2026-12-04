'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Plus, Save, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Input, Label, Select, Textarea, RoleBadge } from '@/components/ui';
import { ROLES_CLIENT } from '@/lib/roles';
import type { AgentRole, Provider, Team } from '@/lib/types';

interface AgentDraft {
  role: AgentRole;
  name: string;
  providerId: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  tools: string[];
}

export default function TeamEditorPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [team, setTeam] = useState<Team | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<'sequential' | 'parallel'>('parallel');
  const [agents, setAgents] = useState<AgentDraft[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const id = params.id;
    api.get<Team>(`/teams/${id}`).then((t) => {
      setTeam(t);
      setName(t.name);
      setDescription(t.description ?? '');
      setMode(t.mode);
      setAgents(
        t.agents.map((a) => ({
          role: a.role,
          name: a.name,
          providerId: a.providerId ?? '',
          model: a.model ?? '',
          systemPrompt: a.systemPrompt ?? '',
          temperature: a.temperature,
          tools: a.tools
        }))
      );
    });
    api.get<Provider[]>('/providers').then(setProviders).catch(() => {});
  }, [params.id]);

  const addAgent = () => {
    const used = new Set(agents.map((a) => a.role));
    const nextRole = (Object.keys(ROLES_CLIENT) as AgentRole[]).find((r) => !used.has(r)) ?? 'researcher';
    setAgents([
      ...agents,
      { role: nextRole, name: ROLES_CLIENT[nextRole].label, providerId: '', model: '', systemPrompt: '', temperature: 0.4, tools: ROLES_CLIENT[nextRole].defaultTools }
    ]);
  };

  const updateAgent = (i: number, patch: Partial<AgentDraft>) => {
    setAgents(agents.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));
    setSaved(false);
  };

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= agents.length) return;
    const next = [...agents];
    [next[i], next[j]] = [next[j], next[i]];
    setAgents(next);
  };

  const save = async () => {
    await api.patch(`/teams/${params.id}`, {
      name,
      description,
      mode,
      agents: agents.map((a, i) => ({
        role: a.role,
        name: a.name || ROLES_CLIENT[a.role].label,
        providerId: a.providerId || undefined,
        model: a.model || undefined,
        systemPrompt: a.systemPrompt || undefined,
        temperature: a.temperature,
        tools: a.tools
      }))
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const deleteTeam = async () => {
    if (!confirm('Delete this team?')) return;
    await api.del(`/teams/${params.id}`);
    router.push('/teams');
  };

  if (!team) return <div className="mx-auto max-w-6xl text-sm text-zinc-500">Loading…</div>;

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Input value={name} onChange={(e) => setName(e.target.value)} className="!border-transparent !bg-transparent !px-0 text-xl font-semibold !text-zinc-50" />
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Team description…" className="!border-transparent !bg-transparent !px-0 text-sm !text-zinc-500" />
        </div>
        <div className="flex items-center gap-2">
          {saved && <span className="text-xs text-emerald-400">Saved ✓</span>}
          <Button variant="primary" onClick={save}>
            <Save className="h-3.5 w-3.5" /> Save team
          </Button>
          <Button variant="danger" onClick={deleteTeam}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <Card className="mt-4 flex flex-wrap items-center gap-4 p-4">
        <div className="flex items-center gap-2">
          <Label>Execution mode</Label>
          <Select value={mode} onChange={(e) => setMode(e.target.value as 'sequential' | 'parallel')} className="!w-auto">
            <option value="parallel">Parallel (waves, concurrent agents)</option>
            <option value="sequential">Sequential (one agent at a time)</option>
          </Select>
        </div>
        <div className="flex flex-wrap gap-1">
          {agents.map((a, i) => (
            <RoleBadge key={i} role={a.role} />
          ))}
        </div>
      </Card>

      <div className="mt-4 space-y-3">
        {agents.map((a, i) => {
          const provider = providers.find((p) => p.id === a.providerId);
          return (
            <Card key={i} className="p-4">
              <div className="flex flex-wrap items-start gap-3">
                <div className="flex flex-col gap-1">
                  <button onClick={() => move(i, -1)} className="rounded p-0.5 text-zinc-600 hover:text-zinc-300">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => move(i, 1)} className="rounded p-0.5 text-zinc-600 hover:text-zinc-300">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid flex-1 gap-3 md:grid-cols-4">
                  <div>
                    <Label>Role</Label>
                    <Select
                      value={a.role}
                      onChange={(e) => {
                        const role = e.target.value as AgentRole;
                        updateAgent(i, { role, name: a.name || ROLES_CLIENT[role].label, tools: ROLES_CLIENT[role].defaultTools });
                      }}
                      className="mt-1"
                    >
                      {Object.entries(ROLES_CLIENT).map(([r, meta]) => (
                        <option key={r} value={r}>
                          {meta.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Agent name</Label>
                    <Input value={a.name} onChange={(e) => updateAgent(i, { name: e.target.value })} className="mt-1" />
                  </div>
                  <div>
                    <Label>Provider</Label>
                    <Select value={a.providerId} onChange={(e) => updateAgent(i, { providerId: e.target.value, model: '' })} className="mt-1">
                      <option value="">Auto (failover chain)</option>
                      {providers.filter((p) => p.enabled).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Model</Label>
                    <Select value={a.model} onChange={(e) => updateAgent(i, { model: e.target.value })} className="mt-1" disabled={!provider}>
                      <option value="">{provider ? `Default (${provider.defaultModel ?? 'first'})` : 'Provider default'}</option>
                      {(provider?.models ?? []).map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <button onClick={() => setAgents(agents.filter((_, idx) => idx !== i))} className="text-zinc-600 hover:text-rose-400">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto]">
                <Textarea
                  rows={2}
                  value={a.systemPrompt}
                  onChange={(e) => updateAgent(i, { systemPrompt: e.target.value })}
                  placeholder={`System prompt (default: ${ROLES_CLIENT[a.role].defaultPrompt.slice(0, 90)}…)`}
                  className="text-xs"
                />
                <div className="flex flex-col justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Label>Temp</Label>
                    <input type="range" min={0} max={1.5} step={0.1} value={a.temperature} onChange={(e) => updateAgent(i, { temperature: Number(e.target.value) })} className="w-24 accent-indigo-500" />
                    <span className="w-8 text-xs tabular-nums text-zinc-400">{a.temperature.toFixed(1)}</span>
                  </div>
                  <div className="flex gap-3 text-xs">
                    <label className="flex cursor-pointer items-center gap-1.5 text-zinc-400">
                      <input type="checkbox" checked={a.tools.includes('web_search')} onChange={(e) => updateAgent(i, { tools: e.target.checked ? [...a.tools, 'web_search'] : a.tools.filter((t) => t !== 'web_search') })} className="accent-indigo-500" />
                      web_search
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5 text-zinc-400">
                      <input type="checkbox" checked={a.tools.includes('memory_search')} onChange={(e) => updateAgent(i, { tools: e.target.checked ? [...a.tools, 'memory_search'] : a.tools.filter((t) => t !== 'memory_search') })} className="accent-indigo-500" />
                      memory
                    </label>
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="mt-4 flex gap-2">
        <Button onClick={addAgent}>
          <Plus className="h-3.5 w-3.5" /> Add agent
        </Button>
        <span className="self-center text-xs text-zinc-500">Roles without an explicit provider use the automatic failover chain.</span>
      </div>
    </div>
  );
}
