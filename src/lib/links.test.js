import { describe, expect, it } from "vitest";
import { inviteUrl, personalUrl } from "./links";

// LINE は、この印（openExternalBrowser=1）が付いたリンクを、LINE の中ではなくいつものブラウザ（Safari・Chrome）で開く
describe("送るためのリンク", () => {
  it("招待リンクは、LINE から開いてもいつものブラウザで開く", () => {
    expect(inviteUrl("https://example.com", "abc_-123")).toBe("https://example.com/invite/abc_-123?openExternalBrowser=1");
  });

  it("ゲストの専用リンクも、いつものブラウザで開く", () => {
    expect(personalUrl("https://example.com", "K7QM3-XRP4N")).toBe("https://example.com/g/K7QM3-XRP4N?openExternalBrowser=1");
  });

  it("サイトのURLがまだ分からないとき（サーバーで描画するとき）は空にする", () => {
    expect(inviteUrl("", "abc")).toBe("");
    expect(personalUrl("", "K7QM3-XRP4N")).toBe("");
  });
});
