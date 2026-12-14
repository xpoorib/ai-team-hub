'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Bot, LogIn, UserPlus } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Button, Card, Input, Label } from '@/components/ui';
import type { SessionUser } from '@/lib/types';

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}

function LoginInner() {
  const params = useSearchParams();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [registered, setRegistered] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<{ registered: boolean }>('/auth/config').then((c) => {
      setRegistered(c.registered);
      if (!c.registered) setMode('register'); // first run → create the admin account
    }).catch(() => {});
    // already logged in?
    api.get<{ user: SessionUser | null }>('/auth/me').then((r) => {
      if (r.user) window.location.href = params.get('next') || '/';
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register';
      await api.post(path, { email, password, name: name || undefined });
      window.location.href = params.get('next') || '/';
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <Card className="w-full max-w-md p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600">
            <Bot className="h-6 w-6 text-white" />
          </span>
          <div>
            <h1 className="text-lg font-semibold text-zinc-50">AI Team Hub</h1>
            <p className="text-xs text-zinc-500">
              {mode === 'login' ? 'Sign in to your workforce' : registered ? 'Create an account' : 'Create the owner account'}
            </p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-6 space-y-4">
          {mode === 'register' && (
            <div>
              <Label>Name (optional)</Label>
              <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" autoComplete="name" />
            </div>
          )}
          <div>
            <Label>Email</Label>
            <Input className="mt-1" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoComplete="email" />
          </div>
          <div>
            <Label>Password</Label>
            <Input
              className="mt-1"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'At least 8 characters' : '••••••••'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </div>

          {error && <p className="rounded-lg border border-rose-800/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">{error}</p>}

          <Button type="submit" variant="primary" className="w-full" disabled={busy}>
            {busy ? '…' : mode === 'login' ? <><LogIn className="h-4 w-4" /> Sign in</> : <><UserPlus className="h-4 w-4" /> Create account</>}
          </Button>
        </form>

        <div className="mt-4 text-center text-xs text-zinc-500">
          {mode === 'login' ? (
            <button className="text-indigo-400 hover:text-indigo-300" onClick={() => { setMode('register'); setError(''); }}>
              Create an account
            </button>
          ) : registered ? (
            <button className="text-indigo-400 hover:text-indigo-300" onClick={() => { setMode('login'); setError(''); }}>
              Back to sign in
            </button>
          ) : (
            <span>First account becomes the admin.</span>
          )}
        </div>
      </Card>
    </div>
  );
}
