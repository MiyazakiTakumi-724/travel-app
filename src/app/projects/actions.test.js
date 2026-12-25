import { beforeEach, describe, expect, it, vi } from "vitest";

// ログイン状態・Cookie・画面の移動・DB を、テスト用の偽物に差し替える
const session = { current: null };
vi.mock("@/auth", () => ({ auth: async () => session.current, signOut: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { path });
  },
}));
const cookieJar = new Map();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined),
    getAll: () => [...cookieJar].map(([name, value]) => ({ name, value })),
    delete: (name) => cookieJar.delete(name),
  }),
}));

const db = {};
vi.mock("@/lib/prisma", () => {
  const byProject = (projectId) => db.participants.filter((p) => p.projectId === projectId);
  const prisma = {
    project: {
      findUnique: async ({ where }) => {
        const project = db.projects.find((p) => p.id === where.id);
        return project ? { ...project, participants: byProject(project.id) } : null;
      },
      create: async ({ data }) => {
        const { participants, ...fields } = data;
        const project = { id: `proj-${db.projects.length + 1}`, ...fields };
        db.projects.push(project);
        for (const p of participants.create) db.participants.push({ id: `part-${db.participants.length + 1}`, ...p });
        return project;
      },
      update: async ({ where, data }) => Object.assign(db.projects.find((p) => p.id === where.id), data),
      // プロジェクトを消すと、参加者と支払いも一緒に消える（DB の onDelete: Cascade と同じ）
      delete: async ({ where }) => {
        db.projects = db.projects.filter((p) => p.id !== where.id);
        db.participants = db.participants.filter((p) => p.projectId !== where.id);
        db.payments = db.payments.filter((p) => p.projectId !== where.id);
      },
    },
    participant: {
      findMany: async ({ where }) =>
        db.participants
          .filter((p) => p.userId === where.userId)
          .map((p) => ({
            ...p,
            project: { ...db.projects.find((project) => project.id === p.projectId), participants: byProject(p.projectId) },
            _count: { payments: db.payments.filter((payment) => payment.payerId === p.id).length },
          })),
      update: async ({ where, data }) => Object.assign(db.participants.find((p) => p.id === where.id), data),
      delete: async ({ where }) => {
        if (db.payments.some((p) => p.payerId === where.id)) {
          throw Object.assign(new Error("Foreign key constraint violated"), { code: "P2003" });
        }
        db.participants = db.participants.filter((p) => p.id !== where.id);
      },
    },
    user: {
      update: async ({ where, data }) => Object.assign(db.users.find((u) => u.id === where.id), data),
      delete: async ({ where }) => {
        db.users = db.users.filter((u) => u.id !== where.id);
      },
    },
    $transaction: async (run) => run(prisma),
    // 行のロック。同時に動く処理はないので何もしない（同時の動きは race.db.test.js で確かめる）
    $queryRaw: async () => [],
  };
  return { prisma };
});

const { createProject, deleteAccount, setNickname } = await import("./actions");

const member = (id, projectId, fields = {}) => ({
  id,
  name: id,
  projectId,
  userId: null,
  isOwner: false,
  retired: false,
  guestCodeHash: `hash-${id}`,
  availabilitySubmitted: false,
  tentativeAnswer: null,
  ...fields,
});

beforeEach(() => {
  cookieJar.clear();
  db.users = [{ id: "u1" }, { id: "u2" }];
  db.projects = [
    { id: "alone", title: "ひとり旅", startDate: "", endDate: "" },
    { id: "trip", title: "沖縄旅行", startDate: "", endDate: "" },
    { id: "camp", title: "キャンプ", startDate: "", endDate: "" },
  ];
  db.participants = [
    // ひとりだけのプロジェクト
    member("a1", "alone", { userId: "u1", isOwner: true, guestCodeHash: null }),
    // 幹事が自分だけで、支払いの記録があるプロジェクト
    member("t1", "trip", { userId: "u1", isOwner: true, guestCodeHash: null }),
    member("t2", "trip"),
    member("t3", "trip"),
    // 幹事ではなく、支払いの記録もないプロジェクト
    member("c1", "camp", { userId: "u2", isOwner: true, guestCodeHash: null }),
    member("c2", "camp", { userId: "u1", guestCodeHash: null }),
  ];
  db.payments = [{ id: "pay1", payerId: "t1", amount: 9000, projectId: "trip" }];
  session.current = { user: { id: "u1" } };
  cookieJar.set("authjs.session-token", "token");
  cookieJar.set("guest_other", "K7QM3XRP4N");
});

const deleteAndFollow = async () => {
  const error = await deleteAccount().then(
    () => null,
    (e) => e
  );
  expect(error?.path).toBe("/?deleted=1");
};

describe("deleteAccount（アカウントの削除）", () => {
  it("ほかに使っている人がいないプロジェクトは、まるごと消す", async () => {
    await deleteAndFollow();
    expect(db.projects.map((p) => p.id)).not.toContain("alone");
  });

  it("支払いの記録があれば、ニックネームと記録を「退会済み」として残し、幹事はほかのメンバーに引き継ぐ", async () => {
    await deleteAndFollow();
    expect(db.participants.find((p) => p.id === "t1")).toMatchObject({ userId: null, isOwner: false, retired: true });
    expect(db.payments).toHaveLength(1);
    // いちばん前から参加しているメンバーが幹事になる
    expect(db.participants.find((p) => p.id === "t2").isOwner).toBe(true);
    expect(db.participants.find((p) => p.id === "t3").isOwner).toBe(false);
  });

  it("支払いの記録がなければ、メンバーから外れる（ほかの人の幹事はそのまま）", async () => {
    await deleteAndFollow();
    expect(db.participants.map((p) => p.id)).not.toContain("c2");
    expect(db.participants.find((p) => p.id === "c1").isOwner).toBe(true);
  });

  it("ユーザーを消し、ログインとゲストの Cookie も消す", async () => {
    await deleteAndFollow();
    expect(db.users.map((u) => u.id)).toEqual(["u2"]);
    expect(cookieJar.size).toBe(0);
  });

  it("ログインしていなければ何もしない", async () => {
    session.current = null;
    expect(await deleteAccount()).toEqual({ error: "ログインし直してください" });
    expect(db.users).toHaveLength(2);
  });

  it("削除の直前に支払いが追加されても、トランザクション内で再確認して退会済みとして残す", async () => {
    const { prisma } = await import("@/lib/prisma");
    const originalTx = prisma.$transaction;
    prisma.$transaction = async (run) => {
      db.payments.push({ id: "late", payerId: "c2", amount: 500, projectId: "camp" });
      return originalTx(run);
    };
    try {
      await deleteAndFollow();
      expect(db.participants.find((p) => p.id === "c2")).toMatchObject({ userId: null, retired: true });
    } finally {
      prisma.$transaction = originalTx;
    }
  });
});

const form = (values) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.append(key, value);
  return data;
};

describe("setNickname", () => {
  it("空白のみ・長すぎる・未ログインはエラーを返す", async () => {
    expect((await setNickname(form({ nickname: "   " }))).error).toBe("ニックネームを入力してください");
    expect((await setNickname(form({ nickname: "あ".repeat(11) }))).error).toContain("10文字以内");
    session.current = null;
    expect((await setNickname(form({ nickname: "たろう" }))).error).toBe("ログインし直してください");
  });

  it("正しいニックネームを保存して ok を返す", async () => {
    expect(await setNickname(form({ nickname: " たろう " }))).toEqual({ ok: true });
    expect(db.users.find((u) => u.id === "u1").nickname).toBe("たろう");
  });
});

describe("createProject", () => {
  it("ニックネーム未設定のユーザーはプロジェクトを作れずエラーを返す", async () => {
    session.current = { user: { id: "u1", nickname: null } };
    expect((await createProject(form({ title: "北海道旅行" }))).error).toBe("ニックネームを設定してください");
    expect(db.projects).toHaveLength(3);
  });

  it("ニックネームがあればプロジェクトを作って id を返す", async () => {
    session.current = { user: { id: "u1", nickname: "たろう" } };
    const result = await createProject(form({ title: "北海道旅行" }));
    expect(result).toMatchObject({ ok: true });
    expect(db.projects.find((p) => p.id === result.id)).toMatchObject({ title: "北海道旅行" });
  });
});
