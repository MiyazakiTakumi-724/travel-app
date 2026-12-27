import { beforeEach, describe, expect, it } from "vitest";
import { as, createTrip, form, resetDatabase } from "./dbHelpers";
import { prisma } from "@/lib/prisma";
import { addPayment, deletePayment, editPayment, removeParticipant, restorePayment } from "@/app/projects/[id]/actions";

// 送り直しで二重に記録しないことを、本物の PostgreSQL で確かめる（同時に届いたときの動きは、偽物のDBでは分からない）
let trip;
let boss;
const drinks = (amount) => form({ payerId: boss, memo: "飲み物", amount, alcohol: "1", weight: `${boss}:200` });
const send = (user, amount = "3000") => as({ user }, () => addPayment(trip, drinks(amount), "new1"));

beforeEach(async () => {
  await resetDatabase();
  const project = await createTrip({ boss: { isOwner: true }, hanako: {} });
  trip = project.id;
  boss = (await prisma.participant.findFirst({ where: { projectId: trip, name: "boss" } })).id;
});

describe("支払いの送り直し", () => {
  it("同じ支払いが同時に何度届いても、1件だけ記録する", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => send("hanako")));
    expect(results).toEqual(Array(5).fill({ ok: true }));
    expect(await prisma.payment.count()).toBe(1);
  });

  it("内容を変えて送り直しても、記録済みの支払いは変わらず、そのことを知らせる", async () => {
    await send("hanako");
    expect((await send("hanako", "5000")).error).toContain("記録できていました");
    expect(await prisma.payment.findMany()).toEqual([expect.objectContaining({ id: "new1", amount: 3000 })]);
  });

  it("幹事が削除して元に戻すと、割り方も日時も同じ支払いに戻る", async () => {
    await send("hanako");
    const payment = await prisma.payment.findFirst();
    expect(await as({ user: "boss" }, () => deletePayment(trip, "new1"))).toEqual({ ok: true });
    expect(await as({ user: "boss" }, () => restorePayment(trip, payment))).toEqual({ ok: true });
    expect(await prisma.payment.findFirst()).toEqual(payment);
  });
});

describe("支払いを記録した人", () => {
  it("メンバーから外しても支払いは残り、そのあとは幹事だけが直せる", async () => {
    await send("hanako");
    const payment = await prisma.payment.findFirst();
    const hanako = await prisma.participant.findFirst({ where: { projectId: trip, name: "hanako" } });
    expect(payment.createdById).toBe(hanako.id);

    expect(await as({ user: "boss" }, () => removeParticipant(trip, hanako.id))).toEqual({ ok: true });
    expect(await prisma.payment.findFirst()).toEqual({ ...payment, createdById: null });
    expect(await as({ user: "boss" }, () => editPayment(trip, "new1", drinks("5000")))).toEqual({ ok: true });
  });
});
