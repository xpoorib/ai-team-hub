'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { GitCompareArrows, Play, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Input, Label, Select, Textarea } from '@/components/ui';
import type { Provider, Run } from '@/lib/types';

interface Target {
  providerId: string;
  model: string;
}

export default function ComparePage() {
  const router = useRouter();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [prompt, setPrompt] = useState('');
  const [mergeProvider, setMergeProvider] = useState('');
  const [mergeModel, setMergeModel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<Provider[]>('/providers').then((ps) => {
      const enabled = ps.filter((p) => p.enabled && p.models.length > 0);
      setProviders(enabled);
      if (enabled.length >= 1) {
        const a = { providerId: enabled[0].id, model: enabled[0].defaultModel ?? enabled[0].models[0] };
        const rest = enabled.slice(1, 3);
        setTargets([a, ...rest.map((p) => ({ providerId: p.id, model: p.defaultModel ?? p.models[0] }))]);
        if (enabled[0]) {
          setMergeProvider(enabled[0].id);
          setMergeModel(enabled[0].defaultModel ?? enabled[0].models[0]);
        }
      }
    }).catch(() => {});
  }, []);

  const updateTarget = (i: number, patch: Partial<Target>) => {
    setTargets(targets.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  };

  const submit = async () => {
    if (!prompt.trim() || targets.length < 2) {
      setError('Write a prompt and pick at least two provider/model pairs.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const run = await api.post<Run>('/runs', {
        kind: 'compare',
        title: `Compare: ${prompt.trim().slice(0, 60)}`,
        prompt: prompt.trim(),
        mode: 'parallel',
        options: {
          targets,
          mergeWith: mergeProvider && mergeModel ? { providerId: mergeProvider, model: mergeModel } : undefined
        }
      });
      router.push(`/runs/${run.id}`);
    } catch (e) {
      setError((e as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-xl font-semibold text-zinc-50">Compare AIs side by side</h1>
      <p className="text-sm text-zinc-500">Send the same prompt to several providers in parallel, vote on the best answer, optionally merge them.</p>

      <Card className="mt-5 p-5">
        <div className="space-y-3">
          {targets.map((t, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-6 text-center text-xs text-zinc-500">{i + 1}</span>
              <Select
                value={t.providerId}
                onChange={(e) => {
                  const p = providers.find((x) => x.id === e.target.value);
                  updateTarget(i, { providerId: e.target.value, model: p?.defaultModel ?? p?.models[0] ?? '' });
                }}
                className="flex-1"
              >
                <option value="">— provider —</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Select value={t.model} onChange={(e) => updateTarget(i, { model: e.target.value })} className="flex-1" disabled={!t.providerId}>
                <option value="">— model —</option>
                {(providers.find((p) => p.id === t.providerId)?.models ?? []).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
              <button onClick={() => setTargets(targets.filter((_, idx) => idx !== i))} className="text-zinc-600 hover:text-rose-400">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <Button size="sm" variant="subtle" onClick={() => setTargets([...targets, { providerId: '', model: '' }])}>
            <Plus className="h-3 w-3" /> Add row
          </Button>
        </div>

        <div className="mt-4">
          <Label>Prompt</Label>
          <Textarea rows={5} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Ask the same question to every selected AI…" className="mt-1" />
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div>
            <Label>Optional: merge answers with</Label>
            <div className="mt-1 flex gap-2">
              <Select value={mergeProvider} onChange={(e) => setMergeProvider(e.target.value)} className="flex-1">
                <option value="">No merge</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Select value={mergeModel} onChange={(e) => setMergeModel(e.target.value)} className="flex-1" disabled={!mergeProvider}>
                <option value="">— model —</option>
                {(providers.find((p) => p.id === mergeProvider)?.models ?? []).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>

        {error && <p className="mt-3 text-xs text-rose-400">{error}</p>}
        <div className="mt-5 flex justify-end">
          <Button variant="primary" onClick={submit} disabled={submitting}>
            <Play className="h-3.5 w-3.5" /> {submitting ? 'Starting…' : 'Run comparison'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
