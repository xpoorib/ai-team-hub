import { BaseAdapter } from './base';
import { type CompletionRequest, type StreamDelta } from '../types';

/** Anthropic Messages API adapter (streaming SSE). */
export class AnthropicAdapter extends BaseAdapter {
  readonly kind = 'anthropic' as const;

  private url(): string {
    return `${this.assertBaseUrl()}/v1/messages`;
  }

  async *stream(req: CompletionRequest): AsyncGenerator<StreamDelta> {
    const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const messages = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
    const res = await this.fetchOk(
      this.url(),
      {
        method: 'POST',
        signal: req.signal,
        headers: {
          'content-type': 'application/json',
          'anthropic-version': '2023-06-01',
          ...this.authHeaders(),
          ...this.extraHeaders()
        },
        body: JSON.stringify({
          model: req.model,
          system: system || undefined,
          messages,
          temperature: req.temperature ?? 0.4,
          max_tokens: req.maxTokens ?? 2048,
          stream: true
        })
      },
      30_000
    );
    let usage: StreamDelta['usage'] | undefined;
    for await (const data of this.sseData(res)) {
      let json: any;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta' && json.delta.text) {
        yield { text: json.delta.text };
      } else if (json.type === 'message_start' && json.message?.usage) {
        usage = {
          inputTokens: json.message.usage.input_tokens ?? 0,
          outputTokens: usage?.outputTokens ?? 0
        };
      } else if (json.type === 'message_delta' && json.usage) {
        usage = { inputTokens: usage?.inputTokens ?? 0, outputTokens: json.usage.output_tokens ?? 0 };
      } else if (json.type === 'error') {
        throw new Error(json.error?.message ?? 'anthropic stream error');
      }
    }
    yield { usage };
  }

  protected authHeaders(): Record<string, string> {
    return this.cfg.apiKey ? { 'x-api-key': this.cfg.apiKey } : {};
  }

  async listModels(): Promise<string[]> {
    try {
      const res = await this.fetchOk(`${this.assertBaseUrl()}/v1/models`, { headers: { ...this.authHeaders(), ...this.extraHeaders() } }, 15_000);
      const json = (await res.json()) as any;
      return (json.data ?? []).map((m: any) => m.id).filter(Boolean).slice(0, 100);
    } catch {
      // fall back to a static, known-good list if the endpoint is unavailable
      return ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'];
    }
  }
}
