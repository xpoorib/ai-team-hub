export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
    credentials: 'include',
    ...init
  });
  const text = await res.text();
  const body = text ? (JSON.parse(text) as unknown) : undefined;
  if (!res.ok) {
    const message = (body as { error?: string } | undefined)?.error ?? `Request failed (${res.status})`;
    if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/')) {
      // session expired or missing — bounce to login (keep the current path)
      const here = window.location.pathname + window.location.search;
      if (here !== '/login') window.location.href = `/login?next=${encodeURIComponent(here)}`;
    }
    throw new ApiError(res.status, message);
  }
  return body as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  upload: async <T>(path: string, file: File, fields?: Record<string, string>): Promise<T> => {
    const form = new FormData();
    if (fields) for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', file);
    const res = await fetch(`/api/v1${path}`, { method: 'POST', body: form, credentials: 'include' });
    const body = await res.json();
    if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? 'Upload failed');
    return body as T;
  }
};

export function fileUrl(path: string): string {
  return `/api/v1${path}`;
}
