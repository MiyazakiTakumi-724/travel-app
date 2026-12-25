import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { testDatabaseUrl } from "./databaseUrl.mjs";

// テスト専用のDBを用意する（なければ作られる）。本番と同じマイグレーションを適用する
export default function setup() {
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    // うまくいったときは何も出さない（失敗したときは、内容がエラーに入る）
    stdio: "pipe",
  });
}
