'use client';

import type { ReactNode, ButtonHTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes, SelectHTMLAttributes } from 'react';

export function Button({
  children,
  variant = 'default',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'danger' | 'ghost' | 'subtle'; size?: 'sm' | 'md' }) {
  const variants: Record<string, string> = {
    default: 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700',
    primary: 'bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-500/60 shadow-[0_0_20px_-8px_rgba(99,102,241,0.7)]',
    danger: 'bg-rose-950 hover:bg-rose-900 text-rose-200 border border-rose-800/70',
    ghost: 'bg-transparent hover:bg-zinc-800/60 text-zinc-300 border border-transparent',
    subtle: 'bg-zinc-900/60 hover:bg-zinc-800 text-zinc-300 border border-hub-border'
  };
  const sizes: Record<string, string> = { sm: 'px-2.5 py-1 text-xs gap-1', md: 'px-3.5 py-1.5 text-sm gap-1.5' };
  return (
    <button
      className={`inline-flex items-center justify-center rounded-lg font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-hub-border bg-hub-panel ${className}`}>{children}</div>;
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full rounded-lg border border-hub-border bg-zinc-950/70 px-3 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none focus:border-indigo-500/70 focus:ring-1 focus:ring-indigo-500/30 ${className}`}
      {...props}
    />
  );
}

export function Textarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`w-full rounded-lg border border-hub-border bg-zinc-950/70 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none focus:border-indigo-500/70 focus:ring-1 focus:ring-indigo-500/30 ${className}`}
      {...props}
    />
  );
}

export function Select({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`w-full rounded-lg border border-hub-border bg-zinc-950/70 px-2.5 py-1.5 text-sm text-zinc-100 outline-none focus:border-indigo-500/70 ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}

export function Label({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`text-xs font-medium uppercase tracking-wider text-zinc-400 ${className}`}>{children}</span>;
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 rounded-lg border border-hub-border bg-zinc-950/40 px-3 py-2 text-left hover:border-zinc-600">
      <span>
        <span className="block text-sm text-zinc-200">{label}</span>
        {hint && <span className="block text-xs text-zinc-500">{hint}</span>}
      </span>
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-indigo-500' : 'bg-zinc-700'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-6 backdrop-blur-sm" onClick={onClose}>
      <div
        className={`mt-10 w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-xl border border-hub-border bg-hub-panel shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-hub-border px-5 py-3">
          <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
          <button onClick={onClose} className="text-zinc-500 hover:text-zinc-200">
            ✕
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return <span className={`inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-500 border-t-transparent ${className}`} />;
}

export function EmptyState({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-hub-border px-6 py-14 text-center">
      {icon && <div className="text-zinc-600">{icon}</div>}
      <div className="text-sm font-medium text-zinc-300">{title}</div>
      {hint && <div className="max-w-md text-xs text-zinc-500">{hint}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-zinc-800 text-zinc-400 border-zinc-700',
  queued: 'bg-sky-950 text-sky-300 border-sky-800',
  planning: 'bg-violet-950 text-violet-300 border-violet-800',
  running: 'bg-amber-950 text-amber-300 border-amber-800',
  streaming: 'bg-violet-950 text-violet-300 border-violet-800',
  done: 'bg-emerald-950 text-emerald-300 border-emerald-800',
  completed: 'bg-emerald-950 text-emerald-300 border-emerald-800',
  failed: 'bg-rose-950 text-rose-300 border-rose-800',
  paused: 'bg-orange-950 text-orange-300 border-orange-800',
  blocked: 'bg-red-950 text-red-300 border-red-900',
  skipped: 'bg-zinc-900 text-zinc-500 border-zinc-700',
  cancelled: 'bg-zinc-900 text-zinc-400 border-zinc-700'
};

const STATUS_DOTS: Record<string, string> = {
  pending: 'bg-zinc-500',
  queued: 'bg-sky-400',
  planning: 'bg-violet-400',
  running: 'bg-amber-400 animate-pulse',
  streaming: 'bg-violet-400 animate-pulse',
  done: 'bg-emerald-400',
  completed: 'bg-emerald-400',
  failed: 'bg-rose-400',
  paused: 'bg-orange-400',
  blocked: 'bg-red-500',
  skipped: 'bg-zinc-600',
  cancelled: 'bg-zinc-500'
};

export function StatusPill({ status, dotOnly }: { status: string; dotOnly?: boolean }) {
  if (dotOnly) return <span className={`inline-block h-2.5 w-2.5 rounded-full ${STATUS_DOTS[status] ?? 'bg-zinc-500'}`} />;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[status] ?? 'bg-zinc-800 text-zinc-300 border-zinc-700'}`}>
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${STATUS_DOTS[status] ?? 'bg-zinc-500'}`} />
      {status}
    </span>
  );
}

export function Dot({ status }: { status: string }) {
  return <span className={`inline-block h-2 w-2 rounded-full ${STATUS_DOTS[status] ?? 'bg-zinc-500'}`} />;
}

const ROLE_COLORS: Record<string, string> = {
  chief_orchestrator: 'text-purple-300 bg-purple-950/60 border-purple-800/60',
  project_manager: 'text-indigo-300 bg-indigo-950/60 border-indigo-800/60',
  planner: 'text-violet-300 bg-violet-950/60 border-violet-800/60',
  researcher: 'text-sky-300 bg-sky-950/60 border-sky-800/60',
  fact_checker: 'text-teal-300 bg-teal-950/60 border-teal-800/60',
  software_architect: 'text-cyan-300 bg-cyan-950/60 border-cyan-800/60',
  frontend_developer: 'text-sky-300 bg-sky-950/60 border-sky-800/60',
  backend_developer: 'text-blue-300 bg-blue-950/60 border-blue-800/60',
  android_developer: 'text-green-300 bg-green-950/60 border-green-800/60',
  uiux_designer: 'text-pink-300 bg-pink-950/60 border-pink-800/60',
  database_engineer: 'text-teal-300 bg-teal-950/60 border-teal-800/60',
  qa_engineer: 'text-amber-300 bg-amber-950/60 border-amber-800/60',
  security_auditor: 'text-red-300 bg-red-950/60 border-red-800/60',
  code_reviewer: 'text-orange-300 bg-orange-950/60 border-orange-800/60',
  technical_writer: 'text-emerald-300 bg-emerald-950/60 border-emerald-800/60',
  data_analyst: 'text-fuchsia-300 bg-fuchsia-950/60 border-fuchsia-800/60',
  creative_agent: 'text-rose-300 bg-rose-950/60 border-rose-800/60',
  deployment_engineer: 'text-lime-300 bg-lime-950/60 border-lime-800/60',
  coder: 'text-amber-300 bg-amber-950/60 border-amber-800/60',
  reviewer: 'text-rose-300 bg-rose-950/60 border-rose-800/60',
  designer: 'text-pink-300 bg-pink-950/60 border-pink-800/60',
  writer: 'text-emerald-300 bg-emerald-950/60 border-emerald-800/60'
};

export function RoleBadge({ role }: { role: string }) {
  const label = role.replace(/_/g, ' ');
  return <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${ROLE_COLORS[role] ?? 'text-zinc-300 bg-zinc-800 border-zinc-700'}`}>{label}</span>;
}
