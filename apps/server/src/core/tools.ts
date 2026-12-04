import { webSearch } from './search';
import type { ToolCall, ToolTraceEntry } from './types';
import { createLogger } from '../util/log';
import type { Store, FileRecord } from '../db/store';
import MiniSearch from 'minisearch';

const log = createLogger('tools');

export interface ToolContext {
  store: Store;
  projectId?: string;
  searchProvider: string;
  searchKeys: { tavily?: string; brave?: string };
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
    return ['web_search', 'memory_search', 'file_read'];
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
      default:
        return tool;
    }
  }

  /** Execute a tool call requested by a model. */
  async execute(call: ToolCall, trace: ToolTraceEntry[]): Promise<ToolResult> {
    let result: string;
    try {
      switch (call.tool) {
        case 'web_search':
          result = await this.webSearch(call.args);
          break;
        case 'memory_search':
          result = await this.memorySearch(call.args);
          break;
        case 'file_read':
          result = await this.fileRead(call.args);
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

  private async webSearch(args: Record<string, unknown>): Promise<string> {
    const query = String(args.query ?? args.q ?? '').trim();
    if (!query) return 'Invalid call: provide {"query": "..."}';
    const { results, note } = await webSearch(this.ctx.searchProvider, this.ctx.searchKeys, query, 5);
    if (!results.length) return note ?? 'No results found.';
    return results.map((r, i) => `[${i + 1}] ${r.title}\n    ${r.url}\n    ${r.snippet}`).join('\n');
  }

  private async memorySearch(args: Record<string, unknown>): Promise<string> {
    const query = String(args.query ?? args.q ?? '').trim();
    if (!this.ctx.projectId) return 'No project context — memory is unavailable.';
    const entries = await this.ctx.store.listMemory(this.ctx.projectId);
    if (!entries.length) return 'Project memory is empty.';
    const mini = this.buildIndex(this.ctx.projectId, entries);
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
