"use server";

import { revalidatePath } from "next/cache";
import { INVALID_INPUT } from "@/lib/access";
import { requireOwner as requireOwnerActor, requireParticipant } from "@/lib/actor";
import { daysBetween, isValidDate } from "@/lib/dates";
import { wordsOf } from "@/lib/projectKind";
import { withProjectTx } from "@/lib/projectTx";
import { ANSWERS, fitsInRange, schedulePhase } from "@/lib/schedule";
import { confirmIfAllAgreed, resetAnswers } from "@/lib/scheduleServer";

const ALREADY_SUBMITTED = { error: "提出済みです。変えるときは「修正する」を押してください" };

// 日程調整の流れ
// 1. メンバーが行ける日を付けて提出する（全員が提出するまで次に進めない）
// 2. 幹事が、提出された行ける日を見て日程を仮決定する
// 3. メンバーが仮決定の日程に ○× で答え、全員が ○ なら自動で確定する

const refresh = (projectId) => {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
};

const inRange = (project, date) =>
  isValidDate(date) && daysBetween(project.rangeStart, date) >= 0 && daysBetween(date, project.rangeEnd) >= 0;

// 自分の「行ける日」を付けたり外したりする（提出するまでは何度でも変えられる）
export async function setAvailable(projectId, date, available) {
  const { participant: actor, error } = await requireParticipant(projectId);
  if (error) return error;

  const result = await withProjectTx(projectId, actor.id, {}, async (tx, project, me) => {
    if (schedulePhase(project, project.participants) === "notStarted" || !inRange(project, date)) return INVALID_INPUT;
    if (me.availabilitySubmitted) return ALREADY_SUBMITTED;

    if (available) {
      await tx.availableDay.upsert({
        where: { participantId_date: { participantId: me.id, date } },
        create: { participantId: me.id, date },
        update: {},
      });
    } else {
      await tx.availableDay.deleteMany({ where: { participantId: me.id, date } });
    }
    return { ok: true };
  });
  if (result.error) return result;

  refresh(projectId);
  return { ok: true };
}

// 自分の行ける日を、まとめて置き換える（「全部」「土日祝だけ」「全部外す」のボタン用）
export async function replaceAvailability(projectId, dates) {
  const { participant: actor, error } = await requireParticipant(projectId);
  if (error) return error;

  const result = await withProjectTx(projectId, actor.id, {}, async (tx, project, me) => {
    if (schedulePhase(project, project.participants) === "notStarted" || !Array.isArray(dates)) return INVALID_INPUT;
    if (me.availabilitySubmitted) return ALREADY_SUBMITTED;

    // 期間の外の日や、おかしな日付は入れない
    const valid = [...new Set(dates.map(String))].filter((date) => inRange(project, date));
    await tx.availableDay.deleteMany({ where: { participantId: me.id } });
    if (valid.length > 0) {
      await tx.availableDay.createMany({ data: valid.map((date) => ({ participantId: me.id, date })) });
    }
    return { ok: true };
  });
  if (result.error) return result;

  refresh(projectId);
  return { ok: true };
}

// 行ける日を提出する
export async function submitAvailability(projectId) {
  const { participant: actor, error } = await requireParticipant(projectId);
  if (error) return error;

  const result = await withProjectTx(projectId, actor.id, {}, async (tx, project, me) => {
    if (schedulePhase(project, project.participants) === "notStarted") return INVALID_INPUT;
    await tx.participant.update({ where: { id: me.id }, data: { availabilitySubmitted: true } });
    return { ok: true };
  });
  if (result.error) return result;

  refresh(projectId);
  return { ok: true };
}

// 提出を取り消して、行ける日を付け直す（幹事が仮決定する前だけ）
export async function unsubmitAvailability(projectId) {
  const { participant: actor, error } = await requireParticipant(projectId);
  if (error) return error;

  const result = await withProjectTx(projectId, actor.id, {}, async (tx, project, me) => {
    const phase = schedulePhase(project, project.participants);
    if (phase === "voting") return { error: "日程が仮決定されたので、行ける日は変えられません" };
    if (phase === "decided") return { error: "日程が決まったので、行ける日は変えられません" };
    await tx.participant.update({ where: { id: me.id }, data: { availabilitySubmitted: false } });
    return { ok: true };
  });
  if (result.error) return result;

  refresh(projectId);
  return { ok: true };
}

// 幹事が日程を仮決定する（全員が提出したあとだけ）。幹事自身は ○ と答えたことにする
export async function proposeSchedule(projectId, startDate) {
  const { participant: actor, error } = await requireOwnerActor(projectId);
  if (error) return error;

  const result = await withProjectTx(projectId, actor.id, { ownerOnly: true }, async (tx, project, me) => {
    const phase = schedulePhase(project, project.participants);
    if (phase === "collecting") return { error: "まだ行ける日を提出していないメンバーがいます" };
    if (phase !== "choosing") return INVALID_INPUT;
    if (!isValidDate(startDate) || !fitsInRange(startDate, project)) return { error: "期間の中の日程を選んでください" };

    await resetAnswers(projectId, tx);
    await tx.project.update({ where: { id: projectId }, data: { tentativeStart: startDate } });
    await tx.participant.update({ where: { id: me.id }, data: { tentativeAnswer: "yes" } });
    // メンバーが幹事だけなら、そのまま確定する
    await confirmIfAllAgreed(projectId, tx);
    return { ok: true };
  });
  if (result.error) return result;

  refresh(projectId);
  return { ok: true };
}

// 仮決定の日程に ○（yes）・×（no）で答える。全員が ○ になったら自動で確定する
export async function answerTentative(projectId, answer) {
  const { participant: actor, error } = await requireParticipant(projectId);
  if (error) return error;
  if (!ANSWERS.some((a) => a.id === answer)) return INVALID_INPUT;

  const result = await withProjectTx(projectId, actor.id, {}, async (tx, project, me) => {
    if (schedulePhase(project, project.participants) !== "voting") {
      return { error: "仮決定の日程がありません。画面を読み込み直してください" };
    }
    await tx.participant.update({ where: { id: me.id }, data: { tentativeAnswer: answer } });
    const confirmed = await confirmIfAllAgreed(projectId, tx);
    return { ok: true, confirmed };
  });
  if (result.error) return result;

  refresh(projectId);
  return result;
}

// 幹事が仮決定を取り消して、日程を選び直す（行ける日の提出はそのまま）
export async function cancelTentative(projectId) {
  const { participant: actor, error } = await requireOwnerActor(projectId);
  if (error) return error;

  const result = await withProjectTx(projectId, actor.id, { ownerOnly: true }, async (tx) => {
    await resetAnswers(projectId, tx);
    await tx.project.update({ where: { id: projectId }, data: { tentativeStart: null } });
    return { ok: true };
  });
  if (result.error) return result;

  refresh(projectId);
  return { ok: true };
}

// 幹事が、確定した日程を取り消して選び直す（行ける日の提出はそのまま）
export async function reopenSchedule(projectId) {
  const { participant: actor, error } = await requireOwnerActor(projectId);
  if (error) return error;

  const result = await withProjectTx(projectId, actor.id, { ownerOnly: true }, async (tx, project) => {
    if (!project.days || !project.rangeStart || !project.rangeEnd) {
      return { error: `編集で「これから決める」を選び、${wordsOf(project).scheduleInputs}を入れてください` };
    }
    await resetAnswers(projectId, tx);
    await tx.project.update({
      where: { id: projectId },
      data: { startDate: "", endDate: "", tentativeStart: null },
    });
    return { ok: true };
  });
  if (result.error) return result;

  refresh(projectId);
  return { ok: true };
}
