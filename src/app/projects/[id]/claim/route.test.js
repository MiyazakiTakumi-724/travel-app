import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const session = { current: null };
vi.mock("@/auth", () => ({ auth: async () => session.current }));

const db = {};
vi.mock("@/lib/prisma", () => {
  const matches = (row, where = {}) => Object.entries(where).every(([key, value]) => row[key] === value);
  const prisma = {
    participant: {
      findUnique: async ({ where }) => db.participants.find((p) => matches(p, where)) ?? null,
      findFirst: async ({ where }) => db.participants.find((p) => matches(p, where)) ?? null,
      updateMany: async ({ where, data }) => {
        const matched = db.participants.filter((p) => matches(p, where));
        matched.forEach((p) => Object.assign(p, data));
        return { count: matched.length };
      },
    },
    user: {
      findUnique: async ({ where }) => db.users.find((u) => u.id === where.id) ?? null,
      update: async ({ where, data }) => Object.assign(db.users.find((u) => u.id === where.id), data),
    },
    $transaction: async (run) => run(prisma),
  };
  return { prisma };
});

const { GET } = await import("./route");
const { claimCookieName, guestCookieName, hashGuestCode } = await import("@/lib/guestCode");

const makeRequest = (cookies = {}) => {
  const req = new NextRequest("https://example.com/projects/trip/claim");
  for (const [k, v] of Object.entries(cookies)) req.cookies.set(k, v);
  return req;
};

beforeEach(() => {
  session.current = { user: { id: "u1" } };
  db.users = [{ id: "u1", nickname: null }];
  db.participants = [
    { id: "g1", projectId: "trip", name: "たろう", userId: null, retired: false, guestCodeHash: hashGuestCode("K7QM3XRP4N") },
  ];
});

describe("GET /projects/[id]/claim", () => {
  it("claim Cookie がなければ引き継がず、プロジェクトへ戻す", async () => {
    const res = await GET(makeRequest({ [guestCookieName("trip")]: "K7QM3XRP4N" }), {
      params: Promise.resolve({ id: "trip" }),
    });
    expect(res.headers.get("location")).toBe("https://example.com/projects/trip");
    expect(db.participants[0].userId).toBeNull();
  });

  it("claim Cookie とログインとゲスト Cookie があれば引き継ぎ、両方の Cookie を消す", async () => {
    const res = await GET(
      makeRequest({ [claimCookieName("trip")]: "1", [guestCookieName("trip")]: "K7QM3XRP4N" }),
      { params: Promise.resolve({ id: "trip" }) }
    );
    expect(res.headers.get("location")).toBe("https://example.com/projects/trip?claim=done");
    expect(db.participants[0]).toMatchObject({ userId: "u1", guestCodeHash: null });
    expect(res.cookies.get(claimCookieName("trip"))?.value).toBe("");
    expect(res.cookies.get(guestCookieName("trip"))?.value).toBe("");
  });

  it("すでに同じ Google アカウントが参加済みなら conflict で戻す", async () => {
    db.participants.push({ id: "pExisting", projectId: "trip", name: "まさのり", userId: "u1", retired: false });
    const res = await GET(
      makeRequest({ [claimCookieName("trip")]: "1", [guestCookieName("trip")]: "K7QM3XRP4N" }),
      { params: Promise.resolve({ id: "trip" }) }
    );
    expect(res.headers.get("location")).toBe("https://example.com/projects/trip?claim=conflict");
    expect(db.participants[0].userId).toBeNull();
  });
});
