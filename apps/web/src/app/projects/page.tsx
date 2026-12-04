'use client';

import { useEffect, useState } from 'react';
import { NotebookPen, Plus, Trash2, Search, FileText } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/client';
import { Button, Card, Input, Label, Textarea, EmptyState } from '@/components/ui';
import type { Project, MemoryEntry, FileRecord } from '@/lib/types';

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [memory, setMemory] = useState<MemoryEntry[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [query, setQuery] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newProjectName, setNewProjectName] = useState('');

  const loadProjects = () => api.get<Project[]>('/projects').then(setProjects).catch(() => {});

  useEffect(() => {
    loadProjects();
  }, []);

  useEffect(() => {
    if (!activeId) return;
    api.get<MemoryEntry[]>(`/projects/${activeId}/memory`).then(setMemory).catch(() => {});
    api.get<FileRecord[]>(`/files?projectId=${activeId}`).then(setFiles).catch(() => {});
  }, [activeId]);

  const createProject = async () => {
    if (!newProjectName.trim()) return;
    const p = await api.post<Project>('/projects', { name: newProjectName.trim() });
    setNewProjectName('');
    loadProjects();
    setActiveId(p.id);
  };

  const addMemory = async () => {
    if (!activeId || !newContent.trim()) return;
    await api.post(`/projects/${activeId}/memory`, { title: newTitle.trim() || undefined, content: newContent.trim(), kind: 'note' });
    setNewTitle('');
    setNewContent('');
    api.get<MemoryEntry[]>(`/projects/${activeId}/memory`).then(setMemory);
  };

  const deleteMemory = async (mid: string) => {
    await api.del(`/projects/${activeId}/memory/${mid}`);
    setMemory((m) => m.filter((x) => x.id !== mid));
  };

  const searchMemory = async () => {
    if (!activeId || !query.trim()) {
      api.get<MemoryEntry[]>(`/projects/${activeId}/memory`).then(setMemory);
      return;
    }
    const results = await api.get<Array<{ id: string; title?: string; content: string }>>(`/projects/${activeId}/memory/search?q=${encodeURIComponent(query)}`);
    setMemory(results.map((r) => ({ id: r.id, projectId: activeId, kind: 'note', title: r.title, content: r.content, tags: [], createdAt: 0 })));
  };

  const active = projects.find((p) => p.id === activeId);

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-xl font-semibold text-zinc-50">Projects & shared memory</h1>
      <p className="text-sm text-zinc-500">Each project keeps memory entries and uploaded files — every run in the project can reuse them.</p>

      <div className="mt-5 flex flex-wrap gap-2">
        {projects.map((p) => (
          <button
            key={p.id}
            onClick={() => setActiveId(p.id)}
            className={`rounded-full border px-3.5 py-1.5 text-sm transition-colors ${activeId === p.id ? 'border-indigo-500/70 bg-indigo-500/10 text-indigo-300' : 'border-hub-border text-zinc-400 hover:border-zinc-600'}`}
          >
            {p.name}
          </button>
        ))}
        <div className="flex items-center gap-1.5">
          <Input value={newProjectName} onChange={(e) => setNewProjectName(e.target.value)} placeholder="New project…" className="w-44 text-xs" />
          <Button size="sm" variant="subtle" onClick={createProject}>
            <Plus className="h-3 w-3" />
          </Button>
        </div>
      </div>

      {!active ? (
        <div className="mt-6">
          <EmptyState icon={<NotebookPen className="h-8 w-8" />} title="Select or create a project" hint="Projects scope shared memory, files and privacy settings." />
        </div>
      ) : (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-200">Shared memory</h2>
              <div className="flex gap-1.5">
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" className="w-40 text-xs" />
                <Button size="sm" variant="subtle" onClick={searchMemory}>
                  <Search className="h-3 w-3" />
                </Button>
              </div>
            </div>

            <div className="mt-3 space-y-2">
              <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Title (optional)" className="text-xs" />
              <Textarea rows={3} value={newContent} onChange={(e) => setNewContent(e.target.value)} placeholder="Add context the whole team should know: decisions, constraints, style guides…" className="text-xs" />
              <Button size="sm" onClick={addMemory} disabled={!newContent.trim()}>
                <Plus className="h-3 w-3" /> Add memory
              </Button>
            </div>

            <div className="mt-4 max-h-[420px] space-y-2 overflow-y-auto">
              {memory.length === 0 && <p className="text-xs text-zinc-600">Memory is empty. Run summaries land here automatically when “save to memory” is enabled.</p>}
              {memory.map((m) => (
                <div key={m.id} className="group rounded-lg border border-hub-border px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {m.kind === 'summary' ? <span className="text-[10px] font-semibold uppercase tracking-wide text-violet-300">run summary</span> : <span className="text-[10px] font-semibold uppercase tracking-wide text-sky-300">note</span>}
                      {m.title && <span className="truncate text-xs font-medium text-zinc-200">{m.title}</span>}
                    </div>
                    <button onClick={() => deleteMemory(m.id)} className="text-zinc-600 opacity-0 hover:text-rose-400 group-hover:opacity-100">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-zinc-400">{m.content}</p>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <h2 className="text-sm font-semibold text-zinc-200">Files</h2>
            {files.length === 0 ? (
              <p className="mt-3 text-xs text-zinc-600">No files yet — attach them from the New run page.</p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {files.map((f) => (
                  <div key={f.id} className="flex items-center gap-2 rounded-lg border border-hub-border px-3 py-2 text-xs">
                    <FileText className="h-3.5 w-3.5 text-zinc-500" />
                    <span className="min-w-0 flex-1 truncate text-zinc-200">{f.name}</span>
                    <span className="text-zinc-500">{(f.size / 1024).toFixed(1)} kB</span>
                    {f.text && <span className="text-emerald-400/70">text ✓</span>}
                    <a href={`/api/v1/files/${f.id}/download`} className="text-indigo-400 hover:text-indigo-300">
                      download
                    </a>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-5 border-t border-hub-border pt-4">
              <h3 className="text-sm font-semibold text-zinc-200">Privacy (project)</h3>
              <div className="mt-2 flex flex-wrap gap-3 text-xs">
                <span className="text-zinc-500">
                  redact PII: <span className={active.settings?.redactPii ? 'text-emerald-300' : 'text-zinc-400'}>{active.settings?.redactPii ? 'on' : 'off (global default)'}</span>
                </span>
                <span className="text-zinc-500">
                  local-only: <span className={active.settings?.localOnly ? 'text-emerald-300' : 'text-zinc-400'}>{active.settings?.localOnly ? 'on' : 'off (global default)'}</span>
                </span>
              </div>
              <p className="mt-2 text-[11px] text-zinc-600">Global privacy defaults live in Settings; per-project overrides apply to runs in this project.</p>
            </div>
            <div className="mt-3 text-[11px] text-zinc-600">
              Created {fmtDate(active.createdAt)} · {memory.length} memory entries · {files.length} files
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
