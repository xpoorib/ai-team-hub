'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Bot, GitCompareArrows, LayoutDashboard, ListChecks, Moon, NotebookPen, Play, Server, Settings, Sun,
  Users, Blocks, Bell, Scale, FolderOpen, Coins, ChevronLeft, ChevronRight, LogOut, Activity, X
} from 'lucide-react';
import { api } from '@/lib/api';
import type { Notification, SessionUser } from '@/lib/types';

const NAV = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/new', label: 'New team run', icon: Play },
  { href: '/compare', label: 'Compare AIs', icon: GitCompareArrows },
  { href: '/queue', label: 'Task Queue', icon: ListChecks },
  { href: '/runs', label: 'Runs', icon: Activity },
  { href: '/workforce', label: 'AI Workforce', icon: Users },
  { href: '/teams', label: 'Teams', icon: Blocks },
  { href: '/jury', label: 'AI Jury', icon: Scale },
  { href: '/providers', label: 'Providers', icon: Server },
  { href: '/projects', label: 'Projects & memory', icon: NotebookPen },
  { href: '/files', label: 'Project Files', icon: FolderOpen },
  { href: '/usage', label: 'Usage & costs', icon: Coins },
  { href: '/templates', label: 'Templates', icon: Blocks },
  { href: '/settings', label: 'Settings', icon: Settings }
];

export function Sidebar() {
  const pathname = usePathname();
  const [dark, setDark] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
    // auth state (open mode → user null, no redirect)
    api.get<{ user: SessionUser | null }>('/auth/me').then((r) => setUser(r.user)).catch(() => {});
    loadNotifications();
    const t = setInterval(loadNotifications, 15_000);
    // live notification push
    let ws: WebSocket | null = null;
    try {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      ws.onmessage = (msg) => {
        try {
          const e = JSON.parse(String(msg.data));
          if (e.type === 'notification') setNotifications((prev) => [e.data, ...prev].slice(0, 50));
        } catch { /* ignore */ }
      };
    } catch { /* ignore */ }
    return () => {
      clearInterval(t);
      ws?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadNotifications = () => {
    api.get<Notification[]>('/notifications?limit=30').then((n) => setNotifications(n)).catch(() => {});
  };

  const unread = notifications.filter((n) => !n.read).length;

  const markRead = async (id?: string) => {
    try {
      if (id) await api.post(`/notifications/${id}/read`);
      else await api.post('/notifications/read-all');
      loadNotifications();
    } catch { /* ignore */ }
  };

  const logout = async () => {
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    window.location.href = '/login';
  };

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('hub-theme', next ? 'dark' : 'light');
  };

  if (pathname === '/login') return null;

  return (
    <>
      {/* mobile hamburger */}
      <button
        onClick={() => setMobileOpen(true)}
        className="fixed left-3 top-3 z-40 rounded-lg border border-hub-border bg-hub-panel p-2 text-zinc-400 md:hidden"
        aria-label="Open menu"
      >
        <Bot className="h-5 w-5" />
      </button>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={() => setMobileOpen(false)} />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-hub-border bg-hub-panel/95 backdrop-blur transition-all md:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <Link href="/" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-[0_0_16px_-2px_rgba(139,92,246,0.6)]">
              <Bot className="h-5 w-5 text-white" />
            </span>
            {(
              <span>
                <span className="block text-sm font-semibold tracking-tight text-zinc-50">AI Team Hub</span>
                <span className="block text-[10px] text-zinc-500">autonomous workforce</span>
              </span>
            )}
          </Link>
          <div className="flex items-center gap-1">
            <button
              onClick={() => { setNotifOpen(!notifOpen); }}
              className="relative rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unread > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </button>
            <button
              onClick={() => setMobileOpen(false)}
              className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800/60 md:hidden"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <nav className="mt-1 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                  active ? 'bg-indigo-500/10 text-indigo-300' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="space-y-0.5 border-t border-hub-border px-3 py-3">
          {user && (
            <div className="mb-1 flex items-center justify-between rounded-lg bg-zinc-900/60 px-3 py-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-zinc-300">{user.name || user.email}</div>
                <div className="text-[10px] uppercase tracking-wide text-zinc-500">{user.role}</div>
              </div>
              <button onClick={logout} className="rounded p-1 text-zinc-500 hover:text-rose-400" title="Sign out">
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <button
            onClick={toggleTheme}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
          >
            {dark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
            {dark ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </aside>

      {/* notifications drawer */}
      {notifOpen && (
        <div className="fixed inset-0 z-50" onClick={() => setNotifOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div
            className="absolute right-3 top-3 max-h-[80vh] w-[min(380px,92vw)] overflow-y-auto rounded-xl border border-hub-border bg-hub-panel shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-hub-border px-4 py-3">
              <span className="text-sm font-semibold text-zinc-100">Notifications</span>
              <div className="flex items-center gap-2">
                <button onClick={() => markRead()} className="text-[11px] text-indigo-400 hover:text-indigo-300">mark all read</button>
                <button onClick={() => setNotifOpen(false)} className="text-zinc-500 hover:text-zinc-200"><X className="h-4 w-4" /></button>
              </div>
            </div>
            {notifications.length === 0 ? (
              <p className="p-6 text-center text-xs text-zinc-500">No notifications yet.</p>
            ) : (
              <div className="divide-y divide-hub-border">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => { markRead(n.id); if (n.runId) window.location.href = `/runs/${n.runId}`; }}
                    className={`w-full px-4 py-3 text-left hover:bg-zinc-900/50 ${n.read ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-center gap-2">
                      {!n.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />}
                      <span className="truncate text-sm text-zinc-200">{n.title}</span>
                      <span className="ml-auto shrink-0 text-[10px] text-zinc-600">
                        {new Date(n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-zinc-500">{n.body}</p>}
                    <span className="mt-1 inline-block rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-zinc-500">{n.kind}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
