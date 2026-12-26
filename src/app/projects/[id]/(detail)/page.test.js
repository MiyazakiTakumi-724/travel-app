import { beforeEach, describe, expect, it, vi } from "vitest";

// ログイン状態・Cookie・画面の移動・DB・画面の部品を、テスト用の偽物に差し替える
const session = { current: null };
vi.mock("@/auth", () => ({ auth: async () => session.current }));
const guestCookies = new Map();
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name) => (guestCookies.has(name) ? { value: guestCookies.get(name) } : undefined) }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (path) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { path });
  },
}));
vi.mock("../PaymentsClient", () => ({ default: () => null }));

const db = {};
vi.mock("@/lib/prisma", () => {
  const matches = (row, where) => Object.entries(where).every(([key, value]) => row[key] === value);
  const find = async ({ where }) => db.participants.find((p) => matches(p, where)) ?? null;
  return {
    prisma: {
      participant: { findFirst: find, findUnique: find },
      project: {
        findUnique: async ({ where }) =>
          where.id === "trip"
            ? { id: "trip", title: "沖縄旅行", participants: db.participants.map((p) => ({ ...p, availableDays: [] })), payments: [], itineraryItems: [] }
            : null,
      },
    },
  };
});

const { default: ProjectDetailPage } = await import("./page");
const { guestCookieName, hashGuestCode } = await import("@/lib/guestCode");

const open = (searchParams = {}) =>
  ProjectDetailPage({ params: Promise.resolve({ id: "trip" }), searchParams: Promise.resolve(searchParams) });

beforeEach(() => {
  guestCookies.clear();
  session.current = { user: { id: "user-owner" } };
  db.participants = [
    { id: "pOwner", name: "まさのり", projectId: "trip", userId: "user-owner", isOwner: true, retired: false, guestCodeHash: null },
    { id: "pGuest", name: "さくら", projectId: "trip", userId: null, isOwner: false, retired: false, guestCodeHash: hashGuestCode("K7QM3XRP4N") },
  ];
});

describe("プロジェクトの画面を見られる人", () => {
  it("メンバーには、本人の立場とあわせて表示する", async () => {
    expect((await open()).props).toMatchObject({ currentParticipantId: "pOwner", isOwner: true, isGuest: false });

    session.current = null;
    guestCookies.set(guestCookieName("trip"), "K7QM3XRP4N");
    expect((await open()).props).toMatchObject({ currentParticipantId: "pGuest", isOwner: false, isGuest: true });
  });

  it("ログインしていても、メンバーでなければ見られない（あることも知らせない）", async () => {
    session.current = { user: { id: "outsider" } };
    await expect(open()).rejects.toThrow("NOT_FOUND");
  });

  it("ログインしていなければ、ログインの画面へ移す（開いていたタブに戻れるようにする）", async () => {
    session.current = null;
    const error = await open({ tab: "settle" }).catch((e) => e);
    expect(error.message).toBe("NEXT_REDIRECT");
    expect(decodeURIComponent(error.path)).toContain("/projects/trip?tab=settle");
  });
});

describe("ブラウザに送るデータ", () => {
  it("ゲストのコードのハッシュと、Google のユーザーIDは送らない（ゲストかどうかだけを送る）", async () => {
    const { props } = await open();
    expect(props.project.participants.map((p) => [p.name, p.isGuest])).toEqual([
      ["まさのり", false],
      ["さくら", true],
    ]);
    const sent = JSON.stringify(props);
    expect(sent).not.toContain(hashGuestCode("K7QM3XRP4N"));
    expect(sent).not.toContain("user-owner");
    expect(sent).not.toMatch(/guestCodeHash|userId/);
  });
});
