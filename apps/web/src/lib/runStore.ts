import { create } from 'zustand';
import type { Run, Task, ToolTraceEntry, AgentMessage } from './types';
import type { RunEvent } from './client';

const MAX_CHUNKS = 40000;

interface RunStoreState {
  run: Run | null;
  tasks: Task[];
  streams: Record<string, string>;
  messages: AgentMessage[];
  live: boolean;
  connected: boolean;
  setRun: (run: Run | null) => void;
  setTasks: (tasks: Task[]) => void;
  setMessages: (messages: AgentMessage[]) => void;
  setConnected: (v: boolean) => void;
  applyEvent: (e: RunEvent) => void;
  reset: () => void;
}

export const useRunStore = create<RunStoreState>((set, get) => ({
  run: null,
  tasks: [],
  streams: {},
  messages: [],
  live: false,
  connected: false,
  setRun: (run) => set({ run }),
  setTasks: (tasks) => set({ tasks }),
  setMessages: (messages) => set({ messages }),
  setConnected: (connected) => set({ connected }),
  reset: () => set({ run: null, tasks: [], streams: {}, messages: [], live: false, connected: false }),
  applyEvent: (e) => {
    const state = get();
    if (e.type === 'hello') {
      set({ connected: true });
      return;
    }
    if (e.type === 'run') {
      if (e.data) {
        const active = ['queued', 'planning', 'running'].includes(e.data.status);
        set({ run: e.data, live: active });
      }
      return;
    }
    if (e.type === 'task') {
      const tasks = state.tasks.filter((t) => t.id !== e.data.id).concat(e.data);
      tasks.sort((a, b) => a.createdAt - b.createdAt);
      const streams = { ...state.streams };
      if (e.data.status === 'done' && e.data.output) {
        streams[e.data.id] = e.data.output;
      }
      set({ tasks, streams });
      return;
    }
    if (e.type === 'chunk') {
      const prev = state.streams[e.taskId] ?? '';
      let next = prev + e.data.text;
      if (next.length > MAX_CHUNKS) next = '…' + next.slice(-MAX_CHUNKS);
      set({ streams: { ...state.streams, [e.taskId]: next } });
      return;
    }
    if (e.type === 'tool') {
      const tasks = state.tasks.map((t) => {
        if (t.id !== e.taskId) return t;
        const trace: ToolTraceEntry[] = [...(t.toolTrace ?? []), e.data];
        return { ...t, toolTrace: trace };
      });
      set({ tasks });
      return;
    }
    if (e.type === 'message') {
      set({ messages: [...state.messages, e.data] });
      return;
    }
    if (e.type === 'done') {
      set({ live: false });
    }
  }
}));
