import { createLogger } from '../util/log';

const log = createLogger('search');

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchBackend {
  name: string;
  search(query: string, count: number): Promise<WebResult[]>;
}

function timeoutFetch(url: string, init: RequestInit, ms = 10_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

/** DuckDuckGo HTML endpoint — no API key required. */
export const duckduckgo: SearchBackend = {
  name: 'duckduckgo',
  async search(query, count) {
    const res = await timeoutFetch('https://html.duckduckgo.com/html/', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'Mozilla/5.0 (compatible; ai-team-hub)' },
      body: new URLSearchParams({ q: query }).toString()
    });
    if (!res.ok) throw new Error(`duckduckgo ${res.status}`);
    const html = await res.text();
    const results: WebResult[] = [];
    const re = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) && results.length < count) {
      const url = decodeDdgUrl(m[1]);
      if (!url) continue;
      results.push({ url, title: stripTags(m[2]), snippet: m[3] ? stripTags(m[3]) : '' });
    }
    return results;
  }
};

/** Tavily API — requires TAVILY_API_KEY. */
export const tavily = (key: string): SearchBackend => ({
  name: 'tavily',
  async search(query, count) {
    const res = await timeoutFetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: key, query, max_results: count })
    });
    if (!res.ok) throw new Error(`tavily ${res.status}`);
    const json = (await res.json()) as any;
    return (json.results ?? []).slice(0, count).map((r: any) => ({ title: r.title, url: r.url, snippet: r.content }));
  }
});

/** Brave Search API — requires BRAVE_API_KEY. */
export const brave = (key: string): SearchBackend => ({
  name: 'brave',
  async search(query, count) {
    const res = await timeoutFetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`, {
      headers: { accept: 'application/json', 'x-subscription-token': key }
    });
    if (!res.ok) throw new Error(`brave ${res.status}`);
    const json = (await res.json()) as any;
    return (json.web?.results ?? []).slice(0, count).map((r: any) => ({ title: r.title, url: r.url, snippet: r.description }));
  }
});

export function resolveSearchBackend(provider: string, keys: { tavily?: string; brave?: string }): SearchBackend | undefined {
  switch (provider) {
    case 'duckduckgo':
      return duckduckgo;
    case 'tavily':
      return keys.tavily ? tavily(keys.tavily) : undefined;
    case 'brave':
      return keys.brave ? brave(keys.brave) : undefined;
    default:
      return undefined;
  }
}

/** Best-effort web search with graceful degradation. */
export async function webSearch(provider: string, keys: { tavily?: string; brave?: string }, query: string, count = 5): Promise<{ results: WebResult[]; note?: string }> {
  const backend = resolveSearchBackend(provider, keys);
  if (!backend) return { results: [], note: 'Web search is not configured. Set SEARCH_PROVIDER (duckduckgo, tavily or brave) in Settings or environment.' };
  try {
    const results = await backend.search(query, count);
    return { results };
  } catch (e) {
    log.warn(`search failed via ${provider}: ${(e as Error).message}`);
    return { results: [], note: `Search backend "${provider}" failed: ${(e as Error).message}` };
  }
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function decodeDdgUrl(href: string): string | undefined {
  try {
    if (href.startsWith('//duckduckgo.com/l/?uddg=')) {
      const u = new URL('https:' + href);
      return u.searchParams.get('uddg') ?? undefined;
    }
    return href.startsWith('http') ? href : undefined;
  } catch {
    return undefined;
  }
}
