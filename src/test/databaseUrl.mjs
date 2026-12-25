// テストで使うDBの接続先。何も指定しなければ、docker compose で起動した PostgreSQL の中の、テスト専用のDBを使う
const DEFAULT_URL = "postgresql://travelproj:travelproj@localhost:5432/travelproj_test";

// テストは中身を全部消してから始めるので、本番や開発用のDBには絶対につながないようにする
export function testDatabaseUrl(url = process.env.TEST_DATABASE_URL || DEFAULT_URL) {
  const { hostname, pathname } = new URL(url);
  if (!["localhost", "127.0.0.1"].includes(hostname) || !pathname.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL には、localhost にある、名前が _test で終わるDBを指定してください");
  }
  return url;
}
