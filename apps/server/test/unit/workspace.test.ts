import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WorkspaceService, isDestructive } from '../../src/services/workspace';

let dir: string;
let ws: WorkspaceService;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-test-'));
  ws = new WorkspaceService(dir);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('workspace service', () => {
  it('writes, reads and lists files inside the project workspace', () => {
    ws.write('proj1', 'src/index.ts', 'export const x = 1;');
    ws.write('proj1', 'README.md', '# Hello');
    expect(ws.read('proj1', 'src/index.ts')).toContain('export const x');
    const tree = ws.list('proj1');
    expect(tree.map((f) => f.path)).toContain(path.join('src', 'index.ts'));
    expect(tree.map((f) => f.path)).toContain('README.md');
  });

  it('rejects path traversal outside the workspace', () => {
    expect(() => ws.resolve('proj1', '../../etc/passwd')).toThrow(/escapes workspace/);
    expect(() => ws.resolve('proj1', '/etc/passwd')).not.toThrow(); // absolute is re-jailed to root
    expect(ws.resolve('proj1', '/etc/passwd').startsWith(path.resolve(dir))).toBe(true);
    expect(() => ws.read('proj1', '../other-project/secret')).toThrow(/escapes workspace/);
  });

  it('removes files but not the workspace root', () => {
    ws.write('proj1', 'a.txt', 'x');
    ws.remove('proj1', 'a.txt');
    expect(() => ws.read('proj1', 'a.txt')).toThrow();
    expect(() => ws.remove('proj1', '.')).toThrow(/workspace root/);
  });

  it('blocks destructive commands at the policy layer', () => {
    expect(isDestructive('rm -rf /')).toBe(true);
    expect(isDestructive('git push origin main')).toBe(true);
    expect(isDestructive('npm publish')).toBe(true);
    expect(isDestructive('DROP TABLE users')).toBe(true);
    expect(isDestructive('node test.js')).toBe(false);
  });

  it('sandbox: rejects non-allowlisted commands without spawning anything', async () => {
    const res = await ws.exec('proj1', 'curl', ['https://evil.example']);
    expect(res.ok).toBe(false);
    expect(res.stderr).toContain('not allowed');
  });

  it('sandbox: rejects npm subcommands outside the allowlist', async () => {
    const res = await ws.exec('proj1', 'npm', ['publish']);
    expect(res.ok).toBe(false);
    expect(res.stderr).toContain('not allowed');
  });

  it('sandbox: blocks destructive patterns even with allowlisted binaries', async () => {
    const res = await ws.exec('proj1', 'node', ['-e', 'require("fs").rmSync("/")']);
    expect(res.ok).toBe(false);
    expect(res.stderr).toMatch(/destructive|not allowed/i);
  });

  it('sandbox: runs an allowlisted command with output capture', async () => {
    ws.write('proj1', 'hello.js', 'console.log("hello-from-workspace")');
    const res = await ws.exec('proj1', 'node', ['hello.js'], { timeoutMs: 15_000 });
    expect(res.ok).toBe(true);
    expect(res.stdout).toContain('hello-from-workspace');
  });

  it('sandbox: enforces timeouts', async () => {
    ws.write('proj1', 'spin.js', 'setInterval(() => {}, 1000);');
    const res = await ws.exec('proj1', 'node', ['spin.js'], { timeoutMs: 800 });
    expect(res.timedOut).toBe(true);
    expect(res.ok).toBe(false);
  }, 20_000);

  it('exports a valid ZIP (PK header) of workspace contents', () => {
    ws.write('proj1', 'app.py', 'print("hi")');
    ws.write('proj1', 'docs/readme.md', '# docs');
    const zip = ws.zip('proj1');
    expect(zip.length).toBeGreaterThan(100);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50); // local file header magic
    // EOCD present at tail
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
  });

  it('creates git snapshots best-effort', async () => {
    ws.write('proj1', 'main.txt', 'v1');
    const result = await ws.gitSnapshot('proj1', 'test snapshot');
    // git may be unavailable in minimal environments — never throws
    expect(typeof result.ok).toBe('boolean');
    if (result.ok) {
      expect(fs.existsSync(path.join(ws.dirFor('proj1'), '.git'))).toBe(true);
    }
  }, 20_000);
});
