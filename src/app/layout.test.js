import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-nonce": "test-nonce" }) }));
const { default: RootLayout } = await import("./layout");

const render = async () => renderToStaticMarkup(await RootLayout({ children: "本文" }));
const fontScript = (html) => html.match(/<script nonce="test-nonce">([\s\S]*?)<\/script>/)?.[1];

describe("フォントの読み込み", () => {
  it("フォントを待たずに画面を表示する（読み終わるまで表示を止めるスタイルシートを置かない）", async () => {
    expect(await render()).not.toMatch(/<link[^>]*rel="stylesheet"/);
  });

  it("CSP の番号（nonce）が付いたスクリプトで読み、読み終わったら画面に使う", async () => {
    const code = fontScript(await render());
    expect(code).toBeTruthy();

    const added = [];
    new Function("document", code)({ createElement: () => ({}), head: { append: (el) => added.push(el) } });
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ rel: "stylesheet", media: "print" });
    expect(added[0].href).toMatch(/^https:\/\/fonts\.googleapis\.com\/css2\?/);
    added[0].onload();
    expect(added[0].media).toBe("all");
  });

  it("読み込んでいない太さを、画面で使わない（400 と 700、見出しは 800 だけ）", async () => {
    const files = readdirSync("src", { recursive: true }).filter((f) => /\.(js|css)$/.test(f) && !f.includes(".test."));
    const used = files.filter((f) => /\bfont-(thin|extralight|light|medium|semibold|extrabold|black)\b/.test(readFileSync(join("src", f), "utf8")));
    expect(used).toEqual([]);
    const href = fontScript(await render()) ?? "";
    expect([...href.matchAll(/family=([^:]+):wght@([\d;]+)/g)].map((m) => [m[1], m[2]])).toEqual([
      ["M+PLUS+1", "800"],
      ["Barlow+Semi+Condensed", "700"],
      ["Zen+Kaku+Gothic+New", "400;700"],
    ]);
  });
});
