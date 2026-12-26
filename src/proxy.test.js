import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

const run = (init) => {
  const response = proxy(new NextRequest("https://example.com/projects", init));
  const csp = response.headers.get("content-security-policy");
  const directives = Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));
  return { response, csp, directives };
};

describe("Content-Security-Policy", () => {
  it("スクリプトは、リクエストごとに変わる番号（nonce）が付いたものだけを動かす", () => {
    const first = run().directives["script-src"];
    const second = run().directives["script-src"];
    const nonce = first.find((value) => value.startsWith("'nonce-"));
    expect(nonce).toMatch(/^'nonce-[A-Za-z0-9+/=]{20,}'$/);
    expect(second).not.toContain(nonce);
    // 埋め込まれたスクリプトや eval を許さない
    expect(first).not.toContain("'unsafe-inline'");
    expect(first).not.toContain("'unsafe-eval'");
  });

  it("Next.js が自分のスクリプトに番号を付けられるよう、同じ内容をリクエストにも入れる", () => {
    const { response, csp } = run();
    expect(response.headers.get("x-middleware-request-content-security-policy")).toBe(csp);
  });

  it("画面が自分のスクリプトに付けられるよう、番号だけもリクエストに入れる（外から送られた値は使わない）", () => {
    const { response, directives } = run({ headers: { "x-nonce": "from-outside" } });
    const nonce = response.headers.get("x-middleware-request-x-nonce");
    expect(directives["script-src"]).toContain(`'nonce-${nonce}'`);
  });

  it("画面が使う外部は、フォント（Google Fonts）と、ログインの移動先（Google）だけ", () => {
    const { csp, directives } = run();
    expect([...new Set(csp.match(/https:\/\/[^\s;]+/g))].sort()).toEqual([
      "https://accounts.google.com",
      "https://fonts.googleapis.com",
      "https://fonts.gstatic.com",
    ]);
    expect(directives["default-src"]).toEqual(["'self'"]);
    expect(directives["frame-ancestors"]).toEqual(["'none'"]);
    expect(directives["object-src"]).toEqual(["'none'"]);
    expect(directives["base-uri"]).toEqual(["'none'"]);
  });

  it("開発中だけ、React と画面の自動更新に必要なものを許す", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(run().directives["script-src"]).toContain("'unsafe-eval'");
    vi.unstubAllEnvs();
  });
});
