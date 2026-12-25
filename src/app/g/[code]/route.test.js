import { beforeEach, describe, expect, it, vi } from "vitest";

const requestHeaders = new Map();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name) => requestHeaders.get(name) ?? null }),
  cookies: async () => ({}),
}));

const db = {};
vi.mock("@/lib/prisma", () => {
  const matches = (row, where = {}) =>
    Object.entries(where).every(([key, cond]) =>
      cond && typeof cond === "object" && "gte" in cond
        ? row[key] >= cond.gte
        : cond && typeof cond === "object" && "lt" in cond
          ? row[key] < cond.lt
          : row[key] === cond
    );
  return {
    prisma: {
      participant: {
        findUnique: async ({ where }) => db.participants.find((p) => matches(p, where)) ?? null,
      },
      guestCodeAttempt: {
        count: async ({ where }) => db.attempts.filter((a) => matches(a, where)).length,
        create: async ({ data }) => {
          const row = { id: `attempt-${db.attempts.length + 1}`, createdAt: new Date(), ...data };
          db.attempts.push(row);
          return row;
        },
        deleteMany: async ({ where }) => {
          db.attempts = db.attempts.filter((a) => !matches(a, where));
        },
      },
    },
  };
});

const { GET } = await import("./route");
const { hashGuestCode, guestCookieName } = await import("@/lib/guestCode");

beforeEach(() => {
  requestHeaders.clear();
  requestHeaders.set("x-forwarded-for", "203.0.113.1");
  db.participants = [
    { id: "g1", projectId: "trip", guestCodeHash: hashGuestCode("K7QM3XRP4N"), retired: false },
  ];
  db.attempts = [];
});

describe("GET /g/[code]", () => {
  it("正しいコードならゲスト Cookie を付けてプロジェクトへリダイレクトする", async () => {
    const res = await GET(new Request("https://example.com/g/k7qm3-xrp4n"), {
      params: Promise.resolve({ code: "k7qm3-xrp4n" }),
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://example.com/projects/trip");
    expect(res.cookies.get(guestCookieName("trip"))?.value).toBe("K7QM3XRP4N");
    // 正しいコードは、入力ミスの回数に入れない
    expect(db.attempts).toHaveLength(0);
  });

  it("無効なコードならエラー付きトップへリダイレクトし、試行を記録する", async () => {
    const res = await GET(new Request("https://example.com/g/WRONG-CODE2"), {
      params: Promise.resolve({ code: "WRONG-CODE2" }),
    });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://example.com/?guest=invalid");
    expect(db.attempts).toHaveLength(1);
  });
});
