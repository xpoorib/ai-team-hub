import type { Run, Task, AgentMessage, Notification } from './types';

export type RunEvent =
  | { type: 'hello' }
  | { type: 'run'; runId: string; data: Run | null }
  | { type: 'task'; runId: string; taskId: string; data: Task }
  | { type: 'chunk'; runId: string; taskId: string; data: { text: string } }
  | { type: 'tool'; runId: string; taskId: string; data: { tool: string; args: Record<string, unknown>; result: string; at: number } }
  | { type: 'message'; runId: string; data: AgentMessage }
  | { type: 'notification'; data: Notification }
  | { type: 'done'; runId: string };

/** Reconnecting WebSocket that subscribes to a run room and forwards events. */
export function connectToRun(runId: string, onEvent: (e: RunEvent) => void, onClose?: () => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  const open = () => {
    if (closed) return;
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${window.location.host}/ws`);
    ws.onopen = () => {
      ws?.send(JSON.stringify({ type: 'subscribe', runId }));
    };
    ws.onmessage = (msg) => {
      try {
        onEvent(JSON.parse(String(msg.data)) as RunEvent);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      if (closed) return;
      onClose?.();
      retryTimer = setTimeout(open, 2000);
    };
    ws.onerror = () => ws?.close();
  };

  open();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    ws?.close();
  };
}

/** Format helpers */
export function fmtCost(usd: number | undefined): string {
  const v = usd ?? 0;
  if (v === 0) return '$0.00';
  if (v < 0.01) return `$${v.toFixed(4)}`;
  return `$${v.toFixed(2)}`;
}

export function fmtTokens(n: number | undefined): string {
  if (!n) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function fmtDuration(ms: number | undefined): string {
  if (!ms) return '—';
  if (ms < 1000) return `${ms}ms`;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${s % 60}s`;
}

export function fmtTime(ts: number | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function fmtDate(ts: number | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
