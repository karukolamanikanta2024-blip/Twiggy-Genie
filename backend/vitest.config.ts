import { defineConfig } from 'vitest/config';

const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://twiggy:twiggy@127.0.0.1:5432/twiggy_test';

export default defineConfig({
  test: {
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    env: {
      DATABASE_URL: testDatabaseUrl,
      BCRYPT_COST: '4',
      SIM_SECONDS_PER_MINUTE: '60',
      // Tests must never depend on, or leak, a real key.
      GEMINI_API_KEY: '',
      GOOGLE_API_KEY: '',
    },
  },
});
