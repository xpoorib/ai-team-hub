'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Users, Trash2, ArrowRight } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Input, Label, Modal, RoleBadge, EmptyState } from '@/components/ui';
import type { Team } from '@/lib/types';

export default function TeamsPage() {
  const router = useRouter();
  const [teams, setTeams] = useState<Team[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    api.get<Team[]>('/teams').then(setTeams).catch(() => {});
  }, []);

  const create = async () => {
    if (!name.trim()) return;
    const team = await api.post<Team>('/teams', { name: name.trim(), description: description.trim() || undefined });
    setOpen(false);
    setName('');
    setDescription('');
    router.push(`/teams/${team.id}`);
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this team?')) return;
    await api.del(`/teams/${id}`);
    setTeams((t) => t.filter((x) => x.id !== id));
  };

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-zinc-50">AI Teams</h1>
          <p className="text-sm text-zinc-500">A team is a set of role agents (Planner, Researcher, Coder…) that work one prompt together.</p>
        </div>
        <Button variant="primary" onClick={() => setOpen(true)}>
          <Plus className="h-3.5 w-3.5" /> New team
        </Button>
      </div>

      {teams.length === 0 ? (
        <div className="mt-6">
          <EmptyState icon={<Users className="h-8 w-8" />} title="No teams yet" hint="Create a team, then add role agents and assign a provider/model to each." />
        </div>
      ) : (
        <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {teams.map((t) => (
            <Card key={t.id} className="group p-4 transition-colors hover:border-indigo-500/40">
              <div className="flex items-start justify-between">
                <Link href={`/teams/${t.id}`} className="text-sm font-medium text-zinc-100 hover:text-indigo-300">
                  {t.name}
                </Link>
                <button onClick={() => remove(t.id)} className="text-zinc-600 opacity-0 transition-opacity hover:text-rose-400 group-hover:opacity-100">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 line-clamp-2 min-h-[2rem] text-xs text-zinc-500">{t.description ?? ''}</p>
              <div className="mt-2 flex flex-wrap gap-1">
                {t.agents.map((a) => (
                  <RoleBadge key={a.id} role={a.role} />
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-xs text-zinc-500">
                  {t.agents.length} agents · {t.mode}
                </span>
                <Link href={`/teams/${t.id}`} className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300">
                  Edit <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Create team">
        <div className="space-y-3">
          <div>
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Research & Report Squad" className="mt-1" autoFocus />
          </div>
          <div>
            <Label>Description</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is this team for?" className="mt-1" />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={create} disabled={!name.trim()}>
            Create & configure agents
          </Button>
        </div>
      </Modal>
    </div>
  );
}
