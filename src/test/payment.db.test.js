import { beforeEach, describe, expect, it } from "vitest";
import { as, createTrip, form, resetDatabase } from "./dbHelpers";
import { prisma } from "@/lib/prisma";
import { addPayment, deletePayment, restorePayment } from "@/app/projects/[id]/actions";

// 削除した支払いを元に戻すと同じ支払いになることを、本物の PostgreSQL で確かめる
let trip;
let boss;
const drinks = (amount) => form({ payerId: boss, memo: "飲み物", amount, alcohol: "1", weight: `${boss}:200` });
const send = (user) => as({ user }, () => addPayment(trip, drinks("3000")));

beforeEach(async () => {
  await resetDatabase();
  const project = await createTrip({ boss: { isOwner: true }, hanako: {} });
  trip = project.id;
  boss = (await prisma.participant.findFirst({ where: { projectId: trip, name: "boss" } })).id;
});

describe("支払いの削除と元に戻す", () => {
  it("幹事が削除して元に戻すと、割り方も日時も同じ支払いに戻る", async () => {
    await send("hanako");
    const payment = await prisma.payment.findFirst();
    expect(await as({ user: "boss" }, () => deletePayment(trip, payment.id))).toEqual({ ok: true });
    expect(await as({ user: "boss" }, () => restorePayment(trip, payment))).toEqual({ ok: true });
    expect(await prisma.payment.findFirst()).toEqual(payment);
  });
});
