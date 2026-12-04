'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Bot, GitCompareArrows, LayoutDashboard, ListChecks, Moon, NotebookPen, Play, Server, Settings, Sun, Users, Blocks } from 'lucide-react';

const NAV = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/new', label: 'New team run', icon: Play },
  { href: '/compare', label: 'Compare AIs', icon: GitCompareArrows },
  { href: '/runs', label: 'Runs', icon: ListChecks },
  { href: '/teams', label: 'Teams', icon: Users },
  { href: '/providers', label: 'Providers', icon: Server },
  { href: '/projects', label: 'Projects & memory', icon: NotebookPen },
  { href: '/templates', label: 'Templates', icon: Blocks },
  { href: '/settings', label: 'Settings', icon: Settings }
];

export function Sidebar() {
  const pathname = usePathname();
  const [dark, setDark] = useState(true);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('hub-theme', next ? 'dark' : 'light');
  };

  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-hub-border bg-hub-panel/80 backdrop-blur">
      <Link href="/" className="flex items-center gap-2.5 px-5 py-5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-[0_0_16px_-2px_rgba(139,92,246,0.6)]">
          <Bot className="h-5 w-5 text-white" />
        </span>
        <span>
          <span className="block text-sm font-semibold tracking-tight text-zinc-50">AI Team Hub</span>
          <span className="block text-[10px] text-zinc-500">one prompt · whole team</span>
        </span>
      </Link>

      <nav className="mt-1 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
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

      <div className="border-t border-hub-border px-3 py-3">
        <button onClick={toggleTheme} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200">
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          {dark ? 'Light mode' : 'Dark mode'}
        </button>
      </div>
    </aside>
  );
}
