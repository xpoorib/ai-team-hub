import type { ProviderKind } from './types';

export interface ProviderPreset {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl?: string;
  local?: boolean;
  needsKey: boolean;
  models: string[];
  defaultModel?: string;
  description: string;
  docsUrl?: string;
}

export const PRESETS: ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    kind: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o3-mini'],
    defaultModel: 'gpt-4o',
    description: 'OpenAI API (also works for any OpenAI-compatible gateway).',
    docsUrl: 'https://platform.openai.com/api-keys'
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    needsKey: true,
    models: ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-opus-latest'],
    defaultModel: 'claude-3-7-sonnet-latest',
    description: 'Anthropic Messages API.',
    docsUrl: 'https://console.anthropic.com/settings/keys'
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    kind: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    needsKey: true,
    models: ['gemini-2.0-flash', 'gemini-1.5-pro', 'gemini-1.5-flash'],
    defaultModel: 'gemini-2.0-flash',
    description: 'Google AI Studio API key or OAuth.',
    docsUrl: 'https://aistudio.google.com/apikey'
  },
  {
    id: 'groq',
    label: 'Groq',
    kind: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    needsKey: true,
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'mixtral-8x7b-32768'],
    defaultModel: 'llama-3.3-70b-versatile',
    description: 'Ultra-fast inference on open models (OpenAI-compatible).',
    docsUrl: 'https://console.groq.com/keys'
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    kind: 'openai',
    baseUrl: 'https://api.perplexity.ai',
    needsKey: true,
    models: ['sonar', 'sonar-pro', 'sonar-reasoning'],
    defaultModel: 'sonar',
    description: 'Perplexity online models with web citations (OpenAI-compatible).',
    docsUrl: 'https://www.perplexity.ai/settings/api'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    kind: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    needsKey: true,
    models: ['openai/gpt-4o', 'anthropic/claude-3.7-sonnet', 'meta-llama/llama-3.3-70b-instruct', 'google/gemini-2.0-flash-001'],
    defaultModel: 'openai/gpt-4o',
    description: 'One key, hundreds of models (OpenAI-compatible).',
    docsUrl: 'https://openrouter.ai/keys'
  },
  {
    id: 'nvidia-nim',
    label: 'NVIDIA NIM',
    kind: 'openai',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    needsKey: true,
    models: ['meta/llama-3.1-70b-instruct', 'meta/llama-3.1-8b-instruct', 'mistralai/mistral-large-2-instruct'],
    defaultModel: 'meta/llama-3.1-70b-instruct',
    description: 'NVIDIA NIM inference endpoints (OpenAI-compatible).',
    docsUrl: 'https://build.nvidia.com/'
  },
  {
    id: 'together',
    label: 'Together AI',
    kind: 'openai',
    baseUrl: 'https://api.together.xyz/v1',
    needsKey: true,
    models: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-Coder-32B-Instruct', 'deepseek-ai/DeepSeek-R1'],
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    description: 'Together AI — open and frontier models (OpenAI-compatible).',
    docsUrl: 'https://api.together.ai/settings/api-keys'
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    kind: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    needsKey: true,
    models: ['deepseek-chat', 'deepseek-reasoner'],
    defaultModel: 'deepseek-chat',
    description: 'DeepSeek V3 chat and R1 reasoner (OpenAI-compatible).',
    docsUrl: 'https://platform.deepseek.com/api_keys'
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    kind: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    needsKey: true,
    models: ['mistral-large-latest', 'mistral-small-latest', 'codestral-latest'],
    defaultModel: 'mistral-large-latest',
    description: 'Mistral large, small and codestral models (OpenAI-compatible).',
    docsUrl: 'https://console.mistral.ai/api-keys'
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    kind: 'openai',
    baseUrl: 'https://api.cerebras.ai/v1',
    needsKey: true,
    models: ['llama-3.3-70b', 'llama3.1-8b'],
    defaultModel: 'llama-3.3-70b',
    description: 'Cerebras fast inference (OpenAI-compatible).',
    docsUrl: 'https://cloud.cerebras.ai/'
  },
  {
    id: 'fireworks',
    label: 'Fireworks AI',
    kind: 'openai',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    needsKey: true,
    models: ['accounts/fireworks/models/llama-v3p3-70b-instruct', 'accounts/fireworks/models/qwen2p5-coder-32b-instruct'],
    defaultModel: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
    description: 'Fireworks AI fast fine-tuned model serving (OpenAI-compatible).',
    docsUrl: 'https://fireworks.ai/apikeys'
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    kind: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    local: true,
    needsKey: false,
    models: ['llama3.2', 'qwen2.5-coder', 'mistral'],
    defaultModel: 'llama3.2',
    description: 'Local models via Ollama. Data never leaves your machine.',
    docsUrl: 'https://ollama.com'
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (local)',
    kind: 'openai',
    baseUrl: 'http://localhost:1234/v1',
    local: true,
    needsKey: false,
    models: ['local-model'],
    description: 'Local models via LM Studio OpenAI-compatible server.'
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-compatible',
    kind: 'custom',
    needsKey: true,
    models: [],
    description: 'Any OpenAI-compatible endpoint: vLLM, LiteLLM, Azure proxies, corporate gateways.'
  },
  {
    id: 'web-session',
    label: 'Web session connector (experimental)',
    kind: 'web-session',
    needsKey: false,
    models: [],
    description:
      'Bring-your-own gateway for web-based AI services: point the hub at a user-hosted bridge and pass session headers (e.g. Cookie) it should forward.'
  },
  {
    id: 'mock',
    label: 'Mock AI (built-in demo)',
    kind: 'mock',
    needsKey: false,
    models: ['mock-1'],
    defaultModel: 'mock-1',
    description: 'Deterministic simulated provider — demo the full team workflow without any API keys.'
  }
];
