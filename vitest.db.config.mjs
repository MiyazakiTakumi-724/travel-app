import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { testDatabaseUrl } from "./src/test/databaseUrl.mjs";

// 本物の PostgreSQL を使うテスト（npm run test:db）。
// DB の偽物では確かめられない、同時に操作したときの動きと、Prisma の検索条件の扱いを確かめる
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.db.test.js"],
    globalSetup: ["./src/test/migrateDatabase.mjs"],
    // 同じDBを使うので、ファイルは1つずつ実行する
    fileParallelism: false,
    testTimeout: 30_000,
    env: { AUTH_SECRET: "test-secret", DATABASE_URL: testDatabaseUrl() },
  },
});
