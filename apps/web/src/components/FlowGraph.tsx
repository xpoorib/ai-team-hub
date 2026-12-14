'use client';

import { useMemo } from 'react';
import { ReactFlow, Background, Controls, Handle, Position, type Edge, type Node, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  CheckCircle2, Code2, Compass, FileText, Palette, Search, ShieldCheck, CircleCheck, AlertTriangle,
  Crown, ClipboardList, Layers, Monitor, Server, Smartphone, PenTool, Database, TestTube,
  ShieldAlert, GitPullRequest, BookOpen, BarChart3, Sparkles, Rocket
} from 'lucide-react';
import type { Task } from '@/lib/types';
import { Dot } from './ui';
import { fmtCost } from '@/lib/client';

const ROLE_ICONS: Record<string, typeof Compass> = {
  chief_orchestrator: Crown,
  project_manager: ClipboardList,
  planner: Compass,
  researcher: Search,
  fact_checker: ShieldCheck,
  software_architect: Layers,
  frontend_developer: Monitor,
  backend_developer: Server,
  android_developer: Smartphone,
  uiux_designer: PenTool,
  database_engineer: Database,
  qa_engineer: TestTube,
  security_auditor: ShieldAlert,
  code_reviewer: GitPullRequest,
  technical_writer: BookOpen,
  data_analyst: BarChart3,
  creative_agent: Sparkles,
  deployment_engineer: Rocket,
  coder: Code2,
  reviewer: CheckCircle2,
  designer: Palette,
  writer: FileText
};

const NODE_W = 224;
const NODE_H = 104;
const GAP_X = 60;
const GAP_Y = 130;

type TaskNodeData = { task: Task; selected: boolean };

function TaskNode({ data }: NodeProps) {
  const { task, selected } = data as unknown as TaskNodeData;
  const Icon = ROLE_ICONS[task.role] ?? FileText;
  const isRunning = task.status === 'running';
  const border =
    task.status === 'done'
      ? 'border-emerald-700/60'
      : task.status === 'running'
        ? 'border-amber-500/70 animate-[pulse_2s_infinite]'
        : task.status === 'failed'
          ? 'border-rose-700/70'
          : task.status === 'skipped'
            ? 'border-zinc-800'
            : 'border-hub-border';

  return (
    <div
      className={`rounded-xl border bg-hub-panel2 px-3 py-2.5 shadow-lg transition-shadow ${border} ${selected ? 'ring-2 ring-indigo-500/60' : ''}`}
      style={{ width: NODE_W, height: NODE_H }}
    >
      <Handle type="target" position={Position.Top} className="!bg-indigo-500 !w-1.5 !h-1.5 !border-0" />
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-800">
          <Icon className="h-3.5 w-3.5 text-zinc-300" />
        </span>
        <Dot status={task.status} />
        <span className="ml-auto text-[10px] font-medium uppercase tracking-wider text-zinc-500">{task.role.replace('_', '-')}</span>
      </div>
      <div className="mt-1.5 line-clamp-2 text-[12px] font-medium leading-snug text-zinc-100">{task.title}</div>
      <div className="mt-1 flex items-center gap-2 text-[10px] text-zinc-500">
        <span className="truncate">{task.providerName ?? 'unassigned'}</span>
        <span className="ml-auto flex items-center gap-1.5">
          {task.attempts > 1 && (
            <span className="inline-flex items-center gap-0.5 text-amber-400">
              <AlertTriangle className="h-3 w-3" />
              {task.attempts}
            </span>
          )}
          {task.status === 'done' && <CircleCheck className="h-3 w-3 text-emerald-400" />}
          <span>{fmtCost(task.cost)}</span>
        </span>
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-indigo-500 !w-1.5 !h-1.5 !border-0" />
    </div>
  );
}

const nodeTypes = { task: TaskNode };

export function FlowGraph({
  tasks,
  selectedId,
  onSelect,
  className = ''
}: {
  tasks: Task[];
  selectedId?: string;
  onSelect?: (taskId: string) => void;
  className?: string;
}) {
  const { nodes, edges } = useMemo(() => {
    const byKey = new Map(tasks.map((t) => [t.key, t]));
    // wave layout
    const done = new Set<string>();
    const waves: string[][] = [];
    let remaining = tasks.map((t) => t.key);
    while (remaining.length) {
      const wave = remaining.filter((k) => {
        const t = byKey.get(k)!;
        return t.dependsOn.every((d) => !byKey.has(d) || done.has(d));
      });
      if (!wave.length) {
        waves.push(remaining);
        break;
      }
      waves.push(wave);
      wave.forEach((k) => done.add(k));
      remaining = remaining.filter((k) => !done.has(k));
    }

    const nodes: Node[] = [];
    const levelByNode = new Map<string, number>();
    waves.forEach((wave, level) => {
      const rowWidth = wave.length * NODE_W + (wave.length - 1) * GAP_X;
      wave.forEach((key, i) => {
        const t = byKey.get(key)!;
        levelByNode.set(key, level);
        nodes.push({
          id: key,
          type: 'task',
          position: { x: -rowWidth / 2 + i * (NODE_W + GAP_X), y: level * GAP_Y },
          data: { task: t, selected: t.id === selectedId },
          draggable: false
        });
      });
    });

    const edges: Edge[] = [];
    for (const t of tasks) {
      for (const dep of t.dependsOn) {
        edges.push({
          id: `${dep}->${t.key}`,
          source: dep,
          target: t.key,
          animated: t.status === 'running' || t.status === 'pending',
          style: {
            stroke: t.status === 'done' ? '#10b981' : t.status === 'running' ? '#f59e0b' : '#3f4658',
            strokeWidth: 1.6
          }
        });
      }
    }
    return { nodes, edges };
  }, [tasks, selectedId]);

  return (
    <div className={className}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={(_e, node) => {
          const t = tasks.find((x) => x.key === node.id);
          if (t && onSelect) onSelect(t.id);
        }}
        fitView
        fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
        minZoom={0.35}
        maxZoom={1.4}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        zoomOnDoubleClick={false}
      >
        <Background color="#1f2534" gap={18} size={1} />
        <Controls showInteractive={false} className="!border-hub-border !bg-hub-panel" />
      </ReactFlow>
    </div>
  );
}
