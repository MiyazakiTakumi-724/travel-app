import { beforeEach, describe, expect, it } from "vitest";
import { as, createTrip, form, loadTrip, resetDatabase } from "./dbHelpers";
import { prisma } from "@/lib/prisma";
import { createGuestProject, enterGuestCode, joinAsGuest } from "@/app/guestActions";
import { deleteAccount } from "@/app/projects/actions";
import { leaveProject, removeParticipant, stepDownOrganizer } from "@/app/projects/[id]/actions";
import { answerTentative, proposeSchedule, unsubmitAvailability } from "@/app/projects/[id]/scheduleActions";

// 何人かが同時に操作しても、データがおかしくならないことを、本物の PostgreSQL で確かめる。
// 同時に起きるかはタイミングしだいなので、それぞれ何回か繰り返す
const ROUNDS = 10;
const repeat = async (run) => {
  for (let i = 0; i < ROUNDS; i++) await run(i);
};
const organizers = (trip) => trip.participants.filter((p) => p.isOwner && !p.retired).length;

beforeEach(resetDatabase);

describe("日程の確定", () => {
  const voting = { tentativeStart: "2027-01-03" };

  it("最後の2人が同時に ○ と答えても、日程が確定する", () =>
    repeat(async () => {
      const { id } = await createTrip({ u1: { isOwner: true, tentativeAnswer: "yes" }, u2: {}, u3: {} }, voting);
      await Promise.all(["u2", "u3"].map((user) => as({ user }, () => answerTentative(id, "yes"))));
      expect(await loadTrip(id)).toMatchObject({ startDate: "2027-01-03", tentativeStart: null });
    }));

  it("最後の1人が ○ と答えるのと、答えていない人を外すのが同時でも、日程が確定する", () =>
    repeat(async () => {
      const { id } = await createTrip({ u1: { isOwner: true, tentativeAnswer: "yes" }, u2: {}, u3: {} }, voting);
      const quiet = (await loadTrip(id)).participants.find((p) => p.userId === "u3");
      await Promise.all([
        as({ user: "u1" }, () => removeParticipant(id, quiet.id)),
        as({ user: "u2" }, () => answerTentative(id, "yes")),
      ]);
      expect(await loadTrip(id)).toMatchObject({ startDate: "2027-01-03", tentativeStart: null });
    }));

  it("仮決定と、行ける日の提出の取り消しが同時でも、未提出の人がいるまま仮決定にならない", () =>
    repeat(async () => {
      const { id } = await createTrip({ u1: { isOwner: true }, u2: {} });
      await Promise.all([
        as({ user: "u1" }, () => proposeSchedule(id, "2027-01-03")),
        as({ user: "u2" }, () => unsubmitAvailability(id)),
      ]);
      const trip = await loadTrip(id);
      const allSubmitted = trip.participants.every((p) => p.availabilitySubmitted);
      expect(Boolean(trip.tentativeStart)).toBe(allSubmitted);
    }));
});

describe("幹事が必ず1人は残る", () => {
  const twoOrganizers = { u1: { isOwner: true }, u2: { isOwner: true }, u3: {} };

  it("幹事2人が同時に幹事をやめる", () =>
    repeat(async () => {
      const { id } = await createTrip(twoOrganizers);
      await Promise.all(["u1", "u2"].map((user) => as({ user }, () => stepDownOrganizer(id))));
      expect(organizers(await loadTrip(id))).toBe(1);
    }));

  it("幹事2人が同時に抜ける", () =>
    repeat(async () => {
      const { id } = await createTrip(twoOrganizers);
      await Promise.all(["u1", "u2"].map((user) => as({ user }, () => leaveProject(id))));
      expect(organizers(await loadTrip(id))).toBe(1);
    }));

  it("幹事2人が同時にアカウントを削除すると、残った人が幹事になる", () =>
    repeat(async () => {
      const { id } = await createTrip(twoOrganizers);
      // 成功すると画面の移動（redirect）が例外として飛ぶ
      const results = await Promise.allSettled(["u1", "u2"].map((user) => as({ user }, () => deleteAccount())));
      expect(results.map((r) => r.reason?.path)).toEqual(["/?deleted=1", "/?deleted=1"]);
      const trip = await loadTrip(id);
      expect(trip.participants.map((p) => [p.userId, p.isOwner])).toEqual([["u3", true]]);
    }));
});

describe("回数の制限", () => {
  const settle = (count, run) => Promise.allSettled(Array.from({ length: count }, (_, i) => as({}, () => run(i))));

  it("間違ったコードを同時にたくさん送っても、確かめるのは10回まで", async () => {
    const results = await settle(50, () => enterGuestCode(form({ code: "ZZZZZ-ZZZZZ" })));
    const checked = results.filter((r) => r.value?.error.includes("コードが見つかりません"));
    expect(checked.length).toBeLessThanOrEqual(10);
  });

  it("ゲストのプロジェクト作成は、同時に送っても10件まで", async () => {
    await settle(30, () => createGuestProject(form({ nickname: "はなこ", title: "温泉旅行" })));
    expect(await prisma.project.count()).toBeLessThanOrEqual(10);
  });

  it("ゲストの参加は、同時に送っても20人まで", async () => {
    const trip = await createTrip({ u1: { isOwner: true } });
    await settle(50, (i) => joinAsGuest(trip.inviteToken, form({ nickname: `友人${i}` })));
    expect(await prisma.participant.count({ where: { userId: null } })).toBeLessThanOrEqual(20);
  });
});
