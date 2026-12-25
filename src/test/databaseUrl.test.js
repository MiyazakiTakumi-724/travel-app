import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "./databaseUrl.mjs";

describe("testDatabaseUrl（テストで中身を消してよいDBか）", () => {
  it("localhost の、名前が _test で終わるDBだけを使う", () => {
    expect(testDatabaseUrl("postgresql://u:p@localhost:5432/app_test")).toBe("postgresql://u:p@localhost:5432/app_test");
    expect(testDatabaseUrl("postgresql://u:p@127.0.0.1:5432/app_test?schema=public")).toContain("app_test");
  });

  it("開発用のDBや、ほかのサーバーのDBは使わない", () => {
    for (const url of [
      "postgresql://u:p@localhost:5432/travelproj",
      "postgresql://u:p@db.example.com/app_test",
      "postgresql://u:p@localhost.example.com/app_test",
      "postgresql://u:p@db.example.com/app?x=localhost_test",
    ]) {
      expect(() => testDatabaseUrl(url)).toThrow("_test で終わるDB");
    }
  });
});
