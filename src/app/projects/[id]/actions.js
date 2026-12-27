"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { isValidAmount, isWithinLength, LIMITS } from "@/lib/limits";
import { INVALID_INPUT, OWNER_ONLY } from "@/lib/access";
import { requireOwner, requireParticipant } from "@/lib/actor";
import { parseProjectForm } from "@/lib/projectInput";
import { parsePaymentForm } from "@/lib/paymentInput";
import { canEditPayment } from "@/lib/payments";
import { isNobodyPaying, isWeight } from "@/lib/split";
import { withProjectTx } from "@/lib/projectTx";
import { confirmIfAllAgreed, resetAnswers } from "@/lib/scheduleServer";
import { newInviteToken } from "@/lib/invite";
import { clearGuestCookie } from "@/lib/guestSession";
import { isId } from "@/lib/ids";
import { parseRestoredDate } from "@/lib/restore";

const NOBODY_PAYS = { error: "負担する人を1人以上選んでください" };
const PAYMENT_NOT_FOUND = { error: "この支払いはすでに削除されています。保存できませんでした" };
const PAYMENT_NOT_YOURS = { error: "この支払いを変更できるのは、記録した人と幹事だけです" };
const ALREADY_RECORDED = { error: "この支払いは、さきほどの送信で記録できていました。一覧で内容を確かめてください" };
const MEMBER_NOT_FOUND = { error: "メンバーが見つかりません" };

export async function editProject(projectId, formData) {
  const { participant: actor, error: actorError } = await requireOwner(projectId);
  if (actorError) return actorError;

  const { data, error } = parseProjectForm(formData);
  if (error) return { error };

  const txResult = await withProjectTx(projectId, actor.id, { ownerOnly: true }, async (tx, before) => {
    // 日程調整の条件が変わったら、仮決定と ○× をやり直す。期間が変わったら、行ける日の提出もやり直す
    const isFixedMode = data.rangeStart === undefined;
    if (isFixedMode && (before.rangeStart || before.rangeEnd)) {
      data.rangeStart = null;
      data.rangeEnd = null;
      data.tentativeStart = null;
      await resetAnswers(projectId, tx);
      await tx.participant.updateMany({ where: { projectId }, data: { availabilitySubmitted: false } });
      await tx.availableDay.deleteMany({ where: { participant: { projectId } } });
    } else {
      const rangeChanged =
        data.rangeStart !== undefined && (data.rangeStart !== before.rangeStart || data.rangeEnd !== before.rangeEnd);
      if (rangeChanged || data.days !== before.days || data.startDate) {
        data.tentativeStart = null;
        await resetAnswers(projectId, tx);
      }
      if (rangeChanged) {
        await tx.participant.updateMany({ where: { projectId }, data: { availabilitySubmitted: false } });
        await tx.availableDay.deleteMany({
          where: {
            participant: { projectId },
            OR: [{ date: { lt: data.rangeStart } }, { date: { gt: data.rangeEnd } }],
          },
        });
      }
    }

    await tx.project.update({ where: { id: projectId }, data });
    return { ok: true };
  });
  if (txResult.error) return txResult;

  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
  return { ok: true };
}

// 幹事がメンバーを外す。支払い記録が残っている人は、記録が消えたり精算額が変わったりしないよう外せない
export async function removeParticipant(projectId, participantId) {
  const { participant: actor, error: actorError } = await requireOwner(projectId);
  if (actorError === OWNER_ONLY) return { error: "メンバーを外せるのは幹事だけです" };
  if (actorError) return actorError;
  if (!isId(participantId)) return MEMBER_NOT_FOUND;

  let targetName = "";
  try {
    const txResult = await withProjectTx(projectId, actor.id, { ownerOnly: true }, async (tx) => {
      const participant = await tx.participant.findFirst({
        where: { id: participantId, projectId },
        include: { _count: { select: { payments: true } } },
      });
      if (!participant) return MEMBER_NOT_FOUND;
      targetName = participant.name;
      if (participant.isOwner) return { error: "幹事は外せません。本人が「幹事をやめる」を押すと外せるようになります" };
      if (participant._count.payments > 0) {
        return { error: `${participant.name}さんの支払い記録があるため外せません。先に支払いを編集するか削除してください` };
      }

      await tx.participant.delete({ where: { id: participant.id } });
      // 外した人以外が全員 ○ なら、仮決定の日程をそのまま確定する
      await confirmIfAllAgreed(projectId, tx);
      return { ok: true };
    });
    if (txResult.error) return txResult;
  } catch (error) {
    // 確認のあとに支払いが記録された場合は、DBの制約で削除が止まる
    if (error?.code === "P2003") {
      return { error: `${targetName}さんの支払い記録があるため外せません` };
    }
    throw error;
  }

  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
  return { ok: true };
}

// 幹事が、ほかのメンバーを幹事にする。幹事は、編集・削除・仮決定・メンバーを外す・コードの再発行ができる。
// 幹事が複数いれば、1人が復帰用コードをなくしても、ほかの幹事が発行し直せる
export async function makeOrganizer(projectId, participantId) {
  const { participant: actor, error: actorError } = await requireOwner(projectId);
  if (actorError) return actorError;

  const txResult = await withProjectTx(projectId, actor.id, { ownerOnly: true }, async (tx, project) => {
    const target = project.participants.find((p) => p.id === participantId && !p.retired);
    if (!target) return MEMBER_NOT_FOUND;
    await tx.participant.update({ where: { id: target.id }, data: { isOwner: true } });
    return { ok: true };
  });
  if (txResult.error) return txResult;

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

// メンバーを「お酒を飲まない」にする・戻す。「お酒代」にした支払いの割り勘から自動で外れる。
// 自分の分は自分で、ほかの人の分は幹事だけが変えられる
export async function setNoAlcohol(projectId, participantId, noAlcohol) {
  const { participant: actor, error: actorError } = await requireParticipant(projectId);
  if (actorError) return actorError;
  if (typeof noAlcohol !== "boolean") return INVALID_INPUT;

  const target = isId(participantId)
    ? await prisma.participant.findFirst({ where: { id: participantId, projectId, retired: false } })
    : null;
  if (!target) return MEMBER_NOT_FOUND;
  if (target.id !== actor.id && !actor.isOwner) return OWNER_ONLY;

  await prisma.participant.updateMany({ where: { id: target.id }, data: { noAlcohol } });
  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

// 自分が幹事をやめる（ほかに幹事がいるときだけ。幹事がいなくなるとプロジェクトを動かせなくなるため）
export async function stepDownOrganizer(projectId) {
  const { participant: actor, error: actorError } = await requireOwner(projectId);
  if (actorError) return actorError;

  const txResult = await withProjectTx(projectId, actor.id, { ownerOnly: true }, async (tx, project, me) => {
    if (!project.participants.some((p) => p.isOwner && !p.retired && p.id !== me.id)) {
      return { error: "ほかに幹事がいないため、やめられません。先にほかのメンバーを幹事にしてください" };
    }

    await tx.participant.update({ where: { id: me.id }, data: { isOwner: false } });
    return { ok: true };
  });
  if (txResult.error) return txResult;

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

// 自分でプロジェクトを抜ける。支払いの記録がある人は、精算の金額が変わらないよう抜けられない
export async function leaveProject(projectId) {
  const { participant: actor, isGuest, error: actorError } = await requireParticipant(projectId);
  if (actorError) return actorError;

  const paymentError = { error: "あなたの支払い記録があるため抜けられません。先に支払いを編集するか削除してください" };
  try {
    const txResult = await withProjectTx(projectId, actor.id, {}, async (tx, project, me) => {
      if ((await tx.payment.count({ where: { payerId: me.id } })) > 0) return paymentError;

      const others = project.participants.filter((p) => !p.retired && p.id !== me.id);
      if (others.length === 0) {
        return { error: "メンバーがあなただけなので抜けられません。使わなければ、プロジェクトを削除してください" };
      }
      if (me.isOwner && !others.some((p) => p.isOwner)) {
        return { error: "ほかに幹事がいないため抜けられません。先にほかのメンバーを幹事にしてください" };
      }

      await tx.participant.delete({ where: { id: me.id } });
      // 抜けた人以外が全員 ○ なら、仮決定の日程をそのまま確定する
      await confirmIfAllAgreed(projectId, tx);
      return { ok: true };
    });
    if (txResult.error) return txResult;
  } catch (error) {
    // 確認のあとに支払いが記録された場合は、DBの制約で削除が止まる
    if (error?.code === "P2003") return paymentError;
    throw error;
  }

  if (isGuest) await clearGuestCookie(projectId);

  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/projects");
  return { ok: true };
}

// 招待リンクを作り直す。前の招待リンクは使えなくなる（参加済みのメンバーはそのまま）
export async function resetInviteLink(projectId) {
  const { error: actorError } = await requireOwner(projectId);
  if (actorError) return actorError;

  await prisma.project.update({ where: { id: projectId }, data: { inviteToken: newInviteToken() } });
  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

// 送金額を100円単位にまるめるかを切り替える。全員の金額が変わるので、幹事だけができる
export async function setRoundTo100(projectId, roundTo100) {
  const { error: actorError } = await requireOwner(projectId);
  if (actorError) return actorError;
  if (typeof roundTo100 !== "boolean") return INVALID_INPUT;

  await prisma.project.update({ where: { id: projectId }, data: { roundTo100 } });
  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

export async function deleteProject(projectId) {
  const { isGuest, error: actorError } = await requireOwner(projectId);
  if (actorError) return actorError;

  await prisma.project.delete({ where: { id: projectId } });
  // ゲストとして使っていたなら、このブラウザのログイン状態も消す
  if (isGuest) await clearGuestCookie(projectId);

  revalidatePath("/projects");
  return { ok: true };
}

// 割り勘に入る人（退会済みの人も含む）
const loadSplitMembers = (projectId) => prisma.participant.findMany({ where: { projectId }, select: { id: true, noAlcohol: true } });

// 支払者と、割合を選んだ人が、このプロジェクトのメンバーかを確かめる。全員が「なし」の支払いも止める
async function checkPaymentPeople(projectId, data) {
  const participants = await loadSplitMembers(projectId);
  const ids = new Set(participants.map((p) => p.id));
  if (![data.payerId, ...Object.keys(data.weights)].every((id) => ids.has(id))) return INVALID_INPUT;
  if (isNobodyPaying(data, participants)) return NOBODY_PAYS;
  return null;
}

const isSamePayment = (saved, data) => {
  const ids = Object.keys(data.weights);
  return (
    ["payerId", "memo", "amount", "alcohol"].every((key) => saved[key] === data[key]) &&
    Object.keys(saved.weights).length === ids.length &&
    ids.every((id) => saved.weights[id] === data.weights[id])
  );
};

// 支払いを直せる人（記録した人か幹事）でなければエラーを返す
async function requirePaymentEditor(projectId, paymentId) {
  const actor = await requireParticipant(projectId);
  if (actor.error) return actor;
  if (!isId(paymentId)) return { error: INVALID_INPUT };

  const payment = await prisma.payment.findFirst({ where: { id: paymentId, projectId } });
  if (!payment) {
    // 消えた支払いが一覧に残らないように読み直す
    revalidatePath(`/projects/${projectId}`);
    return { error: PAYMENT_NOT_FOUND };
  }
  if (!canEditPayment(payment, actor.participant)) return { error: PAYMENT_NOT_YOURS };
  return actor;
}

// 支払いを記録する。メンバーなら誰でもできる（直したり消したりできるのは、記録した人と幹事だけ）。
// paymentId は画面側で決めたID。電波が悪いと、記録できたのに返事だけが届かず、同じ支払いが送り直されることがある。
// 同じIDがもうあれば、前の送信が届いていたということなので、二重には記録しない
export async function addPayment(projectId, formData, paymentId) {
  const { participant: actor, error: actorError } = await requireParticipant(projectId);
  if (actorError) return actorError;
  if (paymentId !== undefined && !isId(paymentId)) return INVALID_INPUT;

  const { data, error } = parsePaymentForm(formData);
  if (error) return { error };
  const peopleError = await checkPaymentPeople(projectId, data);
  if (peopleError) return peopleError;

  try {
    await prisma.payment.create({ data: { ...data, id: paymentId, createdById: actor.id, projectId } });
  } catch (error) {
    if (error?.code !== "P2002") throw error;
    revalidatePath(`/projects/${projectId}`);
    const saved = await prisma.payment.findFirst({ where: { id: paymentId, projectId } });
    // 送り直す前に内容を変えていたら、変わっていないことを知らせる
    return saved && isSamePayment(saved, data) ? { ok: true } : ALREADY_RECORDED;
  }

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

export async function editPayment(projectId, paymentId, formData) {
  const { error: actorError } = await requirePaymentEditor(projectId, paymentId);
  if (actorError) return actorError;

  const { data, error } = parsePaymentForm(formData);
  if (error) return { error };
  const peopleError = await checkPaymentPeople(projectId, data);
  if (peopleError) return peopleError;

  const { count } = await prisma.payment.updateMany({ where: { id: paymentId, projectId }, data });

  // 保存できなかったときも、消えた支払いが一覧に残らないように読み直す
  revalidatePath(`/projects/${projectId}`);
  if (count === 0) return PAYMENT_NOT_FOUND;
  return { ok: true };
}

// 支払いを、精算に入れない（差し入れなど）・入れる に切り替える。みんなの金額が変わるので、編集と同じ人だけができる
export async function setPaymentExcluded(projectId, paymentId, excluded) {
  const { error: actorError } = await requirePaymentEditor(projectId, paymentId);
  if (actorError) return actorError;
  if (typeof excluded !== "boolean") return INVALID_INPUT;

  const { count } = await prisma.payment.updateMany({ where: { id: paymentId, projectId }, data: { excluded } });

  revalidatePath(`/projects/${projectId}`);
  if (count === 0) return PAYMENT_NOT_FOUND;
  return { ok: true };
}

// 削除を「元に戻す」ときに、同じIDと作成日時のまま作り直す（一覧の並び順も元どおりになる）
export async function restorePayment(projectId, payment) {
  const { participant: actor, error: actorError } = await requireParticipant(projectId);
  if (actorError) return actorError;

  const amount = Number(payment?.amount);
  const memo = payment?.memo ?? "";
  const createdAt = parseRestoredDate(payment?.createdAt);
  const weights = payment?.weights ?? {};
  if (
    !isId(payment?.id) ||
    !isId(payment.payerId) ||
    typeof memo !== "string" ||
    !isValidAmount(amount) ||
    !isWithinLength(memo, LIMITS.memo) ||
    typeof weights !== "object" ||
    Array.isArray(weights) ||
    !Object.values(weights).every(isWeight) ||
    createdAt === null
  ) {
    return INVALID_INPUT;
  }
  const memberIds = new Set((await loadSplitMembers(projectId)).map((p) => p.id));
  if (!memberIds.has(payment.payerId)) return INVALID_INPUT;

  // 幹事は、ほかの人が記録した支払いも消せるので、記録した人も元に戻す（もう抜けていたら、なしにする）。
  // 幹事でない人が消せるのは、自分が記録した支払いだけ
  const originalCreator = memberIds.has(payment.createdById) ? payment.createdById : null;
  const createdById = actor.isOwner ? originalCreator : actor.id;

  const exists = await prisma.payment.findUnique({ where: { id: payment.id } });
  // すでにある（二重に押された）ときは、元に戻せている状態なので成功扱い
  if (exists) return { ok: true };

  await prisma.payment.create({
    data: {
      id: payment.id,
      payerId: payment.payerId,
      createdById,
      memo,
      amount,
      excluded: payment.excluded === true,
      alcohol: payment.alcohol === true,
      // 記録したあとに抜けた人の割合は、もう使わないので消す
      weights: Object.fromEntries(Object.entries(weights).filter(([id]) => memberIds.has(id))),
      createdAt,
      projectId,
    },
  });

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

export async function deletePayment(projectId, paymentId) {
  const { error: actorError } = await requirePaymentEditor(projectId, paymentId);
  // ほかの人が先に消していたときは、消えているので成功扱い
  if (actorError === PAYMENT_NOT_FOUND) return { ok: true };
  if (actorError) return actorError;

  await prisma.payment.deleteMany({
    where: { id: paymentId, projectId },
  });

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}
