import { beforeEach, describe, expect, it, vi } from "vitest";

// Cookie・リクエストのヘッダー・DB・画面の移動を、テスト用の偽物に差し替える
const cookieJar = new Map();
const requestHeaders = new Map();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined),
    set: (name, value) => cookieJar.set(name, value),
    delete: (name) => cookieJar.delete(name),
  }),
  headers: async () => ({ get: (name) => requestHeaders.get(name) ?? null }),
}));
// ログイン状態（Googleでログインした人）。テストごとに入れ替える
const session = { current: null };
vi.mock("@/auth", () => ({ auth: async () => session.current, signIn: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { path });
  },
}));

const db = {};
vi.mock("@/lib/prisma", () => {
  const matches = (row, where = {}) =>
    Object.entries(where).every(([key, cond]) => {
      if (cond && typeof cond === "object") {
        if ("gte" in cond) return row[key] >= cond.gte;
        if ("lt" in cond) return row[key] < cond.lt;
        if ("not" in cond) return row[key] !== cond.not;
      }
      return row[key] === cond;
    });
  let seq = 0;
  const prisma = {
    project: {
          findUnique: async ({ where }) => db.projects.find((p) => matches(p, where)) ?? null,
          create: async ({ data }) => {
            const { participants, ...fields } = data;
            const project = { id: `project-${++seq}`, ...fields };
            const created = participants.create.map((p) => {
              if (p.guestCodeHash && db.participants.some((row) => row.guestCodeHash === p.guestCodeHash)) {
                throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
              }
              return { id: `participant-${++seq}`, userId: null, guestCodeHash: null, retired: false, projectId: project.id, ...p };
            });
            db.projects.push(project);
            db.participants.push(...created);
            return { ...project, participants: created };
          },
        },
        participant: {
          create: async ({ data }) => {
            if (data.guestCodeHash && db.participants.some((row) => row.guestCodeHash === data.guestCodeHash)) {
              throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
            }
            const row = { id: `participant-${++seq}`, userId: null, guestCodeHash: null, retired: false, ...data };
            db.participants.push(row);
            return row;
          },
          update: async ({ where, data }) => {
            const row = db.participants.find((p) => p.id === where.id);
            if (data.userId && db.participants.some((p) => p.id !== row.id && p.projectId === row.projectId && p.userId === data.userId)) {
              throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
            }
            return Object.assign(row, data);
          },
          updateMany: async ({ where, data }) => {
            const matched = db.participants.filter((p) => matches(p, where));
            for (const row of matched) {
              if (data.userId && db.participants.some((p) => p.id !== row.id && p.projectId === row.projectId && p.userId === data.userId)) {
                throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
              }
              Object.assign(row, data);
            }
            return { count: matched.length };
          },
          findUnique: async ({ where }) => db.participants.find((p) => matches(p, where)) ?? null,
          findFirst: async ({ where }) => db.participants.find((p) => matches(p, where)) ?? null,
          findMany: async ({ where }) => db.participants.filter((p) => matches(p, where)),
        },
      user: {
        findUnique: async ({ where }) => db.users.find((u) => u.id === where.id) ?? null,
        update: async ({ where, data }) => Object.assign(db.users.find((u) => u.id === where.id), data),
      },
      guestCodeAttempt: {
        count: async ({ where }) => db.attempts.filter((a) => matches(a, where)).length,
        create: async ({ data }) => {
          const row = { id: `attempt-${++seq}`, createdAt: new Date(), ...data };
          db.attempts.push(row);
          return row;
        },
        deleteMany: async ({ where }) => {
          db.attempts = db.attempts.filter((a) => !matches(a, where));
        },
      },
      $transaction: async (run) => run(prisma),
    };
    return { prisma };
});

const { createGuestProject, enterGuestCode, joinAsGuest, reissueGuestCode } = await import("./guestActions");
const { claimGuestParticipant, issueGuestCode } = await import("@/lib/guestSession");
const { formatGuestCode, guestCookieName, hashGuestCode, legacyHashGuestCode, normalizeGuestCode } = await import("@/lib/guestCode");

const form = (values) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.append(key, value);
  return data;
};

// 参加・作成に成功すると、復帰用コードの画面へ移動する。移動先と、Cookie に保存されたコードを返す
const followRedirect = async (promise) => {
  const err = await promise.then(
    () => null,
    (e) => e
  );
  expect(err?.message).toBe("NEXT_REDIRECT");
  const projectId = err.path.match(/^\/projects\/([^/]+)\/welcome/)[1];
  return { path: err.path, projectId, code: formatGuestCode(cookieJar.get(guestCookieName(projectId))) };
};
// 招待リンクの鍵で参加する（テストではプロジェクトから鍵を引いてくる）
const tokenOf = (projectId) => db.projects.find((p) => p.id === projectId).inviteToken;
const joinGuest = (projectId, nickname) => followRedirect(joinAsGuest(tokenOf(projectId), form({ nickname })));
const createGuest = (values) => followRedirect(createGuestProject(form(values)));

beforeEach(() => {
  cookieJar.clear();
  requestHeaders.clear();
  requestHeaders.set("x-forwarded-for", "203.0.113.1");
  db.projects = [{ id: "trip", title: "沖縄旅行", inviteToken: "invite-trip" }];
  db.participants = [];
  db.attempts = [];
  db.users = [];
  session.current = null;
});

describe("joinAsGuest", () => {
  it("ニックネームで参加すると、コードが発行され、ハッシュだけが保存され、Cookie も保存されて、コードの画面へ移動する", async () => {
    const result = await joinGuest("trip", " たろう ");

    expect(result.path).toBe("/projects/trip/welcome?joined=1");
    expect(result.code).toMatch(/^[2-9A-Z]{5}-[2-9A-Z]{5}$/);
    const [guest] = db.participants;
    expect(guest).toMatchObject({ name: "たろう", projectId: "trip", userId: null });
    expect(guest.guestCodeHash).toBe(hashGuestCode(normalizeGuestCode(result.code)));
    expect(JSON.stringify(db.participants)).not.toContain(result.code);
    expect(cookieJar.get(guestCookieName("trip"))).toBe(normalizeGuestCode(result.code));
  });

  it("ニックネームが空・長すぎる、プロジェクトがないときは参加できない", async () => {
    expect((await joinAsGuest("invite-trip", form({ nickname: "  " }))).error).toBe("ニックネームを入力してください");
    expect((await joinAsGuest("invite-trip", form({ nickname: "あ".repeat(11) }))).error).toContain("10文字以内");
    expect((await joinAsGuest("none", form({ nickname: "たろう" }))).error).toContain("招待リンクが見つかりません");
    expect(db.participants).toEqual([]);
  });

  it("プロジェクトIDだけでは参加できない（招待リンクの鍵が必要）", async () => {
    expect((await joinAsGuest("trip", form({ nickname: "たろう" }))).error).toContain("招待リンクが見つかりません");
    expect(db.participants).toEqual([]);
  });

  it("コード発行が失敗しても、コードなしの参加者を残さない", async () => {
    const { prisma } = await import("@/lib/prisma");
    const originalUpdate = prisma.participant.update;
    const originalCreate = prisma.participant.create;
    let first = true;
    // コードなしで一度作ってから update で落ちる従来の実装だとゴミが残る
    prisma.participant.create = async (args) => {
      if (!args.data.guestCodeHash) return originalCreate(args);
      if (first) {
        first = false;
        throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
      }
      return originalCreate(args);
    };
    prisma.participant.update = async () => {
      throw new Error("DB error");
    };
    try {
      const result = await joinGuest("trip", "たろう");
      expect(result.code).toMatch(/^[2-9A-Z]{5}-[2-9A-Z]{5}$/);
    } finally {
      prisma.participant.update = originalUpdate;
      prisma.participant.create = originalCreate;
    }
  });

  it("同じ端末からは1時間に20回までしか参加できない（別の端末からは参加できる）", async () => {
    for (let i = 0; i < 20; i++) await joinGuest("trip", `たろう${i}`);
    expect((await joinAsGuest("invite-trip", form({ nickname: "21人目" }))).error).toContain("参加が集中した");

    requestHeaders.set("x-forwarded-for", "198.51.100.7");
    await joinGuest("trip", "別の端末");
    expect(db.participants).toHaveLength(21);
  });
});

describe("同じ名前の人がいるプロジェクトへの参加", () => {
  beforeEach(() => joinGuest("trip", "たろう"));

  it("すぐには参加させず、前に参加した人かどうかを聞く（名前だけでは本人とみなさない）", async () => {
    cookieJar.clear();
    const attempts = db.attempts.length;
    expect(await joinAsGuest("invite-trip", form({ nickname: "たろう" }))).toEqual({ sameName: "たろう" });
    expect(db.participants).toHaveLength(1);
    expect(cookieJar.size).toBe(0);
    // 聞いただけでは、参加の回数に入れない
    expect(db.attempts).toHaveLength(attempts);
  });

  it("空白や全角・半角の違いだけなら、同じ名前とみなす", async () => {
    await joinGuest("trip", "Ken 1");
    expect(await joinAsGuest("invite-trip", form({ nickname: "ｋｅｎ１" }))).toEqual({ sameName: "ｋｅｎ１" });
  });

  it("別の人だと答えたら、同じ名前のまま、別のメンバーとして参加できる", async () => {
    await followRedirect(joinAsGuest("invite-trip", form({ nickname: "たろう", confirmed: "1" })));
    expect(db.participants.map((p) => p.name)).toEqual(["たろう", "たろう"]);
    expect(db.participants[0].guestCodeHash).not.toBe(db.participants[1].guestCodeHash);
  });

  it("違う名前の人・ほかのプロジェクトの人・退会済みの人とは比べない", async () => {
    await joinGuest("trip", "はなこ");
    db.projects.push({ id: "other", title: "温泉", inviteToken: "invite-other" });
    await joinGuest("other", "たろう");
    db.participants.find((p) => p.projectId === "trip" && p.name === "たろう").retired = true;
    await joinGuest("trip", "たろう");
    expect(db.participants).toHaveLength(4);
  });
});

describe("enterGuestCode", () => {
  let code;
  beforeEach(async () => {
    code = (await joinGuest("trip", "たろう")).code;
    cookieJar.clear();
  });

  it("正しいコードなら Cookie を保存してプロジェクトへ移動する（小文字・ハイフンなしでもよい）", async () => {
    await expect(enterGuestCode(form({ code: code.toLowerCase().replace("-", "") }))).rejects.toMatchObject({ path: "/projects/trip" });
    expect(cookieJar.get(guestCookieName("trip"))).toBe(normalizeGuestCode(code));
  });

  it("違うコードでは戻れない", async () => {
    expect((await enterGuestCode(form({ code: "AAAAA-BBBBB" }))).error).toContain("コードが見つかりません");
    expect(cookieJar.size).toBe(0);
  });

  it("同じ端末から10回間違えると、正しいコードでもしばらく受け付けない（別の端末からは使える）", async () => {
    for (let i = 0; i < 10; i++) await enterGuestCode(form({ code: "AAAAA-BBBBB" }));
    expect((await enterGuestCode(form({ code }))).error).toContain("しばらく受け付けられません");

    requestHeaders.set("x-forwarded-for", "198.51.100.7");
    await expect(enterGuestCode(form({ code }))).rejects.toMatchObject({ path: "/projects/trip" });
  });

  it("待っているあいだに試しても待ち時間は延びず、15分たてばまた使える", async () => {
    for (let i = 0; i < 15; i++) await enterGuestCode(form({ code: "AAAAA-BBBBB" }));
    const misses = db.attempts.filter((a) => a.createdAt > new Date(Date.now() - 60_000));
    // 参加したときの1回と、受け付けた入力ミス10回だけが残る
    expect(misses).toHaveLength(11);

    misses.forEach((a) => (a.createdAt = new Date(Date.now() - 16 * 60 * 1000)));
    await expect(enterGuestCode(form({ code }))).rejects.toMatchObject({ path: "/projects/trip" });
  });

  it("以前の形式（鍵なし）で保存されたコードでも戻れ、そのとき新しい形式に置き換わる", async () => {
    const guest = db.participants.find((p) => p.name === "たろう");
    guest.guestCodeHash = legacyHashGuestCode(normalizeGuestCode(code));

    await expect(enterGuestCode(form({ code }))).rejects.toMatchObject({ path: "/projects/trip" });
    expect(guest.guestCodeHash).toBe(hashGuestCode(normalizeGuestCode(code)));
  });

  it("IPアドレスはそのまま保存しない", async () => {
    await enterGuestCode(form({ code: "AAAAA-BBBBB" }));
    expect(JSON.stringify(db.attempts)).not.toContain("203.0.113.1");
  });

  it("x-real-ip があるときは、x-forwarded-for を偽装しても回数制限を回避できない", async () => {
    requestHeaders.set("x-real-ip", "203.0.113.9");
    for (let i = 0; i < 10; i++) {
      requestHeaders.set("x-forwarded-for", `10.0.0.${i}`);
      await enterGuestCode(form({ code: "AAAAA-BBBBB" }));
    }
    requestHeaders.set("x-forwarded-for", "10.0.0.99");
    expect((await enterGuestCode(form({ code }))).error).toContain("しばらく受け付けられません");
  });
});

describe("createGuestProject", () => {
  it("ゲストのままプロジェクトを作ると、作った人が幹事になり、コードが発行される", async () => {
    const result = await createGuest({ nickname: "はなこ", title: "温泉旅行", destination: "箱根" });

    expect(result.path).toBe(`/projects/${result.projectId}/welcome?created=1`);
    const project = db.projects.find((p) => p.id === result.projectId);
    expect(project).toMatchObject({ title: "温泉旅行", destination: "箱根" });
    const owner = db.participants.find((p) => p.projectId === result.projectId);
    expect(owner).toMatchObject({ name: "はなこ", isOwner: true, userId: null });
    expect(owner.guestCodeHash).toBe(hashGuestCode(normalizeGuestCode(result.code)));
    expect(cookieJar.get(guestCookieName(result.projectId))).toBe(normalizeGuestCode(result.code));
  });

  it("ニックネームやタイトルがおかしいときは作らない", async () => {
    expect((await createGuestProject(form({ nickname: "", title: "温泉旅行" }))).error).toBe("ニックネームを入力してください");
    expect((await createGuestProject(form({ nickname: "はなこ", title: "あ".repeat(31) }))).error).toContain("30文字以内");
    expect(db.projects).toHaveLength(1);
  });

  it("同じ端末からは、1時間に10件までしか作れない（別の端末からは作れる）", async () => {
    for (let i = 0; i < 10; i++) await createGuest({ nickname: "はなこ", title: `旅行${i}` });
    expect((await createGuestProject(form({ nickname: "はなこ", title: "11件目" }))).error).toContain("しばらく作れません");
    expect(db.projects).toHaveLength(11);

    requestHeaders.set("x-forwarded-for", "198.51.100.7");
    await createGuest({ nickname: "はなこ", title: "別の端末" });
    expect(db.projects).toHaveLength(12);
  });
});

describe("reissueGuestCode", () => {
  let guest;
  let owner;
  beforeEach(async () => {
    const created = await createGuest({ nickname: "はなこ", title: "温泉旅行" });
    owner = db.participants.find((p) => p.projectId === created.projectId);
    const joined = await joinGuest(created.projectId, "たろう");
    guest = db.participants.find((p) => p.name === "たろう");
    guest.code = joined.code;
  });

  it("ゲスト本人は自分のコードを発行し直せ、前のコードは使えなくなる", async () => {
    const result = await reissueGuestCode(guest.projectId, guest.id);
    expect(result).toMatchObject({ ok: true, name: "たろう" });
    expect(result.code).not.toBe(guest.code);
    expect(guest.guestCodeHash).toBe(hashGuestCode(normalizeGuestCode(result.code)));
    expect((await enterGuestCode(form({ code: guest.code }))).error).toContain("コードが見つかりません");
  });

  it("幹事は、ほかのゲストのコードを発行し直せる", async () => {
    // 幹事として操作する（このブラウザの Cookie を、幹事のコードに切り替える）
    const ownerCode = await issueGuestCode(owner.id);
    cookieJar.set(guestCookieName(owner.projectId), normalizeGuestCode(ownerCode));
    expect((await reissueGuestCode(owner.projectId, guest.id)).ok).toBe(true);
  });

  it("幹事でないゲストは、ほかの人のコードを発行し直せない", async () => {
    expect((await reissueGuestCode(owner.projectId, owner.id)).error).toBeDefined();
  });

  it("IDの代わりに検索条件を送っても、ほかの人のコードは発行されない", async () => {
    // Googleでログインしている別の幹事。ゲストの本人たちのコードを手に入れようとする
    session.current = { user: { id: "evil" } };
    db.participants.unshift({ id: "pEvil", projectId: owner.projectId, name: "よそ", userId: "evil", isOwner: true, retired: false, guestCodeHash: null });
    const before = db.participants.map((p) => p.guestCodeHash);

    expect(await reissueGuestCode({ not: "" }, guest.id)).toEqual({ error: "このプロジェクトのメンバーではありません" });
    expect(await reissueGuestCode(owner.projectId, { not: "pEvil" })).toEqual({ error: "ゲストのメンバーが見つかりません" });
    expect(db.participants.map((p) => p.guestCodeHash)).toEqual(before);
  });

  it("退会済みのメンバーには復帰用コードを発行できない", async () => {
    const ownerCode = await issueGuestCode(owner.id);
    cookieJar.set(guestCookieName(owner.projectId), normalizeGuestCode(ownerCode));
    const retired = { id: "pRetired", projectId: owner.projectId, name: "退会太郎", userId: null, guestCodeHash: null, isOwner: false, retired: true };
    db.participants.push(retired);

    const result = await reissueGuestCode(owner.projectId, retired.id);
    expect(result.error).toBe("ゲストのメンバーが見つかりません");
    expect(retired.guestCodeHash).toBeNull();
  });
});

describe("claimGuestParticipant（Google アカウントへの引き継ぎ）", () => {
  let guest;
  let code;
  beforeEach(async () => {
    code = (await joinGuest("trip", "たろう")).code;
    guest = db.participants.find((p) => p.name === "たろう");
    db.users = [{ id: "u1", nickname: null }];
  });

  it("ゲストの参加者に Google のユーザーを結びつけ、コードを消す（ニックネームも引き継ぐ）", async () => {
    expect(await claimGuestParticipant({ projectId: "trip", userId: "u1", code })).toBe("done");
    expect(guest).toMatchObject({ userId: "u1", guestCodeHash: null });
    expect(db.users[0].nickname).toBe("たろう");
  });

  it("そのアカウントで、すでにこのプロジェクトに参加していたら引き継がない", async () => {
    db.participants.push({ id: "pU1", projectId: "trip", userId: "u1", name: "まさのり" });
    expect(await claimGuestParticipant({ projectId: "trip", userId: "u1", code })).toBe("conflict");
    expect(guest.userId).toBeNull();
  });

  it("コードがない・違うプロジェクトのコードのときは何もしない", async () => {
    expect(await claimGuestParticipant({ projectId: "trip", userId: "u1", code: undefined })).toBe("none");
    expect(await claimGuestParticipant({ projectId: "other", userId: "u1", code })).toBe("none");
    expect(guest.userId).toBeNull();
  });

  it("引き継ぎの直前に同じ Google アカウントで参加されてもエラーにならず conflict を返す", async () => {
    const { prisma } = await import("@/lib/prisma");
    const originalTx = prisma.$transaction;
    prisma.$transaction = async (run) => {
      db.participants.push({ id: "pConcurrent", projectId: "trip", userId: "u1", name: "まさのり" });
      return originalTx(run);
    };
    try {
      expect(await claimGuestParticipant({ projectId: "trip", userId: "u1", code })).toBe("conflict");
      expect(guest.userId).toBeNull();
    } finally {
      prisma.$transaction = originalTx;
    }
  });
});
