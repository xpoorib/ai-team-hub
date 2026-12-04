import { BaseAdapter } from './base';
import { type CompletionRequest, type StreamDelta } from '../types';

/** Google Gemini adapter (streamGenerateContent with SSE). */
export class GeminiAdapter extends BaseAdapter {
  readonly kind = 'gemini' as const;

  private url(model: string): string {
    return `${this.assertBaseUrl()}/v1beta/models/${model}:streamGenerateContent?alt=sse`;
  }

  async *stream(req: CompletionRequest): AsyncGenerator<StreamDelta> {
    const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const contents = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const res = await this.fetchOk(
      this.url(req.model),
      {
        method: 'POST',
        signal: req.signal,
        headers: { 'content-type': 'application/json', ...this.authHeaders(), ...this.extraHeaders() },
        body: JSON.stringify({
          contents,
          systemInstruction: system ? { parts: [{ text: system }] } : undefined,
          generationConfig: {
            temperature: req.temperature ?? 0.4,
            maxOutputTokens: req.maxTokens ?? 2048
          }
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
      const parts = json.candidates?.[0]?.content?.parts ?? [];
      for (const p of parts) {
        if (typeof p.text === 'string' && p.text) yield { text: p.text };
      }
      if (json.usageMetadata) {
        usage = { inputTokens: json.usageMetadata.promptTokenCount ?? 0, outputTokens: json.usageMetadata.candidatesTokenCount ?? 0 };
      }
    }
    yield { usage };
  }

  async listModels(): Promise<string[]> {
    const base = this.assertBaseUrl();
    const res = await this.fetchOk(`${base}/v1beta/models`, { headers: { ...this.authHeaders(), ...this.extraHeaders() } }, 15_000);
    const json = (await res.json()) as any;
    return (json.models ?? [])
      .map((m: any) => String(m.name ?? '').replace(/^models\//, ''))
      .filter((m: string) => m && !m.includes('embedding') && !m.includes('aqa'))
      .slice(0, 100);
  }

  protected authHeaders(): Record<string, string> {
    if (this.cfg.oauth?.access_token) return { authorization: `Bearer ${this.cfg.oauth.access_token}` };
    return this.cfg.apiKey ? { 'x-goog-api-key': this.cfg.apiKey } : {};
  }
}
