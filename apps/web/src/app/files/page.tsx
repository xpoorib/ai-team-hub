'use client';

import { useCallback, useEffect, useState } from 'react';
import { Folder, FileText, Download, Trash2, Save, RefreshCw, FolderOpen, Plus } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { fmtDate } from '@/lib/client';
import { Button, Card, EmptyState, Input, Label, Select, Spinner, Textarea } from '@/components/ui';
import type { Project, WorkspaceFile } from '@/lib/types';

export default function ProjectFilesPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState('');
  const [tree, setTree] = useState<WorkspaceFile[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newPath, setNewPath] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    api.get<Project[]>('/projects').then((p) => {
      setProjects(p);
      if (p.length) setProjectId(p[0].id);
    }).catch(() => {});
  }, []);

  const loadTree = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError('');
    try {
      setTree(await api.get<WorkspaceFile[]>(`/projects/${projectId}/files/tree`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to load workspace');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { setSelected(null); setContent(''); setDraft(''); setDirty(false); loadTree(); }, [loadTree]);

  const openFile = async (path: string) => {
    if (dirty && !confirm('Discard unsaved changes?')) return;
    try {
      const res = await api.get<{ content: string }>(`/projects/${projectId}/files/content?path=${encodeURIComponent(path)}`);
      setSelected(path);
      setContent(res.content);
      setDraft(res.content);
      setDirty(false);
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Failed to read file');
    }
  };

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    setError('');
    try {
      await api.put(`/projects/${projectId}/files`, { path: selected, content: draft });
      setContent(draft);
      setDirty(false);
      await loadTree();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const createFile = async () => {
    const path = newPath.trim();
    if (!path) return;
    try {
      await api.put(`/projects/${projectId}/files`, { path, content: '' });
      setNewPath('');
      await loadTree();
      openFile(path);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Create failed');
    }
  };

  const removeFile = async (path: string) => {
    if (!confirm(`Delete ${path}?`)) return;
    try {
      await api.del(`/projects/${projectId}/files?path=${encodeURIComponent(path)}`);
      if (selected === path) { setSelected(null); setContent(''); setDraft(''); }
      await loadTree();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Delete failed');
    }
  };

  const downloadZip = () => {
    if (!projectId) return;
    window.open(`/api/v1/projects/${projectId}/export`, '_blank');
  };

  if (!projects.length) {
    return (
      <div className="mx-auto max-w-6xl">
        <h1 className="text-xl font-semibold text-zinc-50">Project Files</h1>
        <div className="mt-6">
          <EmptyState
            icon={<Folder className="h-8 w-8" />}
            title="No projects yet"
            hint="Create a project — every project gets a real workspace where agents write files, run tests and produce downloadable artifacts."
            action={<a href="/projects" className="text-sm text-indigo-400 hover:text-indigo-300">Create a project →</a>}
          />
        </div>
      </div>
    );
  }

  const files = tree.filter((f) => !f.isDir);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-50">Project Files</h1>
          <p className="text-sm text-zinc-500">Workspace artifacts created by your agents — browse, edit, export.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-52">
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Button size="sm" onClick={loadTree}><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /></Button>
          <Button size="sm" onClick={downloadZip}><Download className="h-3.5 w-3.5" /> Export ZIP</Button>
        </div>
      </div>

      {error && <div className="mt-4 rounded-lg border border-rose-800/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">{error}</div>}

      <div className="mt-6 grid gap-4 lg:grid-cols-[300px_1fr]">
        <Card className="overflow-hidden">
          <div className="border-b border-hub-border px-4 py-3 text-xs font-medium uppercase tracking-wider text-zinc-400">Workspace</div>
          <div className="flex gap-2 border-b border-hub-border px-3 py-2">
            <Input value={newPath} onChange={(e) => setNewPath(e.target.value)} placeholder="src/new-file.ts" className="text-xs" />
            <Button size="sm" onClick={createFile} title="New file"><Plus className="h-3.5 w-3.5" /></Button>
          </div>
          <div className="max-h-[560px] overflow-y-auto">
            {loading ? (
              <div className="flex items-center gap-2 p-4 text-sm text-zinc-500"><Spinner /> Loading…</div>
            ) : files.length === 0 ? (
              <div className="p-4 text-center text-xs text-zinc-500">
                Workspace is empty. Agents write here during runs with the <code className="text-indigo-400">workspace_write</code> tool.
              </div>
            ) : (
              <div className="divide-y divide-hub-border/60">
                {files.map((f) => (
                  <div
                    key={f.path}
                    className={`flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-zinc-900/40 ${selected === f.path ? 'bg-indigo-500/10' : ''}`}
                    onClick={() => openFile(f.path)}
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">{f.path}</span>
                    <span className="text-[10px] tabular-nums text-zinc-600">{f.size}B</span>
                    <button
                      onClick={(e) => { e.stopPropagation(); removeFile(f.path); }}
                      className="text-zinc-600 hover:text-rose-400"
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card className="flex min-h-[400px] flex-col overflow-hidden">
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
              <FolderOpen className="h-8 w-8 text-zinc-700" />
              <p className="text-sm text-zinc-500">Select a file to view or edit it.</p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-hub-border px-4 py-2.5">
                <span className="truncate font-mono text-xs text-zinc-300">{selected}</span>
                <div className="flex items-center gap-2">
                  {dirty && <span className="text-[10px] text-amber-400">unsaved</span>}
                  <Button size="sm" variant="primary" onClick={save} disabled={!dirty || saving}>
                    {saving ? <Spinner /> : <Save className="h-3.5 w-3.5" />} Save
                  </Button>
                </div>
              </div>
              <Textarea
                value={draft}
                onChange={(e) => { setDraft(e.target.value); setDirty(e.target.value !== content); }}
                className="min-h-[420px] flex-1 resize-none rounded-none border-0 font-mono text-xs leading-relaxed"
                spellCheck={false}
              />
              <div className="border-t border-hub-border px-4 py-2 text-[10px] text-zinc-600">
                {fmtDate(tree.find((f) => f.path === selected)?.modifiedAt)} · {draft.length} chars
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
