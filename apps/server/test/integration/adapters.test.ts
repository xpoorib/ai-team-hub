import { describe, expect, it } from 'vitest';
import http from 'node:http';
import { OpenAiAdapter } from '../../src/core/adapters/openai';
import { AnthropicAdapter } from '../../src/core/adapters/anthropic';
import { GeminiAdapter } from '../../src/core/adapters/gemini';
import { ProviderError } from '../../src/core/types';

function sseServer(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<{ url: string; close: () => Promise<void>; requests: http.IncomingMessage[] }> {
  const requests: http.IncomingMessage[] = [];
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      requests.push(req);
      handler(req, res);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise<void>((r) => server.close(() => r()))
      });
    });
  });
}

async function collect(adapter: { stream: (req: { messages: Array<{ role: 'system' | 'user'; content: string }>; model: string }) => AsyncIterable<{ text?: string; usage?: { inputTokens: number; outputTokens: number } }> }, messages: Array<{ role: 'system' | 'user'; content: string }> = [{ role: 'user', content: 'hello' }]): Promise<{ text: string; usage?: { inputTokens: number; outputTokens: number } }> {
  let text = '';
  let usage: { inputTokens: number; outputTokens: number } | undefined;
  for await (const d of adapter.stream({ messages, model: 'test-model' })) {
    if (d.text) text += d.text;
    if (d.usage) usage = d.usage;
  }
  return { text, usage };
}

describe('OpenAI-compatible adapter', () => {
  it('parses SSE chat completions and captures usage', async () => {
    const server = await sseServer((req, res) => {
      expect(req.url).toBe('/chat/completions');
      expect(req.headers.authorization).toBe('Bearer sk-test');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hello' } }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: ' world' } }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 12, completion_tokens: 3 } }) + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    const adapter = new OpenAiAdapter({ id: 'p', name: 'OpenAI', kind: 'openai', baseUrl: server.url, apiKey: 'sk-test' });
    const { text, usage } = await collect(adapter);
    expect(text).toBe('Hello world');
    expect(usage).toEqual({ inputTokens: 12, outputTokens: 3 });
    await server.close();
  });

  it('maps 401 to an auth ProviderError', async () => {
    const server = await sseServer((_req, res) => {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Incorrect API key' } }));
    });
    const adapter = new OpenAiAdapter({ id: 'p', name: 'OpenAI', kind: 'openai', baseUrl: server.url, apiKey: 'bad' });
    await expect(collect(adapter)).rejects.toMatchObject({ name: 'ProviderError', kind: 'auth' });
    await server.close();
  });

  it('maps 429 to a rate_limit error with Retry-After', async () => {
    const server = await sseServer((_req, res) => {
      res.writeHead(429, { 'retry-after': '7', 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Rate limit reached' } }));
    });
    const adapter = new OpenAiAdapter({ id: 'p', name: 'OpenAI', kind: 'openai', baseUrl: server.url, apiKey: 'k' });
    await expect(collect(adapter)).rejects.toSatisfy((e: unknown) => (e as ProviderError).kind === 'rate_limit' && (e as ProviderError).retryAfterMs === 7000);
    await server.close();
  });

  it('maps 5xx to a server error', async () => {
    const server = await sseServer((_req, res) => {
      res.writeHead(503);
      res.end('overloaded');
    });
    const adapter = new OpenAiAdapter({ id: 'p', name: 'OpenAI', kind: 'openai', baseUrl: server.url, apiKey: 'k' });
    await expect(collect(adapter)).rejects.toMatchObject({ kind: 'server' });
    await server.close();
  });
});

describe('Anthropic adapter', () => {
  it('parses message SSE events with system extraction', async () => {
    let body = '';
    const server = await sseServer((req, res) => {
      expect(req.headers['x-api-key']).toBe('ak-test');
      expect(req.headers['anthropic-version']).toBe('2023-06-01');
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const parsed = JSON.parse(body);
        expect(parsed.system).toBe('You are terse');
        expect(parsed.messages[0].role).toBe('user');
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: ' + JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 9 } } }) + '\n\n');
        res.write('data: ' + JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi there' } }) + '\n\n');
        res.write('data: ' + JSON.stringify({ type: 'message_delta', usage: { output_tokens: 4 } }) + '\n\n');
        res.end();
      });
    });
    const adapter = new AnthropicAdapter({ id: 'p', name: 'Anthropic', kind: 'anthropic', baseUrl: server.url, apiKey: 'ak-test' });
    const { text, usage } = await collect(adapter, [
      { role: 'system', content: 'You are terse' },
      { role: 'user', content: 'hello' }
    ]);
    expect(text).toBe('Hi there');
    expect(usage).toEqual({ inputTokens: 9, outputTokens: 4 });
    await server.close();
  });
});

describe('Gemini adapter', () => {
  it('parses streamGenerateContent SSE and sends x-goog-api-key', async () => {
    const server = await sseServer((req, res) => {
      expect(req.headers['x-goog-api-key']).toBe('gk-test');
      expect(req.url).toContain(':streamGenerateContent');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemm' }] } }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ini answer' }] } }], usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 3 } }) + '\n\n');
      res.end();
    });
    const adapter = new GeminiAdapter({ id: 'p', name: 'Gemini', kind: 'gemini', baseUrl: server.url, apiKey: 'gk-test' });
    const { text, usage } = await collect(adapter);
    expect(text).toBe('Gemmini answer');
    expect(usage).toEqual({ inputTokens: 6, outputTokens: 3 });
    await server.close();
  });
});
