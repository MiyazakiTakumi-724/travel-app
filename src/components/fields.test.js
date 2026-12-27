import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/guestActions", () => ({}));
vi.mock("@/app/invite/[token]/actions", () => ({}));
const { default: InviteChoice } = await import("@/app/invite/[token]/InviteChoice");

describe("入力欄", () => {
  it("欄の中に例を書かない（入力済みに見えたり、何の欄か分からなくなったりするため）。金額の 0 だけは残す", () => {
    const files = readdirSync("src", { recursive: true }).filter((f) => f.endsWith(".js") && !f.includes(".test."));
    const placeholders = files.flatMap((f) => [...readFileSync(join("src", f), "utf8").matchAll(/placeholder=(\S+)/g)].map((m) => m[1]));
    expect(placeholders).toEqual(['"0"']);
  });

  it("ゲストで参加するときの名前の欄に、見出しを付ける", () => {
    const html = renderToStaticMarkup(<InviteChoice inviteToken="t" projectTitle="バーベキュー" details={{ participants: [], memberCount: 1 }} signInAction={() => {}} />);
    expect(html).toMatch(/<label[^>]*><span[^>]*>ニックネーム<\/span><input[^>]*name="nickname"/);
  });
});
