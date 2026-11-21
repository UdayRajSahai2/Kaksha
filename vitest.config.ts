import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
    // Database test files build their schemas one at a time (an advisory lock in
    // db/test-database.ts), so the last file's beforeAll waits for every other file's
    // migrations; Vitest's 10 s default is too short for a dozen of them on a laptop.
    hookTimeout: 60_000,
  },
});
