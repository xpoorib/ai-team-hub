'use client';

import { useEffect, useState } from 'react';
import { Plus, Server, RefreshCw, Trash2, Pencil, KeyRound, Wifi, WifiOff, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Input, Label, Modal, Select, Toggle, EmptyState, StatusPill } from '@/components/ui';
import type { Provider, ProviderPreset } from '@/lib/types';

interface ProviderFormState {
  id?: string;
  name: string;
  kind: Provider['kind'];
  baseUrl: string;
  apiKey: string;
  models: string;
  defaultModel: string;
  priority: number;
  enabled: boolean;
  local: boolean;
}

const emptyForm: ProviderFormState = { name: '', kind: 'openai', baseUrl: '', apiKey: '', models: '', defaultModel: '', priority: 100, enabled: true, local: false };

export default function ProvidersPage() {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [presets, setPresets] = useState<ProviderPreset[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ProviderFormState>(emptyForm);
  const [testing, setTesting] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = () => {
    api.get<Provider[]>('/providers').then(setProviders).catch(() => {});
  };

  useEffect(() => {
    load();
    api.get<{ presets: ProviderPreset[] }>('/meta').then((m) => setPresets(m.presets)).catch(() => {});
  }, []);

  const openCreate = (preset?: ProviderPreset) => {
    if (preset) {
      setForm({
        ...emptyForm,
        name: preset.label,
        kind: preset.kind,
        baseUrl: preset.baseUrl ?? '',
        models: preset.models.join(', '),
        defaultModel: preset.defaultModel ?? preset.models[0] ?? '',
        local: preset.local ?? false
      });
    } else {
      setForm(emptyForm);
    }
    setError('');
    setOpen(true);
  };

  const openEdit = (p: Provider) => {
    setForm({ id: p.id, name: p.name, kind: p.kind, baseUrl: p.baseUrl ?? '', apiKey: '', models: p.models.join(', '), defaultModel: p.defaultModel ?? '', priority: p.priority, enabled: p.enabled, local: p.local });
    setError('');
    setOpen(true);
  };

  const save = async () => {
    setError('');
    const body = {
      name: form.name.trim(),
      kind: form.kind,
      baseUrl: form.baseUrl.trim() || undefined,
      apiKey: form.apiKey.trim() ? form.apiKey.trim() : form.id ? undefined : undefined,
      models: form.models.split(',').map((m) => m.trim()).filter(Boolean),
      defaultModel: form.defaultModel.trim() || undefined,
      priority: form.priority,
      enabled: form.enabled,
      local: form.local
    };
    try {
      if (form.id) {
        await api.patch(`/providers/${form.id}`, body);
      } else {
        await api.post('/providers', body);
      }
      setOpen(false);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const test = async (id: string) => {
    setTesting(id);
    try {
      await api.post(`/providers/${id}/test`);
    } finally {
      setTesting(null);
      load();
    }
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this provider? Teams referencing it will fall back to other providers.')) return;
    await api.del(`/providers/${id}`);
    load();
  };

  const toggle = async (p: Provider) => {
    await api.patch(`/providers/${p.id}`, { enabled: !p.enabled });
    load();
  };

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-50">AI Providers</h1>
          <p className="text-sm text-zinc-500">Connect ChatGPT, Claude, Gemini, Groq, local models or any OpenAI-compatible API.</p>
        </div>
        <Button variant="primary" onClick={() => openCreate()}>
          <Plus className="h-3.5 w-3.5" /> Add provider
        </Button>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {presets
          .filter((p) => p.id !== 'custom' && p.id !== 'web-session')
          .map((preset) => (
            <button
              key={preset.id}
              onClick={() => openCreate(preset)}
              title={preset.description}
              className="rounded-full border border-hub-border bg-hub-panel px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-indigo-500/60 hover:text-indigo-300"
            >
              <Plus className="mr-1 inline h-3 w-3" />
              {preset.label}
            </button>
          ))}
      </div>

      {providers.length === 0 ? (
        <div className="mt-6">
          <EmptyState icon={<Server className="h-8 w-8" />} title="No providers yet" hint="Add an API key above, or use the built-in Mock provider to explore the whole workflow for free." />
        </div>
      ) : (
        <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {providers.map((p) => (
            <Card key={p.id} className={`p-4 ${p.enabled ? '' : 'opacity-60'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  {p.status ? p.status.ok ? <Wifi className="h-4 w-4 text-emerald-400" /> : <WifiOff className="h-4 w-4 text-rose-400" /> : <Server className="h-4 w-4 text-zinc-500" />}
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium text-zinc-100">{p.name}</span>
                      <CategoryBadge provider={p} />
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {p.kind} · priority {p.priority}
                      {p.local ? ' · local' : ''}
                      {p.oauthConfigured ? ' · oauth' : ''}
                      {p.expired ? ' · expired' : ''}
                    </div>
                  </div>
                </div>
                <StatusPill status={p.enabled ? 'done' : 'skipped'} dotOnly />
              </div>

              <div className="mt-2.5 space-y-1 text-xs text-zinc-400">
                <div className="flex items-center gap-1.5">
                  <KeyRound className="h-3 w-3 text-zinc-600" />
                  {p.hasKey ? p.keyPreview ?? 'credentials configured' : p.baseUrl ? 'no key (custom headers / local)' : 'no key'}
                  {p.headerNames && p.headerNames.length > 0 && (
                    <span className="truncate text-zinc-600">· headers: {p.headerNames.join(', ')}</span>
                  )}
                </div>
                {p.expired && (
                  <div className="text-amber-400">Session expired — refresh the connection.</div>
                )}
                <div className="truncate text-zinc-500">{p.defaultModel ? `${p.defaultModel} · ${p.models.length} models` : p.models.length ? `${p.models.length} models` : p.baseUrl ?? ''}</div>
                {p.status && (
                  <div className={`truncate ${p.status.ok ? 'text-emerald-400/80' : 'text-rose-400/80'}`}>
                    {p.status.ok ? '✓' : '✕'} {p.status.message}
                    {p.status.latencyMs ? ` (${p.status.latencyMs}ms)` : ''}
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center gap-1.5">
                <Button size="sm" variant="subtle" onClick={() => test(p.id)} disabled={testing === p.id}>
                  {testing === p.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Test
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openEdit(p)}>
                  <Pencil className="h-3 w-3" /> Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => toggle(p)}>
                  {p.enabled ? 'Disable' : 'Enable'}
                </Button>
                <Button size="sm" variant="ghost" className="ml-auto text-rose-400 hover:text-rose-300" onClick={() => remove(p.id)}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={form.id ? 'Edit provider' : 'Add provider'} wide>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <div>
              <Label>Kind</Label>
              <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Provider['kind'] })} className="mt-1">
                <option value="openai">OpenAI-compatible (OpenAI, Groq, Perplexity, OpenRouter…)</option>
                <option value="anthropic">Anthropic</option>
                <option value="gemini">Google Gemini</option>
                <option value="mock">Mock (built-in)</option>
                <option value="custom">Custom OpenAI-compatible endpoint</option>
                <option value="web-session">Web session connector (experimental)</option>
              </Select>
            </div>
            <div>
              <Label>Name</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="My OpenAI" className="mt-1" />
            </div>
            <div>
              <Label>Base URL</Label>
              <Input value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://api.openai.com/v1" className="mt-1" />
            </div>
            <div>
              <Label>API key {form.id && '(leave empty to keep)'}</Label>
              <Input type="password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} placeholder="sk-…" className="mt-1" />
            </div>
          </div>
          <div className="space-y-3">
            <div>
              <Label>Models (comma separated)</Label>
              <Input value={form.models} onChange={(e) => setForm({ ...form, models: e.target.value })} placeholder="gpt-4o, gpt-4o-mini" className="mt-1" />
            </div>
            <div>
              <Label>Default model</Label>
              <Input value={form.defaultModel} onChange={(e) => setForm({ ...form, defaultModel: e.target.value })} placeholder="gpt-4o" className="mt-1" />
            </div>
            <div className="flex gap-3">
              <div className="flex-1">
                <Label>Priority</Label>
                <Input type="number" value={form.priority} onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })} className="mt-1" />
              </div>
            </div>
            <Toggle checked={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} label="Enabled" hint="Participates in runs and failover" />
            <Toggle checked={form.local} onChange={(v) => setForm({ ...form, local: v })} label="Local provider" hint="Runs on this machine (usable in local-only privacy mode)" />
          </div>
        </div>
        {error && <p className="mt-3 text-xs text-rose-400">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            <CheckCircle2 className="h-3.5 w-3.5" /> Save provider
          </Button>
        </div>
      </Modal>

      {providers.some((p) => p.status && !p.status.ok) && (
        <p className="mt-6 flex items-center gap-2 text-xs text-zinc-500">
          <XCircle className="h-3.5 w-3.5 text-rose-400" /> Providers with failing tests are skipped automatically during runs (failover).
        </p>
      )}
    </div>
  );
}

function CategoryBadge({ provider }: { provider: Provider }) {
  const kind = provider.kind as string;
  if (kind === 'mock') {
    return <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-400">mock · demo</span>;
  }
  if (provider.local) {
    return <span className="rounded-full bg-emerald-950 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-emerald-400">local</span>;
  }
  if (kind === 'web-session') {
    return <span
      title="Browser-session connector: uses your logged-in session through the official extension/user-session bridge — never bypasses CAPTCHA, paywalls or access controls."
      className="cursor-help rounded-full bg-sky-950 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-sky-400"
    >
      web-session
    </span>;
  }
  if (provider.oauthConfigured) {
    return <span className="rounded-full bg-violet-950 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-violet-400">oauth</span>;
  }
  if (provider.expired) {
    return <span className="rounded-full bg-amber-950 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-400">expired</span>;
  }
  return <span className="rounded-full bg-indigo-950 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-indigo-400">api</span>;
}
