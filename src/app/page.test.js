import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// ログインしていない人が、トップページを開いたときの画面
vi.mock("@/auth", () => ({ auth: async () => null, signIn: async () => {} }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/guestSession", () => ({ listBrowserGuestProjects: async () => [] }));
vi.mock("./guestActions", () => ({ enterGuestCode: async () => {} }));

const { default: Home } = await import("./page");
const render = async (searchParams = {}) => renderToStaticMarkup(await Home({ searchParams: Promise.resolve(searchParams) }));

const ENDED = "このプロジェクトは開けなくなりました";

describe("トップページの案内", () => {
  it("ゲストのコードが使えなくなって移ってきた人に、理由と戻り方を知らせる", async () => {
    const html = await render({ guest: "ended", callbackUrl: "/projects/trip" });
    expect(html).toContain(ENDED);
    expect(html).toMatch(/role="status"/);
    expect(html).toMatch(/削除された/);
    expect(html).toMatch(/新しいコード/);
    // 入力ミスではないので、コードの間違いのエラーは出さない
    expect(html).not.toContain("リンクのコードが見つかりませんでした");
  });

  it("ふつうに開いた人や、コードを間違えた人には出さない", async () => {
    expect(await render()).not.toContain(ENDED);
    expect(await render({ callbackUrl: "/projects/trip" })).not.toContain(ENDED);
    const invalid = await render({ guest: "invalid" });
    expect(invalid).not.toContain(ENDED);
    expect(invalid).toContain("リンクのコードが見つかりませんでした");
  });
});
