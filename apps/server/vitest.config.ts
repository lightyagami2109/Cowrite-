import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // A real Postgres is shared by all files, so run them one at a time there.
    fileParallelism: !process.env.TEST_DATABASE_URL,
    testTimeout: 15_000,
  },
});
