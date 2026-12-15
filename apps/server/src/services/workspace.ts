/**
 * Controlled project workspaces.
 *
 * Every project gets a real directory under DATA_DIR/workspaces/<projectId>.
 * All agent-facing operations are path-jailed: any resolution that escapes
 * the workspace root is rejected. Code execution goes through an allowlist
 * sandbox — never a raw shell on the host.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config } from '../config';
import { createLogger } from '../util/log';

const log = createLogger('workspace');

export interface WorkspaceFile {
  path: string;
  size: number;
  modifiedAt: number;
  isDir: boolean;
}

export interface ExecResult {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  command: string;
}

/** Commands agents may run, with argument constraints. */
const ALLOWED_COMMANDS: Record<string, { bin: string; maxArgs: number; description: string }> = {
  node: { bin: 'node', maxArgs: 4, description: 'Run a JavaScript file (node file.js)' },
  python3: { bin: 'python3', maxArgs: 4, description: 'Run a Python file (python3 file.py)' },
  python: { bin: 'python', maxArgs: 4, description: 'Run a Python file' },
  tsc: { bin: 'npx', maxArgs: 6, description: 'Type-check TypeScript (tsc -p …)' },
  npm: { bin: 'npm', maxArgs: 4, description: 'npm test / npm run <script> (args validated)' }
};

/** Destructive / high-impact patterns that require explicit user approval. */
const DESTRUCTIVE_RE = /\brm\s+-[a-z]*r|\brmSync\b|\bmkfs\b|\bdd\s+if=|:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:\s*\)|git\s+push\b|npm\s+publish\b|\bdrop\s+(table|database)\b|\bdelete\s+from\s+\w+\s*(where|$)|rmdir\s+-/i;

/** npm subcommands that are allowed inside workspaces. */
const NPM_ALLOW = new Set(['test', 'run', 'install', 'ci', 'exec', 'pack']);

export function isDestructive(commandLine: string): boolean {
  return DESTRUCTIVE_RE.test(commandLine);
}

export class WorkspaceService {
  readonly root: string;

  constructor(baseDir = path.join(config.dataDir, 'workspaces')) {
    this.root = baseDir;
    fs.mkdirSync(this.root, { recursive: true });
  }

  /** Absolute directory for a project (created on demand). */
  dirFor(projectId: string): string {
    const safe = projectId.replace(/[^\w.-]/g, '_');
    const dir = path.join(this.root, safe);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /** Resolve a relative path inside the workspace; throws on traversal. */
  resolve(projectId: string, relPath: string): string {
    const root = path.resolve(this.dirFor(projectId));
    const target = path.resolve(root, relPath.replace(/^\/+/, ''));
    if (target !== root && !target.startsWith(root + path.sep)) {
      throw new Error(`Path escapes workspace: ${relPath}`);
    }
    return target;
  }

  /** Recursive listing (depth-limited) of workspace contents. */
  list(projectId: string, relPath = '.', depth = 4): WorkspaceFile[] {
    const root = this.resolve(projectId, relPath);
    const out: WorkspaceFile[] = [];
    const walk = (abs: string, d: number): void => {
      if (d < 0) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(abs, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (e.name === 'node_modules' || e.name === '.git' || e.name === '__pycache__') continue;
        const child = path.join(abs, e.name);
        const rel = path.relative(this.dirFor(projectId), child);
        const stat = safeStat(child);
        if (!stat) continue;
        out.push({ path: rel, size: e.isDirectory() ? 0 : stat.size, modifiedAt: stat.mtimeMs, isDir: e.isDirectory() });
        if (e.isDirectory()) walk(child, d - 1);
      }
    };
    walk(root, depth);
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  read(projectId: string, relPath: string): string {
    const abs = this.resolve(projectId, relPath);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) throw new Error(`Not a file: ${relPath}`);
    return fs.readFileSync(abs, 'utf8');
  }

  /** Write a file (creating parents), returning size. Content capped at 2 MB. */
  write(projectId: string, relPath: string, content: string): { size: number; path: string } {
    if (content.length > 2_000_000) throw new Error('File exceeds 2 MB workspace limit');
    const abs = this.resolve(projectId, relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    const stat = fs.statSync(abs);
    return { size: stat.size, path: path.relative(this.dirFor(projectId), abs) };
  }

  remove(projectId: string, relPath: string): void {
    const abs = this.resolve(projectId, relPath);
    if (abs === path.resolve(this.dirFor(projectId))) throw new Error('Cannot delete the workspace root');
    fs.rmSync(abs, { recursive: true, force: true });
  }

  /**
   * Sandboxed command execution: allowlisted binaries, argv (no shell),
   * workspace-jailed cwd, stripped environment, timeout and output caps.
   */
  async exec(projectId: string, command: string, args: string[] = [], opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<ExecResult> {
    const entry = ALLOWED_COMMANDS[command];
    const cmdline = [command, ...args].join(' ');
    if (!entry) {
      return { ok: false, code: null, stdout: '', stderr: `Command not allowed: ${command}. Allowed: ${Object.keys(ALLOWED_COMMANDS).join(', ')}`, timedOut: false, command: cmdline };
    }
    if (args.length > entry.maxArgs) {
      return { ok: false, code: null, stdout: '', stderr: `Too many arguments for ${command} (max ${entry.maxArgs})`, timedOut: false, command: cmdline };
    }
    if (command === 'npm' && !NPM_ALLOW.has(args[0] ?? '')) {
      return { ok: false, code: null, stdout: '', stderr: `npm subcommand not allowed: ${args[0]}. Allowed: ${[...NPM_ALLOW].join(', ')}`, timedOut: false, command: cmdline };
    }
    if (isDestructive(cmdline)) {
      return { ok: false, code: null, stdout: '', stderr: 'Blocked: this command is classified as destructive and requires explicit user approval.', timedOut: false, command: cmdline };
    }

    const cwd = this.dirFor(projectId);
    const timeoutMs = Math.min(opts.timeoutMs ?? 60_000, 300_000);
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH,
      HOME: cwd,
      NODE_ENV: 'test',
      CI: '1',
      npm_config_update_notifier: 'false'
    };

    // Node scripts run under the V8 permission model: filesystem access is
    // jailed to the workspace and child processes are denied entirely.
    const spawnArgs =
      command === 'node'
        ? ['--experimental-permission', `--allow-fs-read=${cwd}`, `--allow-fs-write=${cwd}`, ...args]
        : args;

    return new Promise<ExecResult>((resolve) => {
      let timedOut = false;
      let stdout = '';
      let stderr = '';
      const child = spawn(entry.bin, spawnArgs, { cwd, env, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);
      const onAbort = () => child.kill('SIGKILL');
      opts.signal?.addEventListener('abort', onAbort, { once: true });

      child.stdout.on('data', (d: Buffer) => {
        if (stdout.length < 100_000) stdout += d.toString();
      });
      child.stderr.on('data', (d: Buffer) => {
        if (stderr.length < 50_000) stderr += d.toString();
      });
      child.on('error', (e) => {
        clearTimeout(timer);
        resolve({ ok: false, code: null, stdout, stderr: stderr || e.message, timedOut, command: cmdline });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        resolve({ ok: code === 0 && !timedOut, code, stdout, stderr, timedOut, command: cmdline });
      });
    });
  }

  /** Best-effort git snapshot of workspace state (non-fatal). */
  async gitSnapshot(projectId: string, message: string): Promise<{ ok: boolean; message: string }> {
    const dir = this.dirFor(projectId);
    const run = async (args: string[]): Promise<{ code: number | null; out: string }> =>
      new Promise((resolve) => {
        const child = spawn('git', args, { cwd: dir, shell: false, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
        let out = '';
        child.stdout.on('data', (d) => (out += d.toString()));
        child.stderr.on('data', (d) => (out += d.toString()));
        child.on('error', (e) => resolve({ code: null, out: e.message }));
        child.on('close', (code) => resolve({ code, out }));
      });
    try {
      const hasGit = fs.existsSync(path.join(dir, '.git'));
      if (!hasGit) {
        const init = await run(['init', '-q']);
        if (init.code !== 0) return { ok: false, message: init.out.slice(0, 200) };
        await run(['config', 'user.email', 'hub@localhost']);
        await run(['config', 'user.name', 'AI Team Hub']);
      }
      await run(['add', '-A']);
      const commit = await run(['commit', '-q', '-m', message, '--allow-empty']);
      if (commit.code !== 0 && !/nothing to commit/i.test(commit.out)) {
        return { ok: false, message: commit.out.slice(0, 200) };
      }
      return { ok: true, message: 'snapshot committed' };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }

  /** Create a deterministic ZIP (stored, no compression) of the workspace. */
  zip(projectId: string): Buffer {
    const files = this.list(projectId, '.', 10).filter((f) => !f.isDir);
    const entries: Array<{ name: string; data: Buffer; crc: number; offset: number }> = [];
    let offset = 0;
    const chunks: Buffer[] = [];
    for (const f of files) {
      let data: Buffer;
      try {
        data = fs.readFileSync(this.resolve(projectId, f.path));
      } catch {
        continue;
      }
      if (data.length > 10_000_000) continue;
      const crc = crc32(data);
      const nameBuf = Buffer.from(f.path.replace(/\\/g, '/'), 'utf8');
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0, 6);
      local.writeUInt16LE(0, 8); // stored
      local.writeUInt16LE(0, 10);
      local.writeUInt16LE(0x21, 12); // fixed date 1980+ for determinism
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(data.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      local.writeUInt16LE(0, 28);
      entries.push({ name: f.path, data, crc, offset });
      chunks.push(local, nameBuf, data);
      offset += local.length + nameBuf.length + data.length;
    }
    const central: Buffer[] = [];
    let centralSize = 0;
    for (const e of entries) {
      const nameBuf = Buffer.from(e.name.replace(/\\/g, '/'), 'utf8');
      const rec = Buffer.alloc(46);
      rec.writeUInt32LE(0x02014b50, 0);
      rec.writeUInt16LE(20, 4);
      rec.writeUInt16LE(20, 6);
      rec.writeUInt16LE(0, 8);
      rec.writeUInt16LE(0, 10);
      rec.writeUInt16LE(0, 12);
      rec.writeUInt16LE(0x21, 14);
      rec.writeUInt32LE(e.crc, 16);
      rec.writeUInt32LE(e.data.length, 20);
      rec.writeUInt32LE(e.data.length, 24);
      rec.writeUInt16LE(nameBuf.length, 28);
      rec.writeUInt32LE(e.offset, 42);
      central.push(rec, nameBuf);
      centralSize += rec.length + nameBuf.length;
    }
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralSize, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...chunks, ...central, eocd]);
  }
}

function safeStat(p: string): fs.Stats | undefined {
  try {
    return fs.statSync(p);
  } catch {
    return undefined;
  }
}

/* CRC32 (IEEE) for ZIP entries */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
