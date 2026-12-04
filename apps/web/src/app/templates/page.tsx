'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Blocks, Plus, Trash2, Pencil, Play } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Input, Label, Modal, Textarea, EmptyState } from '@/components/ui';
import type { Template } from '@/lib/types';

interface Draft {
  id?: string;
  name: string;
  description: string;
  body: string;
}

const empty: Draft = { name: '', description: '', body: '' };

export default function TemplatesPage() {
  const router = useRouter();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = () => api.get<Template[]>('/templates').then(setTemplates).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    if (!draft?.name.trim() || !draft.body.trim()) return;
    if (draft.id) {
      await api.patch(`/templates/${draft.id}`, { name: draft.name, description: draft.description, body: draft.body });
    } else {
      await api.post('/templates', { name: draft.name, description: draft.description || undefined, body: draft.body });
    }
    setDraft(null);
    load();
  };

  const remove = async (id: string) => {
    if (!confirm('Delete template?')) return;
    await api.del(`/templates/${id}`);
    load();
  };

  const vars = (body: string) => Array.from(body.matchAll(/\{\{(\w+)\}\}/g)).map((m) => `{{${m[1]}}}`);
  const uniqueVars = (body: string) => [...new Set(vars(body))];

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-zinc-50">Prompt templates</h1>
          <p className="text-sm text-zinc-500">Reusable team prompts. Use <code className="rounded bg-zinc-800 px-1 text-xs">{'{{variable}}'}</code> placeholders and fill them per run.</p>
        </div>
        <Button variant="primary" onClick={() => setDraft(empty)}>
          <Plus className="h-3.5 w-3.5" /> New template
        </Button>
      </div>

      {templates.length === 0 ? (
        <div className="mt-6">
          <EmptyState icon={<Blocks className="h-8 w-8" />} title="No templates" hint="Run `npm run seed` to load the three example workflows." />
        </div>
      ) : (
        <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <Card key={t.id} className="group flex flex-col p-4">
              <div className="flex items-start justify-between">
                <h3 className="text-sm font-medium text-zinc-100">{t.name}</h3>
                <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                  <button onClick={() => setDraft({ id: t.id, name: t.name, description: t.description ?? '', body: t.body })} className="text-zinc-500 hover:text-zinc-200">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => remove(t.id)} className="text-zinc-500 hover:text-rose-400">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <p className="mt-1 line-clamp-1 text-xs text-zinc-500">{t.description}</p>
              <pre className="mt-2 flex-1 overflow-hidden rounded-lg border border-hub-border bg-zinc-950/60 p-2.5 text-[11px] leading-snug text-zinc-400" style={{ whiteSpace: 'pre-wrap' }}>
                {t.body.slice(0, 200)}
                {t.body.length > 200 ? '…' : ''}
              </pre>
              <div className="mt-3 flex items-center justify-between">
                <div className="flex flex-wrap gap-1">
                  {uniqueVars(t.body).map((v) => (
                    <span key={v} className="rounded bg-violet-500/10 px-1.5 py-0.5 text-[10px] text-violet-300">{v}</span>
                  ))}
                </div>
                <Button size="sm" variant="ghost" onClick={() => router.push('/new')}>
                  <Play className="h-3 w-3" /> Use
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={draft !== null} onClose={() => setDraft(null)} title={draft?.id ? 'Edit template' : 'New template'} wide>
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label>Name</Label>
              <Input value={draft?.name ?? ''} onChange={(e) => setDraft(draft ? { ...draft, name: e.target.value } : null)} className="mt-1" />
            </div>
            <div>
              <Label>Description</Label>
              <Input value={draft?.description ?? ''} onChange={(e) => setDraft(draft ? { ...draft, description: e.target.value } : null)} className="mt-1" />
            </div>
          </div>
          <div>
            <Label>Body — use {'{{variables}}'}</Label>
            <Textarea rows={10} value={draft?.body ?? ''} onChange={(e) => setDraft(draft ? { ...draft, body: e.target.value } : null)} className="mt-1 font-mono text-xs" />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDraft(null)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            Save template
          </Button>
        </div>
      </Modal>
    </div>
  );
}
