'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Play, Paperclip, X, Plus, Sparkles } from 'lucide-react';
import { api, fileUrl } from '@/lib/api';
import { Button, Card, Input, Label, Select, Textarea, Toggle } from '@/components/ui';
import type { Project, Run, Team, Template, FileRecord } from '@/lib/types';

export default function NewRunPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);

  const [projectId, setProjectId] = useState('');
  const [jury, setJury] = useState(false);
  const [teamId, setTeamId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'parallel' | 'sequential'>('parallel');
  const [webSearch, setWebSearch] = useState(false);
  const [review, setReview] = useState(true);
  const [saveMemory, setSaveMemory] = useState(true);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    api.get<Project[]>('/projects').then((p) => {
      setProjects(p);
      if (p.length) setProjectId(p[0].id);
    }).catch(() => {});
    api.get<Team[]>('/teams').then((t) => {
      setTeams(t);
      if (t.length) setTeamId(t[0].id);
    }).catch(() => {});
    api.get<Template[]>('/templates').then(setTemplates).catch(() => {});
  }, []);

  useEffect(() => {
    if (projectId) api.get<FileRecord[]>(`/files?projectId=${projectId}`).then(setFiles).catch(() => {});
    else setFiles([]);
  }, [projectId]);

  const applyTemplate = (id: string) => {
    const t = templates.find((x) => x.id === id);
    if (t) {
      setPrompt(t.body);
      if (t.name.includes('Research')) setWebSearch(true);
    }
  };

  const createProject = async () => {
    if (!newProjectName.trim()) return;
    const p = await api.post<Project>('/projects', { name: newProjectName.trim() });
    setProjects((prev) => [...prev, p]);
    setProjectId(p.id);
    setNewProjectName('');
  };

  const upload = async (list: FileList | null) => {
    if (!list?.length || !projectId) return;
    setUploading(true);
    try {
      for (const file of Array.from(list)) {
        const rec = await api.upload<FileRecord>('/files', file, { projectId });
        setFiles((prev) => [rec, ...prev]);
        setSelectedFiles((prev) => [...prev, rec.id]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (!teamId || !prompt.trim()) {
      setError('Pick a team and write a prompt.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const run = await api.post<Run>('/runs', {
        projectId: projectId || undefined,
        teamId,
        prompt: prompt.trim(),
        mode,
        title: prompt.trim().slice(0, 80),
        options: { webSearch, review, jury, saveMemory, fileIds: selectedFiles }
      });
      router.push(`/runs/${run.id}`);
    } catch (e) {
      setError((e as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-xl font-semibold text-zinc-50">New team run</h1>
      <p className="text-sm text-zinc-500">One prompt → the orchestrator plans subtasks and assigns them across your AI team.</p>

      <Card className="mt-5 p-5">
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <Label>Project (shared memory)</Label>
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="mt-1">
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <div className="mt-2 flex gap-1.5">
              <Input value={newProjectName} onChange={(e) => setNewProjectName(e.target.value)} placeholder="New project…" className="text-xs" />
              <Button size="sm" variant="subtle" onClick={createProject}>
                <Plus className="h-3 w-3" />
              </Button>
            </div>
          </div>
          <div>
            <Label>Team</Label>
            <Select value={teamId} onChange={(e) => setTeamId(e.target.value)} className="mt-1">
              {teams.length === 0 && <option value="">— no teams (create one first) —</option>}
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.agents.length} agents)
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>Template</Label>
            <Select onChange={(e) => applyTemplate(e.target.value)} className="mt-1" value="">
              <option value="">— start from a template —</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="mt-4">
          <Label>Prompt</Label>
          <Textarea
            rows={7}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. Research the current landscape of on-device AI inference and write a recommendation report for our roadmap."
            className="mt-1"
          />
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div>
            <Label>Execution</Label>
            <div className="mt-1 flex gap-2">
              {(['parallel', 'sequential'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs capitalize transition-colors ${mode === m ? 'border-indigo-500/70 bg-indigo-500/10 text-indigo-300' : 'border-hub-border text-zinc-400 hover:border-zinc-600'}`}
                >
                  {m === 'parallel' ? 'Parallel waves' : 'Sequential chain'}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Toggle checked={webSearch} onChange={setWebSearch} label="Web search" hint="Researcher/Fact-Checker may search the web" />
            <Toggle checked={saveMemory} onChange={setSaveMemory} label="Save result to project memory" hint="Future runs in this project can reuse context" />
          </div>
        </div>

        <div className="mt-4">
          <Label>Files</Label>
          <label className="mt-1 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-hub-border px-4 py-4 text-xs text-zinc-400 hover:border-indigo-500/50 hover:text-indigo-300">
            {uploading ? 'Uploading…' : (
              <>
                <Paperclip className="h-3.5 w-3.5" /> Attach files (text, code, CSV, markdown…)
              </>
            )}
            <input type="file" multiple className="hidden" onChange={(e) => upload(e.target.files)} disabled={!projectId || uploading} />
          </label>
          {!projectId && <p className="mt-1 text-[11px] text-zinc-600">Pick a project first — files belong to projects.</p>}
          {files.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {files.map((f) => {
                const on = selectedFiles.includes(f.id);
                return (
                  <button
                    key={f.id}
                    onClick={() => setSelectedFiles(on ? selectedFiles.filter((x) => x !== f.id) : [...selectedFiles, f.id])}
                    className={`inline-flex max-w-[240px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${on ? 'border-indigo-500/60 bg-indigo-500/10 text-indigo-300' : 'border-hub-border text-zinc-400 hover:border-zinc-600'}`}
                    title={f.name}
                  >
                    <Paperclip className="h-3 w-3 shrink-0" />
                    <span className="truncate">{f.name}</span>
                    {on && <X className="h-3 w-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-4">
          <Toggle
            checked={jury}
            onChange={setJury}
            label="AI Jury review (pre-delivery)"
            hint="Six independent reviewers + judge assess the deliverable before release — critical issues block the run and trigger automatic revision."
          />
        </div>

        {error && <p className="mt-3 text-xs text-rose-400">{error}</p>}

        <div className="mt-5 flex items-center justify-between">
          <p className="flex items-center gap-1.5 text-[11px] text-zinc-600">
            <Sparkles className="h-3 w-3" /> No API keys? The built-in Mock provider simulates the whole team.
          </p>
          <Button variant="primary" onClick={submit} disabled={submitting || !teamId || !prompt.trim()}>
            <Play className="h-3.5 w-3.5" /> {submitting ? 'Starting…' : 'Run team'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
