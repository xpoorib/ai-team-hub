'use client';

import { useEffect, useState } from 'react';
import { Save, ShieldCheck, Search as SearchIcon } from 'lucide-react';
import { api } from '@/lib/api';
import { Button, Card, Input, Label, Select, Toggle } from '@/components/ui';
import type { HubSettings } from '@/lib/types';

export default function SettingsPage() {
  const [settings, setSettings] = useState<HubSettings | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api.get<HubSettings>('/settings').then(setSettings).catch(() => {});
  }, []);

  if (!settings) return <div className="mx-auto max-w-6xl text-sm text-zinc-500">Loading…</div>;

  const save = async () => {
    await api.patch('/settings', {
      searchProvider: settings.searchProvider,
      tavilyKey: settings.tavilyKey,
      braveKey: settings.braveKey,
      privacy: settings.privacy,
      currency: settings.currency
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-zinc-50">Settings</h1>
        <div className="flex items-center gap-2">
          {saved && <span className="text-xs text-emerald-400">Saved ✓</span>}
          <Button variant="primary" onClick={save}>
            <Save className="h-3.5 w-3.5" /> Save
          </Button>
        </div>
      </div>

      <Card className="mt-5 p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-zinc-200">Privacy controls</h2>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <Toggle
            checked={settings.privacy.redactPii}
            onChange={(v) => setSettings({ ...settings, privacy: { ...settings.privacy, redactPii: v } })}
            label="Redact PII before sending"
            hint="Emails, phone numbers, card numbers and API keys are masked in every prompt"
          />
          <Toggle
            checked={settings.privacy.localOnly}
            onChange={(v) => setSettings({ ...settings, privacy: { ...settings.privacy, localOnly: v } })}
            label="Local-only mode"
            hint="Only local providers (Ollama, LM Studio, Mock) may be used"
          />
        </div>
      </Card>

      <Card className="mt-4 p-5">
        <div className="flex items-center gap-2">
          <SearchIcon className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-zinc-200">Web search</h2>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <div>
            <Label>Provider</Label>
            <Select value={settings.searchProvider} onChange={(e) => setSettings({ ...settings, searchProvider: e.target.value as HubSettings['searchProvider'] })} className="mt-1">
              <option value="none">Disabled</option>
              <option value="duckduckgo">DuckDuckGo (no key)</option>
              <option value="tavily">Tavily</option>
              <option value="brave">Brave Search</option>
            </Select>
          </div>
          <div>
            <Label>Tavily API key</Label>
            <Input type="password" value={settings.tavilyKey} onChange={(e) => setSettings({ ...settings, tavilyKey: e.target.value })} className="mt-1" placeholder="tvly-…" />
          </div>
          <div>
            <Label>Brave API key</Label>
            <Input type="password" value={settings.braveKey} onChange={(e) => setSettings({ ...settings, braveKey: e.target.value })} className="mt-1" placeholder="BSA…" />
          </div>
        </div>
        <p className="mt-2 text-[11px] text-zinc-600">DuckDuckGo works without any key. Keys are stored server-side only.</p>
      </Card>

      <Card className="mt-4 p-5">
        <h2 className="text-sm font-semibold text-zinc-200">About</h2>
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          AI Team Hub orchestrates multiple AI providers as one team: a Planner decomposes your prompt into subtasks, role agents execute them in parallel waves with
          retries and provider failover, a Reviewer verifies outputs, and a Writer synthesizes the final result. Provider API keys are encrypted at rest (AES-256-GCM).
          Set <code className="rounded bg-zinc-800 px-1">HUB_TOKEN</code> to require a bearer token on all API calls.
        </p>
      </Card>
    </div>
  );
}
