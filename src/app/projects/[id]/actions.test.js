import { beforeEach, describe, expect, it, vi } from "vitest";

// ログイン状態・DB・キャッシュ更新をテスト用の偽物に差し替える
const session = { current: null };
vi.mock("@/auth", () => ({ auth: async () => session.current }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// ゲストの Cookie（復帰用コード）。テストごとに入れ替える
const guestCookies = new Map();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name) => (guestCookies.has(name) ? { value: guestCookies.get(name) } : undefined),
    delete: (name) => guestCookies.delete(name),
  }),
}));

// サーバー処理が使う分だけを、メモリ上で真似する小さなDB
const db = { projects: [], participants: [], payments: [] };
vi.mock("@/lib/prisma", () => {
  const matches = (row, where = {}) =>
    Object.entries(where).every(([key, cond]) => {
      if (cond && typeof cond === "object" && "in" in cond) return cond.in.includes(row[key]);
      if (cond && typeof cond === "object" && "not" in cond) return row[key] !== cond.not;
      return row[key] === cond;
    });
  const prisma = {
    project: {
      findUnique: async ({ where, include }) => {
        const project = db.projects.find((p) => p.id === where.id);
        if (!project) return null;
        return include?.participants
          ? { ...project, participants: db.participants.filter((p) => p.projectId === project.id) }
          : { ...project };
      },
      update: async ({ where, data }) => Object.assign(db.projects.find((p) => p.id === where.id), data),
      delete: async ({ where }) => {
        db.projects = db.projects.filter((p) => p.id !== where.id);
      },
    },
    participant: {
      findUnique: async ({ where }) => db.participants.find((p) => matches(p, where)) ?? null,
      findMany: async ({ where }) => db.participants.filter((p) => matches(p, where)),
      update: async ({ where, data }) => Object.assign(db.participants.find((p) => p.id === where.id), data),
      findFirst: async ({ where, include }) => {
        const participant = db.participants.find((p) => matches(p, where));
        if (!participant) return null;
        return include?._count
          ? { ...participant, _count: { payments: db.payments.filter((p) => p.payerId === participant.id).length } }
          : { ...participant };
      },
      updateMany: async ({ where, data }) => {
        db.participants.filter((p) => matches(p, where)).forEach((p) => Object.assign(p, data));
      },
      delete: async ({ where }) => {
        // DB の制約（支払いが残っている参加者は消せない）を真似する
        if (db.payments.some((p) => p.payerId === where.id)) {
          throw Object.assign(new Error("Foreign key constraint violated"), { code: "P2003" });
        }
        db.participants = db.participants.filter((p) => p.id !== where.id);
      },
    },
    payment: {
      findUnique: async ({ where }) => db.payments.find((p) => p.id === where.id) ?? null,
      count: async ({ where }) => db.payments.filter((p) => matches(p, where)).length,
      findFirst: async ({ where }) => db.payments.find((p) => matches(p, where)) ?? null,
      create: async ({ data }) => {
        // DB の制約（同じIDは2つ作れない）を真似する
        if (data.id && db.payments.some((p) => p.id === data.id)) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        db.payments.push({ ...data });
      },
      createMany: async ({ data }) => {
        data.forEach((row, index) => db.payments.push({ id: `new-${index}`, ...row }));
      },
      updateMany: async ({ where, data }) => {
        const matched = db.payments.filter((p) => matches(p, where));
        matched.forEach((p) => Object.assign(p, data));
        return { count: matched.length };
      },
      deleteMany: async ({ where }) => {
        db.payments = db.payments.filter((p) => !matches(p, where));
      },
    },
    availableDay: {
      deleteMany: async ({ where } = {}) => {
        if (!where) {
          db.availableDays = [];
          return;
        }
        const projectId = where.participant?.projectId;
        const memberIds = projectId
          ? new Set(db.participants.filter((p) => p.projectId === projectId).map((p) => p.id))
          : null;
        db.availableDays = db.availableDays.filter((row) => {
          if (memberIds && !memberIds.has(row.participantId)) return true;
          if (Array.isArray(where.OR)) {
            const outOfRange = where.OR.some(
              (cond) => (cond.date?.lt && row.date < cond.date.lt) || (cond.date?.gt && row.date > cond.date.gt)
            );
            return !outOfRange;
          }
          return false;
        });
      },
    },
    $transaction: async (run) => run(prisma),
    // 行のロック。同時に動く処理はないので何もしない（同時の動きは race.db.test.js で確かめる）
    $queryRaw: async () => [],
  };
  return { prisma };
});

const {
  addPayment,
  deletePayment,
  editPayment,
  editProject,
  deleteProject,
  leaveProject,
  makeOrganizer,
  removeParticipant,
  resetInviteLink,
  restorePayment,
  setNoAlcohol,
  setRoundTo100,
  setPaymentExcluded,
  stepDownOrganizer,
} = await import("./actions");
const { hashGuestCode, guestCookieName } = await import("@/lib/guestCode");

const form = (entries) => {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
};
const loginAs = (userId) => {
  session.current = userId ? { user: { id: userId } } : null;
};

beforeEach(() => {
  // owner（幹事）・member（参加者）・outsider（無関係な人）の3人と、プロジェクト2つ
  db.projects = [
    { id: "trip", title: "沖縄旅行", inviteToken: "invite-trip" },
    { id: "other", title: "別の旅行", inviteToken: "invite-other" },
  ];
  db.participants = [
    { id: "pOwner", name: "まさのり", projectId: "trip", userId: "owner", isOwner: true },
    { id: "pMember", name: "はなこ", projectId: "trip", userId: "member" },
    { id: "pQuiet", name: "じろう", projectId: "trip", userId: "quiet" },
    { id: "pOther", name: "よそ", projectId: "other", userId: "outsider", isOwner: true },
  ].map((participant) => ({ isOwner: false, retired: false, ...participant }));
  // はなこ（member）が記録した支払い
  db.payments = [{ id: "pay1", payerId: "pMember", createdById: "pMember", memo: "宿", amount: 9000, projectId: "trip" }];
  db.availableDays = [];
  loginAs("member");
});

describe("addPayment", () => {
  it("支払者1人の支払いを記録する", async () => {
    await addPayment("trip", form([["payerId", "pOwner"], ["memo", "夕食"], ["amount", "1001"]]));
    expect(db.payments.filter((p) => p.memo === "夕食")).toEqual([expect.objectContaining({ payerId: "pOwner", amount: 1001 })]);
  });

  it("支払者が2人以上・いない・ほかのプロジェクトの参加者のときは記録しない", async () => {
    await addPayment("trip", form([["payerId", "pOwner"], ["payerId", "pMember"], ["amount", "1000"]]));
    await addPayment("trip", form([["amount", "1000"]]));
    await addPayment("trip", form([["payerId", "pOther"], ["amount", "1000"]]));
    expect(db.payments).toHaveLength(1);
  });

  it("記録できたら ok を返す", async () => {
    expect(await addPayment("trip", form([["payerId", "pMember"], ["amount", "1000"]]))).toEqual({ ok: true });
  });

  it("メンバーでない人やログインしていない人は記録できず、理由を返す", async () => {
    loginAs("outsider");
    expect(await addPayment("trip", form([["payerId", "pMember"], ["amount", "1000"]]))).toEqual({
      error: "このプロジェクトのメンバーではありません",
    });
    loginAs(null);
    expect(await addPayment("trip", form([["payerId", "pMember"], ["amount", "1000"]]))).toEqual({
      error: "ログインし直してください",
    });
    expect(db.payments).toHaveLength(1);
  });

  it("金額が0以下・数字でないときは記録しない", async () => {
    expect((await addPayment("trip", form([["payerId", "pMember"], ["amount", "0"]]))).error).toBe(
      "金額は1円〜1,000万円の整数で入力してください"
    );
    await addPayment("trip", form([["payerId", "pMember"], ["amount", "-5"]]));
    await addPayment("trip", form([["payerId", "pMember"], ["amount", "abc"]]));
    expect(db.payments).toHaveLength(1);
  });
});

describe("入力値の上限", () => {
  it("1,000万円を超える金額や小数は記録しない", async () => {
    expect(await addPayment("trip", form([["payerId", "pMember"], ["amount", "10000001"]]))).toEqual({
      error: "金額は1円〜1,000万円の整数で入力してください",
    });
    expect((await addPayment("trip", form([["payerId", "pMember"], ["amount", "1.5"]]))).error).toBeDefined();
    expect(await addPayment("trip", form([["payerId", "pMember"], ["amount", "10000000"]]))).toEqual({ ok: true });
  });

  it("支払い内容が長すぎるときは記録しない", async () => {
    const memo = "あ".repeat(31);
    expect((await addPayment("trip", form([["payerId", "pMember"], ["memo", memo], ["amount", "100"]]))).error).toContain(
      "30文字以内"
    );
  });

  it("編集でも金額の上限をチェックする", async () => {
    expect((await editPayment("trip", "pay1", form([["payerId", "pMember"], ["amount", "99999999"]]))).error).toBeDefined();
    expect(db.payments[0].amount).toBe(9000);
  });

  it("タイトルが長すぎるプロジェクトは保存しない", async () => {
    loginAs("owner");
    expect((await editProject("trip", form([["title", "あ".repeat(31)]]))).error).toContain("30文字以内");
    expect(db.projects[0].title).toBe("沖縄旅行");
  });
});

describe("ゲスト（復帰用コードの Cookie）", () => {
  beforeEach(() => {
    loginAs(null);
    guestCookies.clear();
    db.participants.push({ id: "pGuest", name: "ゲスト", projectId: "trip", userId: null, guestCodeHash: hashGuestCode("K7QM3XRP4N") });
  });

  it("ログインしていなくても、コードの Cookie があればそのプロジェクトで操作できる", async () => {
    guestCookies.set(guestCookieName("trip"), "K7QM3-XRP4N");
    expect(await addPayment("trip", form([["payerId", "pGuest"], ["amount", "500"]]))).toEqual({ ok: true });
  });

  it("コードが違う・ほかのプロジェクトの Cookie では操作できない", async () => {
    guestCookies.set(guestCookieName("trip"), "AAAAA-BBBBB");
    expect(await addPayment("trip", form([["payerId", "pGuest"], ["amount", "500"]]))).toEqual({ error: "ログインし直してください" });
    guestCookies.clear();
    guestCookies.set(guestCookieName("other"), "K7QM3-XRP4N");
    expect((await addPayment("trip", form([["payerId", "pGuest"], ["amount", "500"]]))).error).toBeDefined();
    expect(db.payments).toHaveLength(1);
  });

  it("自分のコードを、ほかのプロジェクトの Cookie に入れても、そのプロジェクトは操作できない", async () => {
    guestCookies.set(guestCookieName("other"), "K7QM3-XRP4N");
    expect(await addPayment("other", form([["payerId", "pOther"], ["amount", "500"]]))).toEqual({ error: "ログインし直してください" });
    expect(db.payments).toHaveLength(1);
  });

  it("ゲストでも幹事なら、幹事だけの操作ができる", async () => {
    db.participants.find((p) => p.id === "pGuest").isOwner = true;
    guestCookies.set(guestCookieName("trip"), "K7QM3-XRP4N");
    await editProject("trip", form([["title", "宮古島旅行"]]));
    expect(db.projects[0].title).toBe("宮古島旅行");
  });

  it("退会済みの参加者は、Cookie やユーザー紐付けがあっても操作できない", async () => {
    db.participants.push({
      id: "pRetiredGuest",
      name: "退会者",
      projectId: "trip",
      userId: null,
      isOwner: false,
      retired: true,
      guestCodeHash: hashGuestCode("AAAAA-BBBBB".replace("-", "")),
    });
    guestCookies.set(guestCookieName("trip"), "AAAAABBBBB");
    expect((await addPayment("trip", form([["payerId", "pMember"], ["amount", "500"]]))).error).toBe("ログインし直してください");
    expect(db.payments).toHaveLength(1);
  });
});

describe("支払いを直せる人（記録した人と幹事だけ）", () => {
  const change = () => form([["payerId", "pQuiet"], ["memo", "書き換え"], ["amount", "1"]]);
  const NOT_YOURS = { error: "この支払いを変更できるのは、記録した人と幹事だけです" };

  it("記録は、メンバーならだれでもできる。記録した人は、払った人とは別に残す", async () => {
    expect(await addPayment("trip", form([["payerId", "pQuiet"], ["memo", "夕食"], ["amount", "1000"], ["createdById", "pOwner"]]))).toEqual({ ok: true });
    expect(db.payments.at(-1)).toMatchObject({ payerId: "pQuiet", createdById: "pMember" });
  });

  it("記録した人は、編集・「精算に入れない」の切り替え・削除・元に戻すができる", async () => {
    expect(await editPayment("trip", "pay1", change())).toEqual({ ok: true });
    expect(await setPaymentExcluded("trip", "pay1", true)).toEqual({ ok: true });
    expect(db.payments[0]).toMatchObject({ memo: "書き換え", excluded: true, createdById: "pMember" });
    const deleted = { ...db.payments[0] };
    expect(await deletePayment("trip", "pay1")).toEqual({ ok: true });
    expect(db.payments).toHaveLength(0);
    expect(await restorePayment("trip", deleted)).toEqual({ ok: true });
    expect(db.payments[0]).toMatchObject({ memo: "書き換え", createdById: "pMember" });
  });

  it("ほかのメンバーが記録した支払いは、自分が払ったものでも変更できない", async () => {
    db.payments[0].payerId = "pQuiet";
    const before = JSON.stringify(db.payments);
    loginAs("quiet");
    expect(await editPayment("trip", "pay1", change())).toEqual(NOT_YOURS);
    expect(await deletePayment("trip", "pay1")).toEqual(NOT_YOURS);
    expect(await setPaymentExcluded("trip", "pay1", true)).toEqual(NOT_YOURS);
    expect(JSON.stringify(db.payments)).toBe(before);
  });

  it("幹事は、だれが記録した支払いでも直せる。記録した人は変わらない", async () => {
    loginAs("owner");
    expect(await editPayment("trip", "pay1", change())).toEqual({ ok: true });
    expect(db.payments[0]).toMatchObject({ memo: "書き換え", createdById: "pMember" });
    expect(await deletePayment("trip", "pay1")).toEqual({ ok: true });
  });

  it("記録した人が分からない支払い（抜けた人や、前からある記録）は、幹事だけが直せる", async () => {
    db.payments[0].createdById = null;
    expect(await editPayment("trip", "pay1", change())).toEqual(NOT_YOURS);
    loginAs("owner");
    expect(await editPayment("trip", "pay1", change())).toEqual({ ok: true });
  });

  it("元に戻すと、記録した人も戻る。幹事でない人は、ほかの人が記録したことにはできない", async () => {
    const deleted = { ...db.payments[0] };
    loginAs("owner");
    await deletePayment("trip", "pay1");
    await restorePayment("trip", deleted);
    expect(db.payments[0].createdById).toBe("pMember");

    loginAs("quiet");
    await restorePayment("trip", { ...deleted, id: "pay2" });
    expect(db.payments.find((p) => p.id === "pay2").createdById).toBe("pQuiet");
  });

  it("元に戻す前に記録した人が抜けていたら、記録した人なしで戻す", async () => {
    const deleted = { ...db.payments[0], payerId: "pOwner" };
    loginAs("owner");
    for (const createdById of ["pGone", "pOther", { not: "" }, null, undefined]) {
      db.payments = [];
      expect(await restorePayment("trip", { ...deleted, createdById })).toEqual({ ok: true });
      expect(db.payments[0].createdById).toBe(null);
    }
  });

  it("ほかの人が先に消していたら、削除は成功として扱う", async () => {
    db.payments = [];
    expect(await deletePayment("trip", "pay1")).toEqual({ ok: true });
  });
});

describe("同じ支払いを送り直したとき", () => {
  const drinks = (amount = "3000") => form([["payerId", "pMember"], ["memo", "飲み物"], ["amount", amount], ["weight", "pOwner:200"], ["weight", "pQuiet:0"]]);
  const recorded = () => db.payments.filter((p) => p.memo === "飲み物");

  it("前の送信が届いていれば、二重に記録せずに成功とする", async () => {
    expect(await addPayment("trip", drinks(), "new1")).toEqual({ ok: true });
    // DB は、割合の並び順を変えて返すことがある
    recorded()[0].weights = { pQuiet: 0, pOwner: 200 };
    expect(await addPayment("trip", drinks(), "new1")).toEqual({ ok: true });
    expect(recorded()).toHaveLength(1);
  });

  it("前の送信が届いていて、内容を変えて送り直したら、変わっていないことを知らせる", async () => {
    await addPayment("trip", drinks(), "new1");
    expect((await addPayment("trip", drinks("5000"), "new1")).error).toContain("さきほどの送信で記録できていました");
    expect(recorded()).toEqual([expect.objectContaining({ amount: 3000 })]);
  });

  it("ほかのプロジェクトの支払いと同じID・おかしなIDでは記録しない", async () => {
    db.payments.push({ id: "theirs", payerId: "pOther", memo: "よそ", amount: 1, projectId: "other" });
    expect((await addPayment("trip", drinks(), "theirs")).error).toBeDefined();
    for (const id of ["../x", { not: "" }, 5, null, ""]) {
      expect(await addPayment("trip", drinks(), id)).toEqual({ error: "入力内容を確認してください" });
    }
    expect(recorded()).toHaveLength(0);
  });
});

describe("editPayment / deletePayment", () => {
  beforeEach(() => loginAs("owner"));
  const edited = () => form([["payerId", "pMember"], ["memo", "書き換え"], ["amount", "1"]]);

  it("支払いを編集できる", async () => {
    await editPayment("trip", "pay1", form([["payerId", "pOwner"], ["memo", "宿代"], ["amount", "12000"]]));
    expect(db.payments[0]).toMatchObject({ payerId: "pOwner", memo: "宿代", amount: 12000 });
  });

  it("ほかのプロジェクトの参加者には付け替えられない", async () => {
    await editPayment("trip", "pay1", form([["payerId", "pOther"], ["amount", "12000"]]));
    expect(db.payments[0]).toMatchObject({ payerId: "pMember", amount: 9000 });
  });

  it("メンバーでない人や、ログインしていない人は編集できない", async () => {
    loginAs("outsider");
    expect(await editPayment("trip", "pay1", edited())).toEqual({ error: "このプロジェクトのメンバーではありません" });
    loginAs(null);
    expect(await editPayment("trip", "pay1", edited())).toEqual({ error: "ログインし直してください" });
    expect(db.payments[0]).toMatchObject({ memo: "宿", amount: 9000 });
  });

  it("ほかのメンバーが先に削除した支払いを編集したら、保存できなかったことを知らせ、一覧を最新にする", async () => {
    const { revalidatePath } = await import("next/cache");
    await deletePayment("trip", "pay1");
    revalidatePath.mockClear();
    expect((await editPayment("trip", "pay1", edited())).error).toContain("すでに削除されています");
    expect(db.payments).toHaveLength(0);
    expect(revalidatePath).toHaveBeenCalledWith("/projects/trip");
  });

  it("自分のプロジェクトを通して、ほかのプロジェクトの支払いを編集・削除することはできない", async () => {
    loginAs("outsider");
    await editPayment("other", "pay1", form([["payerId", "pOther"], ["memo", "書き換え"], ["amount", "1"]]));
    await deletePayment("other", "pay1");
    expect(db.payments).toEqual([{ id: "pay1", payerId: "pMember", createdById: "pMember", memo: "宿", amount: 9000, projectId: "trip" }]);
  });

  it("支払いを削除できる", async () => {
    await deletePayment("trip", "pay1");
    expect(db.payments).toHaveLength(0);
  });

  it("メンバーでない人は削除できない", async () => {
    loginAs("outsider");
    await deletePayment("trip", "pay1");
    expect(db.payments).toHaveLength(1);
  });
});

// Server Action の引数は、ブラウザから文字列以外も送れる。Prisma の検索条件（{ not: "" } など）をIDの代わりに
// 送られても、ほかの人のデータに届かないことを確かめる
describe("IDの代わりに検索条件などを送られたとき", () => {
  const BAD_IDS = [{ not: "" }, { in: ["trip", "other"] }, ["trip"], undefined, null, "", 1];
  const payment = () => form([["payerId", "pOther"], ["memo", "書き換え"], ["amount", "1"]]);
  const snapshot = () => JSON.stringify(db);

  // outsider は「別の旅行」の幹事。自分の参加している分をきっかけに、沖縄旅行のデータに触れないようにする
  it.each([
    ["editProject", (id) => editProject(id, form([["title", "乗っ取り"]]))],
    ["removeParticipant", (id) => removeParticipant(id, "pQuiet")],
    ["makeOrganizer", (id) => makeOrganizer(id, "pQuiet")],
    ["stepDownOrganizer", (id) => stepDownOrganizer(id)],
    ["leaveProject", (id) => leaveProject(id)],
    ["resetInviteLink", (id) => resetInviteLink(id)],
    ["setRoundTo100", (id) => setRoundTo100(id, true)],
    ["deleteProject", (id) => deleteProject(id)],
    ["addPayment", (id) => addPayment(id, payment())],
    ["editPayment", (id) => editPayment(id, "pay1", payment())],
    ["restorePayment", (id) => restorePayment(id, { id: "pay2", payerId: "pOther", memo: "", amount: 1 })],
    ["deletePayment", (id) => deletePayment(id, "pay1")],
    ["setPaymentExcluded", (id) => setPaymentExcluded(id, "pay1", true)],
    ["setNoAlcohol", (id) => setNoAlcohol(id, "pMember", true)],
  ])("%s は、おかしなプロジェクトIDを受け付けない", async (_name, run) => {
    loginAs("outsider");
    const before = snapshot();
    for (const id of BAD_IDS) expect(await run(id)).toEqual({ error: "このプロジェクトのメンバーではありません" });
    expect(snapshot()).toBe(before);
  });

  it("支払いのIDがおかしいときは、編集も削除もしない", async () => {
    loginAs("owner");
    const before = snapshot();
    for (const id of BAD_IDS) {
      expect(await editPayment("trip", id, form([["payerId", "pMember"], ["amount", "1"]]))).toEqual({ error: "入力内容を確認してください" });
      expect(await deletePayment("trip", id)).toEqual({ error: "入力内容を確認してください" });
      expect(await setPaymentExcluded("trip", id, true)).toEqual({ error: "入力内容を確認してください" });
    }
    expect(snapshot()).toBe(before);
  });

  it("メンバーのIDがおかしいときは、外すことも幹事にすることもできない", async () => {
    loginAs("owner");
    const before = snapshot();
    for (const id of [{ not: "pOwner" }, ...BAD_IDS]) {
      expect(await removeParticipant("trip", id)).toEqual({ error: "メンバーが見つかりません" });
      expect(await makeOrganizer("trip", id)).toEqual({ error: "メンバーが見つかりません" });
    }
    expect(snapshot()).toBe(before);
  });
});

describe("割り方を変えた支払い", () => {
  beforeEach(() => loginAs("owner"));

  const beer = (...extra) => form([["payerId", "pMember"], ["memo", "ビール"], ["amount", "3000"], ...extra]);

  it("お酒代と、人ごとの割合を保存し、編集で消せる", async () => {
    expect(await addPayment("trip", beer(["alcohol", "1"], ["weight", "pOwner:200"], ["weight", "pQuiet:0"]))).toEqual({ ok: true });
    expect(db.payments.at(-1)).toMatchObject({ alcohol: true, weights: { pOwner: 200, pQuiet: 0 } });

    await editPayment("trip", "pay1", beer(["weight", "pOwner:50"]));
    expect(db.payments[0]).toMatchObject({ alcohol: false, weights: { pOwner: 50 } });
    await editPayment("trip", "pay1", beer());
    expect(db.payments[0].weights).toEqual({});
  });

  it("ほかのプロジェクトの人の割合は受け付けない", async () => {
    const before = JSON.stringify(db.payments);
    expect(await addPayment("trip", beer(["weight", "pOther:200"]))).toEqual({ error: "入力内容を確認してください" });
    expect(await editPayment("trip", "pay1", beer(["weight", "pOther:200"]))).toEqual({ error: "入力内容を確認してください" });
    expect(JSON.stringify(db.payments)).toBe(before);
  });

  it("全員が「なし」の支払いは保存できない（お酒代で、全員が飲まないときも）", async () => {
    const nobody = { error: "負担する人を1人以上選んでください" };
    const none = ["pOwner", "pMember", "pQuiet"].map((id) => ["weight", `${id}:0`]);
    expect(await addPayment("trip", beer(...none))).toEqual(nobody);
    db.participants.forEach((p) => (p.noAlcohol = true));
    expect(await editPayment("trip", "pay1", beer(["alcohol", "1"]))).toEqual(nobody);
    expect(db.payments).toHaveLength(1);
  });

  it("削除して元に戻すと、割り方も戻る（もういない人の分は消す）", async () => {
    const payment = { ...db.payments[0], alcohol: true, weights: { pOwner: 200, pGone: 0 } };
    await deletePayment("trip", "pay1");
    expect(await restorePayment("trip", payment)).toEqual({ ok: true });
    expect(db.payments[0]).toMatchObject({ alcohol: true, weights: { pOwner: 200 } });
    expect(db.payments[0].weights).not.toHaveProperty("pGone");
  });

  it("元に戻すときも、おかしな割合は受け付けない", async () => {
    const payment = { ...db.payments[0] };
    await deletePayment("trip", "pay1");
    for (const weights of [{ pOwner: 75 }, { pOwner: "100" }, [100], "x", 5]) {
      expect(await restorePayment("trip", { ...payment, weights })).toEqual({ error: "入力内容を確認してください" });
    }
    expect(db.payments).toHaveLength(0);
  });
});

describe("setNoAlcohol（お酒を飲まない）", () => {
  const flag = (id) => Boolean(db.participants.find((p) => p.id === id).noAlcohol);

  it("自分の分は、自分で変えられる", async () => {
    expect(await setNoAlcohol("trip", "pMember", true)).toEqual({ ok: true });
    expect(flag("pMember")).toBe(true);
    await setNoAlcohol("trip", "pMember", false);
    expect(flag("pMember")).toBe(false);
  });

  it("ほかの人の分は、幹事だけが変えられる", async () => {
    expect(await setNoAlcohol("trip", "pQuiet", true)).toEqual({ error: "この操作ができるのは幹事だけです" });
    expect(flag("pQuiet")).toBe(false);
    loginAs("owner");
    expect(await setNoAlcohol("trip", "pQuiet", true)).toEqual({ ok: true });
    expect(flag("pQuiet")).toBe(true);
  });

  it("ほかのプロジェクトの人・おかしな値は受け付けない", async () => {
    loginAs("owner");
    for (const id of ["pOther", "none", { not: "" }, null]) {
      expect(await setNoAlcohol("trip", id, true)).toEqual({ error: "メンバーが見つかりません" });
    }
    expect(await setNoAlcohol("trip", "pQuiet", "yes")).toEqual({ error: "入力内容を確認してください" });
    expect(flag("pOther") || flag("pQuiet")).toBe(false);
  });
});

describe("setPaymentExcluded", () => {
  beforeEach(() => loginAs("owner"));

  it("支払いを精算から外したり戻したりできる", async () => {
    expect(await setPaymentExcluded("trip", "pay1", true)).toEqual({ ok: true });
    expect(db.payments[0]).toMatchObject({ excluded: true, amount: 9000, memo: "宿" });
    expect(await setPaymentExcluded("trip", "pay1", false)).toEqual({ ok: true });
    expect(db.payments[0].excluded).toBe(false);
  });

  it("メンバーでない人・ほかのプロジェクトからは変えられない", async () => {
    loginAs("outsider");
    expect(await setPaymentExcluded("trip", "pay1", true)).toEqual({ error: "このプロジェクトのメンバーではありません" });
    expect((await setPaymentExcluded("other", "pay1", true)).error).toContain("すでに削除されています");
    expect(db.payments[0].excluded).toBeFalsy();
  });

  it("はい・いいえ以外の値は受け付けない", async () => {
    for (const value of ["true", 1, null, undefined, { set: true }]) {
      expect(await setPaymentExcluded("trip", "pay1", value)).toEqual({ error: "入力内容を確認してください" });
    }
    expect(db.payments[0].excluded).toBeFalsy();
  });
});

describe("restorePayment", () => {
  beforeEach(() => loginAs("owner"));

  it("精算に入れない支払いは、そのままの状態で戻る", async () => {
    await setPaymentExcluded("trip", "pay1", true);
    const deleted = { ...db.payments[0] };
    await deletePayment("trip", "pay1");
    await restorePayment("trip", deleted);
    expect(db.payments[0].excluded).toBe(true);
  });

  it("削除した支払いを同じIDで作り直す", async () => {
    const deleted = { ...db.payments[0] };
    await deletePayment("trip", "pay1");
    await restorePayment("trip", deleted);
    expect(db.payments).toEqual([expect.objectContaining({ id: "pay1", amount: 9000, payerId: "pMember" })]);
  });

  it("メンバーでない人は元に戻せない", async () => {
    const deleted = { ...db.payments[0] };
    await deletePayment("trip", "pay1");
    loginAs("outsider");
    expect(await restorePayment("trip", deleted)).toEqual({ error: "このプロジェクトのメンバーではありません" });
    expect(db.payments).toHaveLength(0);
  });

  it("同じIDの支払いがまだあるときは二重に作らない", async () => {
    await restorePayment("trip", { ...db.payments[0] });
    expect(db.payments).toHaveLength(1);
  });

  it("おかしなID・内容・未来の作成日時は受け付けない", async () => {
    await deletePayment("trip", "pay1");
    const base = { id: "pay1", payerId: "pMember", memo: "宿", amount: 9000 };
    for (const payment of [
      { ...base, id: "../pay1" },
      { ...base, id: 123 },
      { ...base, memo: 123 },
      { ...base, createdAt: "not-a-date" },
      { ...base, createdAt: new Date(Date.now() + 86_400_000).toISOString() },
    ]) {
      expect(await restorePayment("trip", payment)).toEqual({ error: "入力内容を確認してください" });
    }
    expect(db.payments).toHaveLength(0);
  });
});

describe("setRoundTo100（100円単位にまるめる）", () => {
  const trip = () => db.projects.find((p) => p.id === "trip");

  it("幹事だけが切り替えられる", async () => {
    expect(await setRoundTo100("trip", true)).toEqual({ error: "この操作ができるのは幹事だけです" });
    expect(Boolean(trip().roundTo100)).toBe(false);
    loginAs("owner");
    expect(await setRoundTo100("trip", true)).toEqual({ ok: true });
    expect(trip().roundTo100).toBe(true);
    expect(await setRoundTo100("trip", false)).toEqual({ ok: true });
    expect(trip().roundTo100).toBe(false);
  });

  it("オン・オフのほかの値は受け付けない", async () => {
    loginAs("owner");
    for (const value of ["true", 1, null, undefined, { set: true }]) {
      expect(await setRoundTo100("trip", value)).toEqual({ error: "入力内容を確認してください" });
    }
    expect(Boolean(trip().roundTo100)).toBe(false);
  });
});

describe("resetInviteLink", () => {
  it("幹事は招待リンクを作り直せ、新しい鍵は推測できない長さの乱数になる", async () => {
    loginAs("owner");
    expect(await resetInviteLink("trip")).toEqual({ ok: true });
    expect(db.projects[0].inviteToken).not.toBe("invite-trip");
    expect(db.projects[0].inviteToken).toMatch(/^[A-Za-z0-9_-]{24}$/);
  });

  it("幹事でないメンバーは作り直せない", async () => {
    expect((await resetInviteLink("trip")).error).toBeDefined();
    expect(db.projects[0].inviteToken).toBe("invite-trip");
  });
});

describe("editProject", () => {
  it("幹事だけが編集できる", async () => {
    await editProject("trip", form([["title", "宮古島旅行"]]));
    expect(db.projects[0].title).toBe("沖縄旅行");

    loginAs("owner");
    await editProject("trip", form([["title", "宮古島旅行"]]));
    expect(db.projects[0].title).toBe("宮古島旅行");
  });
});

describe("日程調整との関係", () => {
  beforeEach(() => {
    loginAs("owner");
    Object.assign(db.projects[0], { days: 3, rangeStart: "2026-11-01", rangeEnd: "2026-11-30", tentativeStart: "2026-11-14", startDate: "", endDate: "" });
    db.participants.filter((p) => p.projectId === "trip").forEach((p) => Object.assign(p, { availabilitySubmitted: true, tentativeAnswer: "yes" }));
    db.participants.find((p) => p.id === "pQuiet").tentativeAnswer = null;
  });
  const undecided = (rangeEnd) =>
    form([["title", "沖縄旅行"], ["dateMode", "undecided"], ["days", "3"], ["rangeStart", "2026-11-01"], ["rangeEnd", rangeEnd]]);

  it("編集で期間を変えると、行ける日の提出と仮決定をやり直す", async () => {
    await editProject("trip", undecided("2026-12-15"));
    expect(db.projects[0].tentativeStart).toBeNull();
    const trip = db.participants.filter((p) => p.projectId === "trip");
    expect(trip.every((p) => !p.availabilitySubmitted && p.tentativeAnswer === null)).toBe(true);
  });

  it("期間も日数も変えなければ、日程調整はそのまま", async () => {
    await editProject("trip", undecided("2026-11-30"));
    expect(db.projects[0].tentativeStart).toBe("2026-11-14");
    expect(db.participants.find((p) => p.id === "pMember").availabilitySubmitted).toBe(true);
  });

  it("編集で期間を狭めると、期間外になった行ける日を削除する", async () => {
    db.availableDays = [
      { id: "d1", participantId: "pMember", date: "2026-11-05" },
      { id: "d2", participantId: "pMember", date: "2026-11-15" },
      { id: "d3", participantId: "pMember", date: "2026-11-25" },
    ];
    await editProject(
      "trip",
      form([["title", "沖縄旅行"], ["dateMode", "undecided"], ["days", "3"], ["rangeStart", "2026-11-10"], ["rangeEnd", "2026-11-20"]])
    );
    expect(db.availableDays.map((d) => d.date)).toEqual(["2026-11-15"]);
  });

  it("編集で固定日程に切り替えると、以前の日程調整の期間を消す", async () => {
    await editProject(
      "trip",
      form([["title", "沖縄旅行"], ["dateMode", "fixed"], ["startDate", "2026-12-01"], ["endDate", "2026-12-20"]])
    );
    expect(db.projects[0]).toMatchObject({ startDate: "2026-12-01", endDate: "2026-12-20", days: null, rangeStart: null, rangeEnd: null, tentativeStart: null });
  });

  it("まだ答えていない人が自分で抜けても、残りの全員が ○ なら日程が確定する", async () => {
    loginAs("quiet");
    expect(await leaveProject("trip")).toEqual({ ok: true });
    expect(db.projects[0]).toMatchObject({ startDate: "2026-11-14", endDate: "2026-11-16", tentativeStart: null });
  });

  it("まだ答えていない人を外すと、残りの全員が ○ なので日程が確定する", async () => {
    expect(await removeParticipant("trip", "pQuiet")).toEqual({ ok: true });
    expect(db.projects[0]).toMatchObject({ startDate: "2026-11-14", endDate: "2026-11-16", tentativeStart: null });
  });
});

describe("removeParticipant", () => {
  beforeEach(() => loginAs("owner"));

  it("幹事は、支払い記録のないメンバーを外せる", async () => {
    expect(await removeParticipant("trip", "pQuiet")).toEqual({ ok: true });
    expect(db.participants.map((p) => p.id)).not.toContain("pQuiet");
  });

  it("支払い記録があるメンバーは外せない", async () => {
    const result = await removeParticipant("trip", "pMember");
    expect(result.error).toContain("支払い記録があるため外せません");
    expect(db.participants.map((p) => p.id)).toContain("pMember");
  });

  it("幹事は外せない", async () => {
    expect((await removeParticipant("trip", "pOwner")).error).toContain("幹事は外せません");
  });

  it("幹事以外は外せない", async () => {
    loginAs("member");
    expect((await removeParticipant("trip", "pQuiet")).error).toBe("メンバーを外せるのは幹事だけです");
    expect(db.participants.map((p) => p.id)).toContain("pQuiet");
  });

  it("ほかのプロジェクトの参加者は外せない", async () => {
    expect((await removeParticipant("trip", "pOther")).error).toBe("メンバーが見つかりません");
  });

  it("確認の直後に支払いが記録されても、DBの制約で止めてエラーを返す", async () => {
    // _count では 0 件に見えるが、削除のときには支払いがある状況を作る
    const { prisma } = await import("@/lib/prisma");
    const original = prisma.participant.findFirst;
    prisma.participant.findFirst = async (args) => {
      const found = await original(args);
      db.payments.push({ id: "late", payerId: "pQuiet", amount: 100, projectId: "trip" });
      return { ...found, _count: { payments: 0 } };
    };
    try {
      expect((await removeParticipant("trip", "pQuiet")).error).toContain("支払い記録があるため外せません");
      expect(db.participants.map((p) => p.id)).toContain("pQuiet");
    } finally {
      prisma.participant.findFirst = original;
    }
  });
});

describe("makeOrganizer・stepDownOrganizer（幹事を複数にする）", () => {
  it("幹事は、ほかのメンバーを幹事にできる", async () => {
    loginAs("owner");
    expect(await makeOrganizer("trip", "pMember")).toEqual({ ok: true });
    expect(db.participants.find((p) => p.id === "pMember").isOwner).toBe(true);
  });

  it("幹事でない人や、ほかのプロジェクトの参加者は幹事にできない", async () => {
    expect((await makeOrganizer("trip", "pQuiet")).error).toBe("この操作ができるのは幹事だけです");
    loginAs("owner");
    expect((await makeOrganizer("trip", "pOther")).error).toBe("メンバーが見つかりません");
    expect(db.participants.find((p) => p.id === "pQuiet").isOwner).toBe(false);
  });

  it("ほかに幹事がいなければ、幹事をやめられない", async () => {
    loginAs("owner");
    expect((await stepDownOrganizer("trip")).error).toContain("ほかに幹事がいない");
    expect(db.participants.find((p) => p.id === "pOwner").isOwner).toBe(true);
  });

  it("ほかに幹事がいれば、幹事をやめられる", async () => {
    loginAs("owner");
    await makeOrganizer("trip", "pMember");
    expect(await stepDownOrganizer("trip")).toEqual({ ok: true });
    expect(db.participants.find((p) => p.id === "pOwner").isOwner).toBe(false);
  });

  it("幹事をやめる直前に他の幹事が辞めても、幹事0人にはしない", async () => {
    loginAs("owner");
    await makeOrganizer("trip", "pMember");
    const { prisma } = await import("@/lib/prisma");
    const originalTx = prisma.$transaction;
    prisma.$transaction = async (run) => {
      db.participants.find((p) => p.id === "pMember").isOwner = false;
      return originalTx(run);
    };
    try {
      expect((await stepDownOrganizer("trip")).error).toContain("ほかに幹事がいない");
      expect(db.participants.find((p) => p.id === "pOwner").isOwner).toBe(true);
    } finally {
      prisma.$transaction = originalTx;
    }
  });
});

describe("leaveProject（自分で抜ける）", () => {
  it("支払い記録のないメンバーは抜けられる", async () => {
    loginAs("quiet");
    expect(await leaveProject("trip")).toEqual({ ok: true });
    expect(db.participants.map((p) => p.id)).not.toContain("pQuiet");
  });

  it("支払い記録がある人は抜けられない", async () => {
    expect((await leaveProject("trip")).error).toContain("支払い記録があるため抜けられません");
    expect(db.participants.map((p) => p.id)).toContain("pMember");
  });

  it("ほかに幹事がいない幹事は抜けられず、ほかの人を幹事にすれば抜けられる", async () => {
    loginAs("owner");
    expect((await leaveProject("trip")).error).toContain("ほかに幹事がいない");
    await makeOrganizer("trip", "pQuiet");
    expect(await leaveProject("trip")).toEqual({ ok: true });
    expect(db.participants.map((p) => p.id)).not.toContain("pOwner");
  });

  it("メンバーが自分だけなら抜けられない（プロジェクトの削除をすすめる）", async () => {
    loginAs("outsider");
    expect((await leaveProject("other")).error).toContain("メンバーがあなただけ");
  });

  it("ゲストが抜けると、このブラウザのログイン状態も消える", async () => {
    db.participants.push({ id: "pGuest", name: "さくら", projectId: "trip", userId: null, isOwner: false, retired: false, guestCodeHash: hashGuestCode("K7QM3XRP4N") });
    guestCookies.set(guestCookieName("trip"), "K7QM3XRP4N");
    loginAs(null);

    expect(await leaveProject("trip")).toEqual({ ok: true });
    expect(db.participants.map((p) => p.id)).not.toContain("pGuest");
    expect(guestCookies.has(guestCookieName("trip"))).toBe(false);
  });
});

describe("deleteProject", () => {
  it("幹事だけが削除できる", async () => {
    expect(await deleteProject("trip")).toEqual({ error: "この操作ができるのは幹事だけです" });
    // ほかのプロジェクトの幹事でも削除できない
    loginAs("outsider");
    expect(await deleteProject("trip")).toEqual({ error: "このプロジェクトのメンバーではありません" });
    expect(db.projects.map((p) => p.id)).toEqual(["trip", "other"]);

    loginAs("owner");
    expect(await deleteProject("trip")).toEqual({ ok: true });
    expect(db.projects.map((p) => p.id)).toEqual(["other"]);
  });

  it("ゲストの幹事が削除すると、このブラウザのログイン状態も消える", async () => {
    db.participants.push({ id: "pGuestOwner", name: "さくら", projectId: "trip", userId: null, isOwner: true, retired: false, guestCodeHash: hashGuestCode("K7QM3XRP4N") });
    guestCookies.set(guestCookieName("trip"), "K7QM3XRP4N");
    loginAs(null);

    expect(await deleteProject("trip")).toEqual({ ok: true });
    expect(db.projects.map((p) => p.id)).not.toContain("trip");
    expect(guestCookies.has(guestCookieName("trip"))).toBe(false);
  });
});
