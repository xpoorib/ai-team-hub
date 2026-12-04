import { BaseAdapter } from './base';
import { ProviderError, type CompletionRequest, type StreamDelta } from '../types';

/**
 * OpenAI Chat Completions adapter.
 * Also covers every OpenAI-compatible service (Groq, Perplexity, OpenRouter,
 * Ollama, LM Studio, vLLM, LiteLLM, custom gateways) via `baseUrl` + headers.
 */
export class OpenAiAdapter extends BaseAdapter {
  readonly kind = 'openai' as const;

  private url(): string {
    return `${this.assertBaseUrl()}/chat/completions`;
  }

  async *stream(req: CompletionRequest): AsyncGenerator<StreamDelta> {
    const res = await this.fetchOk(
      this.url(),
      {
        method: 'POST',
        signal: req.signal,
        headers: {
          'content-type': 'application/json',
          ...this.authHeaders(),
          ...this.extraHeaders()
        },
        body: JSON.stringify({
          model: req.model,
          messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
          temperature: req.temperature ?? 0.4,
          max_tokens: req.maxTokens ?? 2048,
          stream: true,
          stream_options: { include_usage: true }
        })
      },
      30_000
    );
    // once headers are OK we must not time out the whole stream: rely on req.signal
    let usage: StreamDelta['usage'] | undefined;
    for await (const data of this.sseData(res)) {
      if (data === '[DONE]') break;
      let json: any;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      const text: string | undefined = json.choices?.[0]?.delta?.content;
      if (text) yield { text };
      if (json.usage) usage = { inputTokens: json.usage.prompt_tokens ?? 0, outputTokens: json.usage.completion_tokens ?? 0 };
      if (json.error) throw new ProviderError(`${this.cfg.name} stream error: ${JSON.stringify(json.error)}`, 'server');
    }
    yield { usage: usage ?? undefined };
  }

  protected authHeaders(): Record<string, string> {
    return this.cfg.apiKey ? { authorization: `Bearer ${this.cfg.apiKey}` } : {};
  }

  async listModels(): Promise<string[]> {
    if (!this.cfg.apiKey && !this.isLocal()) return [];
    const res = await this.fetchOk(`${this.assertBaseUrl()}/models`, { headers: { ...this.authHeaders(), ...this.extraHeaders() } }, 15_000);
    const json = (await res.json()) as any;
    const models = (json.data ?? json.models ?? []).map((m: any) => m.id ?? m.name).filter(Boolean);
    return Array.isArray(models) ? models.slice(0, 200) : [];
  }

  private isLocal(): boolean {
    const b = this.cfg.baseUrl ?? '';
    return b.includes('localhost') || b.includes('127.0.0.1');
  }
}
