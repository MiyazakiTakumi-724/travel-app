import { beforeEach, describe, expect, it } from "vitest";
import { as, form, resetDatabase } from "./dbHelpers";
import { prisma } from "@/lib/prisma";
import { hashGuestCode } from "@/lib/guestCode";
import { reissueGuestCode } from "@/app/guestActions";
import * as actions from "@/app/projects/[id]/actions";
import * as itinerary from "@/app/projects/[id]/itineraryActions";
import * as schedule from "@/app/projects/[id]/scheduleActions";

// Server Action の引数には、ブラウザからオブジェクトも送れる。ID の代わりに Prisma の検索条件を送られても、
// ほかの人のプロジェクトに届かないことを、本物の Prisma と PostgreSQL で確かめる
const NOT_MEMBER = { error: "このプロジェクトのメンバーではありません" };
const ANY_ID = { not: "" };

const everything = async () =>
  JSON.stringify([
    await prisma.project.findMany({ orderBy: { id: "asc" } }),
    await prisma.participant.findMany({ orderBy: { id: "asc" }, include: { availableDays: true } }),
    await prisma.payment.findMany({ orderBy: { id: "asc" } }),
    await prisma.itineraryItem.findMany({ orderBy: { id: "asc" } }),
  ]);

beforeEach(async () => {
  await resetDatabase();
  await prisma.user.createMany({ data: [{ id: "evil" }, { id: "boss" }] });
  // 攻撃する人は、自分のプロジェクトの幹事で、狙うプロジェクトにはふつうのメンバーとして入っている人（evil2）もいる
  await prisma.project.create({
    data: {
      id: "mine",
      inviteToken: "t-mine",
      title: "自分の旅行",
      destination: "",
      participants: { create: [{ id: "pEvil", name: "evil", userId: "evil", isOwner: true }] },
    },
  });
  await prisma.project.create({
    data: {
      id: "victim",
      inviteToken: "t-victim",
      title: "他人の旅行",
      destination: "",
      startDate: "2027-01-01",
      endDate: "2027-01-02",
      days: 2,
      rangeStart: "2027-01-01",
      rangeEnd: "2027-01-31",
      participants: {
        create: [
          { id: "pBoss", name: "boss", userId: "boss", isOwner: true },
          { id: "pGuest", name: "guest", guestCodeHash: hashGuestCode("ABCDEFGHJK") },
        ],
      },
      itineraryItems: { create: [{ id: "item1", dayIndex: 1, text: "水族館" }] },
    },
  });
  await prisma.payment.createMany({
    data: [1, 2].map((n) => ({ id: `pay${n}`, projectId: "victim", payerId: "pBoss", memo: "宿", amount: n * 1000 })),
  });
});

const payment = () => form({ payerId: "pBoss", memo: "書き換え", amount: "1" });

describe("プロジェクトIDの代わりに検索条件を送る", () => {
  it.each([
    ["editProject", (id) => actions.editProject(id, form({ title: "乗っ取り" }))],
    ["removeParticipant", (id) => actions.removeParticipant(id, "pGuest")],
    ["makeOrganizer", (id) => actions.makeOrganizer(id, "pGuest")],
    ["stepDownOrganizer", (id) => actions.stepDownOrganizer(id)],
    ["leaveProject", (id) => actions.leaveProject(id)],
    ["resetInviteLink", (id) => actions.resetInviteLink(id)],
    ["setRoundTo100", (id) => actions.setRoundTo100(id, true)],
    ["deleteProject", (id) => actions.deleteProject(id)],
    ["addPayment", (id) => actions.addPayment(id, payment())],
    ["editPayment", (id) => actions.editPayment(id, "pay1", payment())],
    ["editPayment（支払いのIDも）", (id) => actions.editPayment(id, ANY_ID, payment())],
    ["restorePayment", (id) => actions.restorePayment(id, { id: "pay3", payerId: "pBoss", memo: "", amount: 1 })],
    ["deletePayment", (id) => actions.deletePayment(id, "pay1")],
    ["setPaymentExcluded", (id) => actions.setPaymentExcluded(id, "pay1", true)],
    ["setPaymentExcluded（支払いのIDも）", (id) => actions.setPaymentExcluded(id, ANY_ID, true)],
    ["setNoAlcohol", (id) => actions.setNoAlcohol(id, "pGuest", true)],
    ["setNoAlcohol（メンバーのIDも）", (id) => actions.setNoAlcohol(id, ANY_ID, true)],
    ["deletePayment（支払いのIDも）", (id) => actions.deletePayment(id, ANY_ID)],
    ["addItineraryItem", (id) => itinerary.addItineraryItem(id, 1, "", "予定")],
    ["updateItineraryItem", (id) => itinerary.updateItineraryItem(id, "item1", "", "書き換え")],
    ["restoreItineraryItem", (id) => itinerary.restoreItineraryItem(id, { id: "item2", dayIndex: 1, text: "予定" })],
    ["deleteItineraryItem", (id) => itinerary.deleteItineraryItem(id, "item1")],
    ["setAvailable", (id) => schedule.setAvailable(id, "2027-01-03", true)],
    ["replaceAvailability", (id) => schedule.replaceAvailability(id, ["2027-01-03"])],
    ["submitAvailability", (id) => schedule.submitAvailability(id)],
    ["unsubmitAvailability", (id) => schedule.unsubmitAvailability(id)],
    ["proposeSchedule", (id) => schedule.proposeSchedule(id, "2027-01-03")],
    ["answerTentative", (id) => schedule.answerTentative(id, "yes")],
    ["cancelTentative", (id) => schedule.cancelTentative(id)],
    ["reopenSchedule", (id) => schedule.reopenSchedule(id)],
    ["reissueGuestCode", (id) => reissueGuestCode(id, "pGuest")],
    ["reissueGuestCode（参加者のIDも）", (id) => reissueGuestCode(id, { notIn: ["pEvil", "pBoss"] })],
  ])("%s は何もせず、メンバーではないと返す", async (_name, run) => {
    const before = await everything();
    for (const id of [ANY_ID, { in: ["mine", "victim"] }, undefined]) {
      expect(await as({ user: "evil" }, () => run(id))).toEqual(NOT_MEMBER);
    }
    expect(await everything()).toBe(before);
  });
});

describe("自分のプロジェクトから、ほかのIDの代わりに検索条件を送る", () => {
  it("支払い・予定・メンバーのどれにも当てはまらない", async () => {
    // 狙うプロジェクトのふつうのメンバーと、自分のプロジェクトの幹事の、どちらの立場でも試す
    await prisma.participant.create({ data: { id: "pEvil2", name: "evil", userId: "evil", projectId: "victim" } });
    const before = await everything();
    for (const id of [ANY_ID, { startsWith: "" }, undefined]) {
      for (const run of [
        () => actions.editPayment("victim", id, payment()),
        () => actions.deletePayment("victim", id),
        () => itinerary.updateItineraryItem("victim", id, "", "書き換え"),
        () => itinerary.deleteItineraryItem("victim", id),
        () => actions.removeParticipant("mine", id),
        () => actions.makeOrganizer("mine", id),
        () => reissueGuestCode("mine", id),
      ]) {
        expect((await as({ user: "evil" }, run)).error).toBeDefined();
      }
    }
    expect(await everything()).toBe(before);
  });
});
