import { webSearch } from './search';
import type { ToolCall, ToolTraceEntry } from './types';
import { createLogger } from '../util/log';
import type { Store, FileRecord } from '../db/store';
import type { HubEventEmitter } from '../ws';
import type { WorkspaceService, ExecResult } from '../services/workspace';
import { isDestructive } from '../services/workspace';
import MiniSearch from 'minisearch';

const log = createLogger('tools');

export interface ToolContext {
  store: Store;
  projectId?: string;
  searchProvider: string;
  searchKeys: { tavily?: string; brave?: string };
  events?: HubEventEmitter;
  workspace?: WorkspaceService;
  /** Called for high-impact actions; returns 'approved' | 'rejected' | 'timeout'. */
  requestApproval?: (req: { kind: string; title: string; detail?: string; runId?: string; taskId?: string; projectId?: string }) => Promise<'approved' | 'rejected' | 'timeout'>;
}

/** Per-execution identity passed by the engine so tools know who is calling. */
export interface ToolExecContext {
  runId?: string;
  projectId?: string;
  agentId?: string;
  agentName?: string;
  agentRole?: string;
}

export interface ToolResult {
  name: string;
  args: Record<string, unknown>;
  result: string;
}

export class ToolRegistry {
  private indexes = new Map<string, { mini: MiniSearch; builtAt: number; count: number }>();

  constructor(private ctx: ToolContext) {}

  names(): string[] {
    const base = ['web_search', 'memory_search', 'file_read', 'send_message'];
    if (this.ctx.workspace) base.push('workspace_list', 'workspace_read', 'workspace_write', 'run_command');
    return base;
  }

  protocolPrompt(enabled: string[]): string {
    if (!enabled.length) return '';
    return [
      '',
      '## Tools',
      'You may gather more information before answering. To call a tool, respond with ONLY a single JSON object (no other text):',
      '{"tool": "<name>", "args": {...}}',
      'The system will execute it and reply with a TOOL_RESULT message; then continue. Available tools:',
      ...enabled.map((t) => `- ${t}: ${this.docFor(t)}`),
      ''
    ].join('\n');
  }

  private docFor(tool: string): string {
    switch (tool) {
      case 'web_search':
        return 'web_search — args: {"query": "search phrase"}. Use for current web information.';
      case 'memory_search':
        return 'memory_search — args: {"query": "phrase"}. Search this project\'s shared memory.';
      case 'file_read':
        return 'file_read — args: {"fileId": "<id>"}. Read an uploaded project file.';
      case 'send_message':
        return 'send_message — args: {"to": "<role or agent name>", "content": "short structured update", "kind": "message|request|handoff"}. Send a structured message to a teammate. Use for handoffs, blockers and questions — not for open-ended chat.';
      case 'workspace_list':
        return 'workspace_list — args: {"path": "."}. List files in the shared project workspace.';
      case 'workspace_read':
        return 'workspace_read — args: {"path": "relative/file.ts"}. Read a file from the project workspace.';
      case 'workspace_write':
        return 'workspace_write — args: {"path": "relative/file.ts", "content": "full file content"}. Create or overwrite a file in the project workspace. This is how you deliver real artifacts.';
      case 'run_command':
        return 'run_command — args: {"command": "node|python3|python|tsc|npm", "args": ["file.js"]}. Run an allowlisted command inside the workspace to test your work. Destructive commands are blocked and may require user approval.';
      default:
        return tool;
    }
  }

  /** Execute a tool call requested by a model. */
  async execute(call: ToolCall, trace: ToolTraceEntry[], exec?: ToolExecContext): Promise<ToolResult> {
    let result: string;
    try {
      switch (call.tool) {
        case 'web_search':
          result = await this.webSearch(call.args);
          break;
        case 'memory_search':
          result = await this.memorySearch(call.args, exec);
          break;
        case 'file_read':
          result = await this.fileRead(call.args);
          break;
        case 'send_message':
          result = await this.sendMessage(call.args, exec);
          break;
        case 'workspace_list':
          result = this.workspaceList(call.args, exec);
          break;
        case 'workspace_read':
          result = this.workspaceRead(call.args, exec);
          break;
        case 'workspace_write':
          result = await this.workspaceWrite(call.args, exec);
          break;
        case 'run_command':
          result = await this.runCommand(call.args, exec);
          break;
        default:
          result = `Unknown tool "${call.tool}". Available: ${this.names().join(', ')}`;
      }
    } catch (e) {
      result = `Tool error: ${(e as Error).message}`;
      log.warn(`tool ${call.tool} failed: ${(e as Error).message}`);
    }
    trace.push({ tool: call.tool, args: call.args, result: result.slice(0, 2000), at: Date.now() });
    return { name: call.tool, args: call.args, result };
  }

  /** Structured agent-to-agent message — persisted and streamed live. */
  private async sendMessage(args: Record<string, unknown>, exec?: ToolExecContext): Promise<string> {
    const to = String(args.to ?? args.toRole ?? args.recipient ?? '').trim();
    const content = String(args.content ?? args.message ?? '').trim();
    const kind = ['message', 'request', 'handoff', 'blocker'].includes(String(args.kind)) ? String(args.kind) : 'message';
    if (!to || !content) return 'Invalid call: provide {"to": "<role or agent name>", "content": "..."}';
    if (!exec?.runId) return 'send_message is only available during a team run.';
    const msg = await this.ctx.store.addMessage({
      runId: exec.runId,
      projectId: exec.projectId ?? this.ctx.projectId,
      fromAgentId: exec.agentId,
      fromName: exec.agentName ?? 'agent',
      fromRole: exec.agentRole,
      toRole: to,
      content: content.slice(0, 4000),
      kind,
      taskId: undefined
    });
    this.ctx.events?.emitMessage(exec.runId, msg);
    return `Message sent to ${to} (${kind}). It will be delivered with the team's shared context.`;
  }

  /* ------------------------- workspace tools --------------------------- */

  private ws(exec?: ToolExecContext): WorkspaceService | undefined {
    return this.ctx.workspace;
  }

  private wsProject(exec?: ToolExecContext): string | undefined {
    return exec?.projectId ?? this.ctx.projectId;
  }

  private workspaceList(args: Record<string, unknown>, exec?: ToolExecContext): string {
    const ws = this.ws(exec);
    const projectId = this.wsProject(exec);
    if (!ws || !projectId) return 'No project workspace attached to this run.';
    try {
      const files = ws.list(projectId, String(args.path ?? '.'), 4);
      if (!files.length) return 'Workspace is empty.';
      return files.slice(0, 200).map((f) => `${f.isDir ? 'dir ' : 'file'} ${f.path}${f.isDir ? '' : ` (${f.size} B)`}`).join('\n');
    } catch (e) {
      return `Error: ${(e as Error).message}`;
    }
  }

  private workspaceRead(args: Record<string, unknown>, exec?: ToolExecContext): string {
    const ws = this.ws(exec);
    const projectId = this.wsProject(exec);
    if (!ws || !projectId) return 'No project workspace attached to this run.';
    try {
      const content = ws.read(projectId, String(args.path ?? ''));
      return content.length > 12000 ? content.slice(0, 12000) + '\n…(truncated)' : content;
    } catch (e) {
      return `Error: ${(e as Error).message}`;
    }
  }

  private async workspaceWrite(args: Record<string, unknown>, exec?: ToolExecContext): Promise<string> {
    const ws = this.ws(exec);
    const projectId = this.wsProject(exec);
    if (!ws || !projectId) return 'No project workspace attached to this run.';
    const rel = String(args.path ?? '').trim();
    const content = typeof args.content === 'string' ? args.content : '';
    if (!rel) return 'Invalid call: provide {"path": "...", "content": "..."}';
    try {
      const res = ws.write(projectId, rel, content);
      return `Wrote ${res.size} bytes to ${res.path}`;
    } catch (e) {
      return `Error: ${(e as Error).message}`;
    }
  }

  private async runCommand(args: Record<string, unknown>, exec?: ToolExecContext): Promise<string> {
    const ws = this.ws(exec);
    const projectId = this.wsProject(exec);
    if (!ws || !projectId) return 'No project workspace attached to this run.';
    const command = String(args.command ?? '').trim();
    const cmdArgs = Array.isArray(args.args) ? args.args.map(String).slice(0, 6) : [];
    const cmdline = [command, ...cmdArgs].join(' ');

    if (isDestructive(cmdline)) {
      // High-impact: pause for explicit user approval before executing.
      if (this.ctx.requestApproval) {
        const decision = await this.ctx.requestApproval({
          kind: 'exec',
          title: `Run destructive command: ${cmdline}`,
          detail: 'The agent requested a command classified as destructive.',
          runId: exec?.runId,
          taskId: undefined,
          projectId
        });
        if (decision !== 'approved') {
          return `Approval ${decision === 'timeout' ? 'timed out' : 'rejected'} — command not executed: ${cmdline}`;
        }
      } else {
        return `Blocked: destructive command requires approval: ${cmdline}`;
      }
    }

    const res: ExecResult = await ws.exec(projectId, command, cmdArgs, { timeoutMs: 60_000 });
    const parts = [`exit code: ${res.code}${res.timedOut ? ' (timed out)' : ''}`];
    if (res.stdout) parts.push(`stdout:\n${res.stdout.slice(0, 6000)}`);
    if (res.stderr) parts.push(`stderr:\n${res.stderr.slice(0, 3000)}`);
    return parts.join('\n\n');
  }

  /** Messages addressed to this agent/role during the current run. */
  async inbox(runId: string, agentRole?: string, agentName?: string, limit = 12): Promise<string> {
    const all = await this.ctx.store.listMessages({ runId, limit: 200 });
    const mine = all.filter(
      (m) =>
        (m.toRole && agentRole && (m.toRole === agentRole || m.toRole === agentName)) ||
        (m.toRole && agentName && m.toRole === agentName)
    );
    if (!mine.length) return '';
    const lines = mine.slice(-limit).map((m) => `- [${m.kind}] ${m.fromName}${m.fromRole ? ` (${m.fromRole})` : ''} → ${m.toRole}: ${m.content}`);
    return ['## Structured messages addressed to you', ...lines, ''].join('\n');
  }

  private async webSearch(args: Record<string, unknown>): Promise<string> {
    const query = String(args.query ?? args.q ?? '').trim();
    if (!query) return 'Invalid call: provide {"query": "..."}';
    const { results, note } = await webSearch(this.ctx.searchProvider, this.ctx.searchKeys, query, 5);
    if (!results.length) return note ?? 'No results found.';
    return results.map((r, i) => `[${i + 1}] ${r.title}\n    ${r.url}\n    ${r.snippet}`).join('\n');
  }

  private async memorySearch(args: Record<string, unknown>, exec?: ToolExecContext): Promise<string> {
    const query = String(args.query ?? args.q ?? '').trim();
    const projectId = exec?.projectId ?? this.ctx.projectId;
    if (!projectId) return 'No project context — memory is unavailable.';
    const entries = await this.ctx.store.listMemory(projectId);
    if (!entries.length) return 'Project memory is empty.';
    const mini = this.buildIndex(projectId, entries);
    const hits = mini.search(query).slice(0, 5);
    if (!hits.length) return `No memory entries matched “${query}”.`;
    return hits
      .map((h) => `- [${h.id}] ${(entries.find((e) => e.id === h.id)?.title ?? '(untitled)')}: ${entries.find((e) => e.id === h.id)?.content.slice(0, 200)}`)
      .join('\n');
  }

  private async fileRead(args: Record<string, unknown>): Promise<string> {
    const fileId = String(args.fileId ?? args.id ?? '').trim();
    const file = fileId ? await this.ctx.store.getFile(fileId) : undefined;
    if (!file) return 'Invalid call: provide {"fileId": "<id>"} of an uploaded file.';
    if (!file.text) return `File "${file.name}" has no extractable text content.`;
    return file.text.slice(0, 6000);
  }

  /** Build (and cache) a MiniSearch index for a project's memory. */
  buildIndex(projectId: string, entries: Array<{ id: string; title?: string; content: string; tags?: string[] }>): MiniSearch {
    const cached = this.indexes.get(projectId);
    if (cached && cached.count === entries.length) return cached.mini;
    const mini = new MiniSearch({
      fields: ['title', 'content', 'tags'],
      storeFields: ['id']
    });
    for (const e of entries) {
      mini.add({ id: e.id, title: e.title ?? '', content: e.content, tags: (e.tags ?? []).join(' ') });
    }
    this.indexes.set(projectId, { mini, builtAt: Date.now(), count: entries.length });
    return mini;
  }

  /** Keyword search over project memory used for automatic context injection. */
  searchMemory(projectId: string, query: string, limit = 5): Promise<Array<{ id: string; title?: string; content: string }>> {
    return (async () => {
      const entries = await this.ctx.store.listMemory(projectId, 500);
      if (!entries.length) return [];
      const mini = this.buildIndex(projectId, entries);
      return mini
        .search(query)
        .slice(0, limit)        .map((h) => {
          const e = entries.find((x) => x.id === h.id);
          return e ? { id: e.id, title: e.title, content: e.content } : null;
        })
        .filter(Boolean) as Array<{ id: string; title?: string; content: string }>;
    })();
  }
}

export function filesContext(files: FileRecord[]): string {
  if (!files.length) return '';
  const parts = files.map((f) => {
    const body = f.text ? f.text.slice(0, 4000) : '(binary file — no text extracted)';
    return `### File: ${f.name}\n${body}${f.text && f.text.length > 4000 ? '\n…(truncated)' : ''}`;
  });
  return ['## Attached files', ...parts].join('\n') + '\n';
}
