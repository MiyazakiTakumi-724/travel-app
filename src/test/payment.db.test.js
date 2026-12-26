import { beforeEach, describe, expect, it } from "vitest";
import { as, form, resetDatabase } from "./dbHelpers";
import { prisma } from "@/lib/prisma";
import { addPayment, deletePayment, editPayment, removeParticipant, restorePayment } from "@/app/projects/[id]/actions";

// 支払いの「追加した人」を、本物の PostgreSQL で確かめる（外部キーの動きは、偽物のDBでは分からない）
const beer = (memo) => form({ payerId: "pBoss", memo, amount: "3000", alcohol: "1", weight: "pBoss:200" });
const asUser = (user, run) => as({ user }, run);

beforeEach(async () => {
  await resetDatabase();
  await prisma.user.createMany({ data: [{ id: "boss" }, { id: "hanako" }, { id: "jiro" }] });
  await prisma.project.create({
    data: {
      id: "bbq",
      inviteToken: "t-bbq",
      title: "バーベキュー",
      destination: "",
      participants: {
        create: [
          { id: "pBoss", name: "boss", userId: "boss", isOwner: true },
          { id: "pHanako", name: "hanako", userId: "hanako" },
          { id: "pJiro", name: "jiro", userId: "jiro" },
        ],
      },
    },
  });
  expect(await asUser("hanako", () => addPayment("bbq", beer("ビール")))).toEqual({ ok: true });
});

const load = () => prisma.payment.findFirst();

describe("支払いを追加した人", () => {
  it("追加した人だけが直せて、削除して元に戻しても変わらない", async () => {
    const payment = await load();
    expect(payment.createdById).toBe("pHanako");
    expect((await asUser("jiro", () => editPayment("bbq", payment.id, beer("書き換え")))).error).toBeDefined();
    expect((await asUser("jiro", () => deletePayment("bbq", payment.id))).error).toBeDefined();
    expect(await load()).toEqual(payment);

    expect(await asUser("hanako", () => deletePayment("bbq", payment.id))).toEqual({ ok: true });
    expect(await asUser("hanako", () => restorePayment("bbq", payment))).toEqual({ ok: true });
    expect(await load()).toEqual(payment);
  });

  it("追加した人をメンバーから外せて、支払いは残る（そのあとは幹事が直せる）", async () => {
    const payment = await load();
    expect(await asUser("boss", () => removeParticipant("bbq", "pHanako"))).toEqual({ ok: true });
    expect(await load()).toEqual({ ...payment, createdById: null });
    expect(await asUser("boss", () => editPayment("bbq", payment.id, beer("ビールと氷")))).toEqual({ ok: true });
  });
});
