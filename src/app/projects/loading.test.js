import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

// 一覧と詳細は、それぞれの枠を出す。projects/ に直接 loading.js を置くと、詳細を開いたときに一覧の枠が先に出てしまう
describe.each([
  ["マイプロジェクト", () => import("./(list)/loading")],
  ["プロジェクトの詳細", () => import("./[id]/(detail)/loading")],
])("%s を読み込んでいる間の枠", (_name, load) => {
  it("読み込み中だと分かり、まだ押せないボタンは出さない", async () => {
    const { default: Loading } = await load();
    const html = renderToStaticMarkup(<Loading />);
    expect(html).toMatch(/<[^>]*role="status"[^>]*>読み込み中/);
    expect(html).not.toMatch(/<button|role="tab"/);
  });
});
