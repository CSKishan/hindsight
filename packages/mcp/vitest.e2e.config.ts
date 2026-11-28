import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'mcp-e2e',
    include: ['test/**/*.e2e.ts'],
    testTimeout: 600_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
