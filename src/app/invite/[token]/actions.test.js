import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { current: null };
vi.mock("@/auth", () => ({ auth: async () => session.current }));
vi.mock("next/navigation", () => ({
  redirect: (path) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { path });
  },
}));

const db = {};
vi.mock("@/lib/prisma", () => {
  let seq = 0;
  const prisma = {
    project: {
      findUnique: async ({ where }) => db.projects.find((p) => p.inviteToken === where.inviteToken) ?? null,
    },
    participant: {
      findFirst: async ({ where }) =>
        db.participants.find((p) => p.projectId === where.projectId && p.userId === where.userId) ?? null,
      findMany: async ({ where }) => db.participants.filter((p) => p.projectId === where.projectId && Boolean(p.retired) === where.retired),
      create: async ({ data }) => {
        if (db.participants.some((p) => p.projectId === data.projectId && p.userId === data.userId)) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        const row = { id: `participant-${++seq}`, isOwner: false, retired: false, guestCodeHash: null, ...data };
        db.participants.push(row);
        return row;
      },
    },
    user: {
      update: async ({ where, data }) => Object.assign(db.users.find((u) => u.id === where.id), data),
    },
    $transaction: async (run) => run(prisma),
  };
  return { prisma };
});

const { joinProject, setNicknameAndJoin } = await import("./actions");

const form = (nickname) => {
  const data = new FormData();
  data.append("nickname", nickname);
  return data;
};

const followRedirect = async (promise) => {
  const err = await promise.then(
    () => null,
    (e) => e
  );
  expect(err?.message).toBe("NEXT_REDIRECT");
  return err.path;
};

beforeEach(() => {
  db.projects = [{ id: "trip", title: "沖縄旅行", inviteToken: "valid-token" }];
  db.users = [{ id: "u1", nickname: "たろう" }, { id: "u2", nickname: null }];
  db.participants = [];
  session.current = { user: { id: "u1", nickname: "たろう" } };
});

describe("joinProject", () => {
  it("ニックネームがあるログイン済みユーザーは参加してプロジェクトへ移動する", async () => {
    expect(await followRedirect(joinProject("valid-token"))).toBe("/projects/trip");
    expect(db.participants).toEqual([expect.objectContaining({ projectId: "trip", userId: "u1", name: "たろう" })]);
  });

  it("すでに参加している場合は二重登録せずプロジェクトへ移動する", async () => {
    db.participants.push({ id: "p1", projectId: "trip", userId: "u1", name: "たろう" });
    expect(await followRedirect(joinProject("valid-token"))).toBe("/projects/trip");
    expect(db.participants).toHaveLength(1);
  });

  it("未ログイン・ニックネーム未設定・無効な招待リンクではエラーを返し参加しない", async () => {
    session.current = null;
    expect((await joinProject("valid-token")).error).toBe("ログインし直してください");

    session.current = { user: { id: "u2", nickname: null } };
    expect((await joinProject("valid-token")).error).toBeDefined();

    session.current = { user: { id: "u1", nickname: "たろう" } };
    expect((await joinProject("expired-token")).error).toContain("招待リンクが見つかりません");
    expect(db.participants).toEqual([]);
  });
});

describe("ゲストなどで、同じ名前の人がすでにいるとき", () => {
  beforeEach(() => {
    db.participants.push({ id: "guest", projectId: "trip", userId: null, name: "たろう", guestCodeHash: "x", retired: false });
  });

  it("参加する前に、前に参加した人かどうかを聞く", async () => {
    expect(await joinProject("valid-token")).toEqual({ sameName: "たろう" });
    expect(db.participants).toHaveLength(1);
  });

  it("別の人だと答えたら、別のメンバーとして参加する", async () => {
    expect(await followRedirect(joinProject("valid-token", true))).toBe("/projects/trip");
    expect(db.participants).toHaveLength(2);
  });

  it("自分がもう参加しているなら、聞かずにプロジェクトを開く", async () => {
    db.participants.push({ id: "me", projectId: "trip", userId: "u1", name: "たろう", retired: false });
    expect(await followRedirect(joinProject("valid-token"))).toBe("/projects/trip");
  });

  it("はじめてログインした人には、ニックネームを保存する前に聞く", async () => {
    session.current = { user: { id: "u2", nickname: null } };
    expect(await setNicknameAndJoin("valid-token", form("たろう"))).toEqual({ sameName: "たろう" });
    expect(db.users.find((u) => u.id === "u2").nickname).toBeNull();

    const confirmed = form("たろう");
    confirmed.append("confirmed", "1");
    expect(await followRedirect(setNicknameAndJoin("valid-token", confirmed))).toBe("/projects/trip");
    expect(db.participants).toHaveLength(2);
  });
});

describe("setNicknameAndJoin", () => {
  beforeEach(() => {
    session.current = { user: { id: "u2", nickname: null } };
  });

  it("ニックネームを保存してプロジェクトへ参加し移動する", async () => {
    expect(await followRedirect(setNicknameAndJoin("valid-token", form(" はなこ ")))).toBe("/projects/trip");
    expect(db.users.find((u) => u.id === "u2").nickname).toBe("はなこ");
    expect(db.participants).toEqual([expect.objectContaining({ projectId: "trip", userId: "u2", name: "はなこ" })]);
  });

  it("空白のみ・長すぎるニックネームはエラーを返し保存しない", async () => {
    expect((await setNicknameAndJoin("valid-token", form("   "))).error).toBe("ニックネームを入力してください");
    expect((await setNicknameAndJoin("valid-token", form("あ".repeat(11)))).error).toContain("10文字以内");
    expect(db.users.find((u) => u.id === "u2").nickname).toBeNull();
    expect(db.participants).toEqual([]);
  });

  it("無効な招待リンクならニックネームを更新せずエラーを返す", async () => {
    expect((await setNicknameAndJoin("expired-token", form("はなこ"))).error).toContain("招待リンクが見つかりません");
    expect(db.users.find((u) => u.id === "u2").nickname).toBeNull();
    expect(db.participants).toEqual([]);
  });

  it("未ログインならエラーを返す", async () => {
    session.current = null;
    expect((await setNicknameAndJoin("valid-token", form("はなこ"))).error).toBe("ログインし直してください");
  });
});
