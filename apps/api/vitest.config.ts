import { defineConfig } from "vitest/config";

export const TEST_DB_PORT = 54330;

export default defineConfig({
  test: {
    globalSetup: ["test/global-setup.ts"],
    env: {
      NODE_ENV: "test",
      DATABASE_URL: `postgresql://messmate:messmate-test@localhost:${TEST_DB_PORT}/messmate_test`,
      JWT_SECRET: "test-only-secret-test-only-secret-1234",
    },
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
