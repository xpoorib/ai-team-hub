import { WebSocketServer, type WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Store, Run, Task, ToolTraceEntry, AgentMessage, Notification } from './db/store';
import { createLogger } from './util/log';

const log = createLogger('ws');

export type HubEvent =
  | { type: 'run'; runId: string; data: Run | null }
  | { type: 'task'; runId: string; taskId: string; data: Task }
  | { type: 'chunk'; runId: string; taskId: string; data: { text: string } }
  | { type: 'tool'; runId: string; taskId: string; data: ToolTraceEntry }
  | { type: 'message'; runId: string; data: AgentMessage }
  | { type: 'notification'; data: Notification }
  | { type: 'done'; runId: string };

export interface HubEventEmitter {
  emitRun(runId: string): Promise<void>;
  emitTask(runId: string, task: Task): Promise<void>;
  emitChunk(runId: string, taskId: string, text: string): void;
  emitTool(runId: string, taskId: string, entry: ToolTraceEntry): void;
  emitMessage(runId: string, message: AgentMessage): void;
  emitNotification(notification: Notification): void;
  emitDone(runId: string): void;
}

/** WebSocket hub: clients subscribe to run rooms and receive live events. */
export class WsHub implements HubEventEmitter {
  private wss: WebSocketServer;
  private rooms = new Map<string, Set<WebSocket>>();

  constructor(private store: Store, private verifyToken?: (token: string | undefined) => boolean | Promise<boolean>) {
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on('connection', (ws, req) => this.onConnection(ws, req));
  }

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    const url = req.url ?? '';
    if (!url.startsWith('/ws')) return false;
    const deny = (): true => {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.end();
      return true;
    };
    if (this.verifyToken) {
      const q = new URL(url, 'http://x').searchParams.get('token') ?? undefined;
      const bearer = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
      // Browsers send cookies automatically on the WS handshake — accept the
      // httpOnly session cookie too (same-origin), never exposing it to JS.
      const cookie = String(req.headers.cookie ?? '');
      const m = cookie.match(/(?:^|;\s*)hub_session=([^;]+)/);
      const session = m ? decodeURIComponent(m[1]) : undefined;
      const auth = bearer || session || q;
      const verdict = this.verifyToken(auth);
      if (verdict instanceof Promise) {
        // Session lookup is async — finish the handshake once it resolves.
        verdict
          .then((ok) => {
            if (!ok || socket.destroyed) {
              if (!socket.destroyed) deny();
              return;
            }
            this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req));
          })
          .catch(() => {
            if (!socket.destroyed) deny();
          });
        return true;
      }
      if (!verdict) return deny();
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req));
    return true;
  }

  private onConnection(ws: WebSocket, req: IncomingMessage): void {
    const url = new URL(req.url ?? '/ws', 'http://x');
    const initial = url.searchParams.get('runId');
    if (initial) this.join(ws, initial);
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; runId?: string };
        if (msg.type === 'subscribe' && msg.runId) this.join(ws, msg.runId);
        else if (msg.type === 'unsubscribe' && msg.runId) this.leave(ws, msg.runId);
        else if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
      } catch {
        /* ignore malformed */
      }
    });
    ws.on('close', () => {
      for (const set of this.rooms.values()) set.delete(ws);
    });
    ws.send(JSON.stringify({ type: 'hello' }));
  }

  private join(ws: WebSocket, runId: string): void {
    let room = this.rooms.get(runId);
    if (!room) {
      room = new Set();
      this.rooms.set(runId, room);
    }
    room.add(ws);
  }

  private leave(ws: WebSocket, runId: string): void {
    this.rooms.get(runId)?.delete(ws);
  }

  private broadcast(runId: string, event: HubEvent): void {
    const room = this.rooms.get(runId);
    if (!room?.size) return;
    const payload = JSON.stringify(event);
    for (const ws of room) {
      if (ws.readyState === ws.OPEN) {
        try {
          ws.send(payload);
        } catch (e) {
          log.warn(`send failed: ${(e as Error).message}`);
        }
      }
    }
  }

  async emitRun(runId: string): Promise<void> {
    const run = await this.store.getRun(runId);
    this.broadcast(runId, { type: 'run', runId, data: run ?? null });
  }

  async emitTask(runId: string, task: Task): Promise<void> {
    this.broadcast(runId, { type: 'task', runId, taskId: task.id, data: task });
  }

  emitChunk(runId: string, taskId: string, text: string): void {
    this.broadcast(runId, { type: 'chunk', runId, taskId, data: { text } });
  }

  emitTool(runId: string, taskId: string, entry: ToolTraceEntry): void {
    this.broadcast(runId, { type: 'tool', runId, taskId, data: entry });
  }

  emitMessage(runId: string, message: AgentMessage): void {
    this.broadcast(runId, { type: 'message', runId, data: message });
  }

  /** Notifications go to every connected client (they are user-facing). */
  emitNotification(notification: Notification): void {
    const payload = JSON.stringify({ type: 'notification', data: notification });
    for (const set of this.rooms.values()) {
      for (const ws of set) {
        if (ws.readyState === ws.OPEN) {
          try {
            ws.send(payload);
          } catch {
            /* ignore */
          }
        }
      }
    }
    // also reach clients that have not subscribed to a run room yet
    this.wss.clients.forEach((ws) => {
      if (ws.readyState === ws.OPEN) {
        try {
          ws.send(payload);
        } catch {
          /* ignore */
        }
      }
    });
  }

  emitDone(runId: string): void {
    this.broadcast(runId, { type: 'done', runId });
  }

  clientCount(): number {
    let n = 0;
    for (const set of this.rooms.values()) n += set.size;
    return n;
  }
}
