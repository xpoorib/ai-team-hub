import { defineConfig } from 'vitest/config';

process.env.NODE_ENV = 'test';
process.env.MOCK_DELAY_MS = '0';
process.env.APP_SECRET = process.env.APP_SECRET || 'test-secret-0123456789abcdef0123';
// The mock researcher should demonstrate the tool loop in tests; tavily without
// a key means the search backend resolves to "not configured" (no network calls).
process.env.SEARCH_PROVIDER = 'tavily';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    // node:sqlite is a fresh builtin; vitest's resolver must not try to bundle it
    server: {
      deps: {
        external: [/^node:/]
      }
    }
  }
});
