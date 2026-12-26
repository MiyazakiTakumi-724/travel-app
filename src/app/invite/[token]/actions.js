"use server";

import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { parseNickname } from "@/lib/limits";
import { hasSameName } from "@/lib/sameName";

const INVALID_INVITE = { error: "招待リンクが見つかりません。新しいリンクをもらってください" };

// 招待リンクの鍵から、Googleでログインした人をメンバーにする（すでにメンバーなら何もしない）。
// プロジェクトのIDを返す（招待リンクが古い・間違っているときは null）
async function ensureParticipant(db, projectId, userId, name) {
  const existing = await db.participant.findFirst({
    where: { projectId, userId },
  });

  if (!existing) {
    await db.participant.create({
      data: { projectId, userId, name },
    });
  }
}

// 同じ名前の人がもういるときは、前にゲストで参加した人かもしれないので、参加させる前に聞く（もう参加している本人には聞かない）
async function shouldAskSameName(projectId, userId, nickname) {
  const joined = await prisma.participant.findFirst({ where: { projectId, userId } });
  return !joined && (await hasSameName(projectId, nickname));
}

// confirmed は、同じ名前の人とは「別の人」だと答えたとき true
export async function joinProject(inviteToken, confirmed = false) {
  const session = await auth();
  if (!session?.user?.id) return { error: "ログインし直してください" };

  const { value: nickname, error: nicknameError } = parseNickname(session.user.nickname);
  if (nicknameError) return { error: "ニックネームを設定してください" };

  const project = await prisma.project.findUnique({ where: { inviteToken: String(inviteToken) } });
  if (!project) return INVALID_INVITE;
  if (confirmed !== true && (await shouldAskSameName(project.id, session.user.id, nickname))) return { sameName: nickname };

  try {
    await ensureParticipant(prisma, project.id, session.user.id, nickname);
  } catch (error) {
    // 同時に2回開いたときなどは、もう一方で参加できているので、そのまま進む
    if (error?.code !== "P2002") throw error;
  }
  redirect(`/projects/${project.id}`);
}

export async function setNicknameAndJoin(inviteToken, formData) {
  const session = await auth();
  if (!session?.user?.id) return { error: "ログインし直してください" };

  const { value: nickname, error } = parseNickname(formData.get("nickname"));
  if (error) return { error };

  const project = await prisma.project.findUnique({ where: { inviteToken: String(inviteToken) } });
  if (!project) return INVALID_INVITE;
  if (formData.get("confirmed") !== "1" && (await shouldAskSameName(project.id, session.user.id, nickname))) {
    return { sameName: nickname };
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: session.user.id },
        data: { nickname },
      });
      await ensureParticipant(tx, project.id, session.user.id, nickname);
    });
  } catch (err) {
    if (err?.code !== "P2002") throw err;
  }
  redirect(`/projects/${project.id}`);
}
