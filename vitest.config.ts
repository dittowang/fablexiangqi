import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The engine suites (bench, difficulty gauntlet, search) assert against
    // wall-clock search budgets; running files in parallel workers starves
    // them of CPU and flakes the timing assertions. Serial is deterministic.
    fileParallelism: false,
    testTimeout: 240_000,
  },
});
