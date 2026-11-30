import { beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map();
const requestHeaders = new Map();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined),
    getAll: () => [...cookieJar].map(([name, value]) => ({ name, value })),
    set: (name, value) => cookieJar.set(name, value),
    delete: (name) => cookieJar.delete(name),
  }),
  headers: async () => ({ get: (name) => requestHeaders.get(name) ?? null }),
}));

const db = {};
let findUniqueCalls = 0;
vi.mock("@/lib/prisma", () => {
  const matches = (row, where = {}) =>
    Object.entries(where).every(([key, cond]) => {
      if (cond && typeof cond === "object" && "in" in cond) return cond.in.includes(row[key]);
      return row[key] === cond;
    });
  return {
    prisma: {
      participant: {
        findUnique: async ({ where }) => {
          findUniqueCalls++;
          return db.participants.find((p) => matches(p, where)) ?? null;
        },
        findMany: async ({ where }) => db.participants.filter((p) => matches(p, where)),
        update: async ({ where, data }) => Object.assign(db.participants.find((p) => p.id === where.id), data),
      },
      project: {
        findMany: async ({ where }) =>
          db.projects
            .filter((p) => matches(p, where))
            .sort((a, b) => b.createdAt - a.createdAt),
      },
    },
  };
});

const { listBrowserGuestProjects } = await import("./guestSession");
const { hashGuestCode, legacyHashGuestCode, guestCookieName } = await import("./guestCode");

beforeEach(() => {
  cookieJar.clear();
  requestHeaders.clear();
  findUniqueCalls = 0;
  db.projects = [
    { id: "p1", title: "沖縄旅行", destination: "那覇", startDate: "", endDate: "", days: 3, tentativeStart: null, createdAt: 100 },
    { id: "p2", title: "京都旅行", destination: "京都", startDate: "", endDate: "", days: 2, tentativeStart: null, createdAt: 200 },
    { id: "p3", title: "退会済み", destination: "", startDate: "", endDate: "", days: null, tentativeStart: null, createdAt: 300 },
  ];
  db.participants = [
    { id: "g1", projectId: "p1", name: "たろう", guestCodeHash: hashGuestCode("K7QM3XRP4N"), retired: false },
    { id: "g2", projectId: "p2", name: "はなこ", guestCodeHash: legacyHashGuestCode("M9PN4WRT2K"), retired: false },
    { id: "g3", projectId: "p3", name: "ぬけた", guestCodeHash: hashGuestCode("ABCD234567"), retired: true },
  ];
});

describe("listBrowserGuestProjects", () => {
  it("有効なゲスト Cookie のプロジェクトを一括取得し、新しい順・除外・退会済み除外で返す", async () => {
    cookieJar.set(guestCookieName("p1"), "K7QM3XRP4N");
    cookieJar.set(guestCookieName("p2"), "M9PN4WRT2K");
    cookieJar.set(guestCookieName("p3"), "ABCD234567"); // retired: true
    cookieJar.set(guestCookieName("p4"), "INVALID");
    cookieJar.set("other_cookie", "ignored");

    const list = await listBrowserGuestProjects();

    expect(list.map((p) => [p.id, p.nickname])).toEqual([
      ["p2", "はなこ"],
      ["p1", "たろう"],
    ]);
    // Cookie ごとに findUnique を連発しない（一括取得）
    expect(findUniqueCalls).toBe(0);
    // 旧ハッシュは新ハッシュに置き換わる
    expect(db.participants.find((p) => p.id === "g2").guestCodeHash).toBe(hashGuestCode("M9PN4WRT2K"));

    const filtered = await listBrowserGuestProjects({ exceptProjectIds: ["p2"] });
    expect(filtered.map((p) => p.id)).toEqual(["p1"]);
  });
});
