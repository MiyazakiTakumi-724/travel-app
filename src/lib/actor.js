import { cookies } from "next/headers";
import { auth } from "@/auth";
import { prisma } from "./prisma";
import { guestCookieName, normalizeGuestCode } from "./guestCode";
import { findParticipantByGuestCode } from "./guestSession";
import { LOGIN_REQUIRED, NOT_MEMBER, OWNER_ONLY } from "./access";
import { isId } from "./ids";

// このプロジェクトで操作しているのは誰か（参加者）を調べる。
// Googleでログインしていればその人の参加者、していなければゲストの Cookie（復帰用コード）から探す。
// guestEnded は、このブラウザに復帰用コードが残っているのに、もう使えないこと
// （プロジェクトが削除された・メンバーから外された・コードが発行し直されたなど）
export async function getActor(projectId) {
  const session = await auth();
  // ID の形をしていなければ、DB を検索せずに「参加者ではない」とする
  if (!isId(projectId)) return { participant: null, session, isGuest: false, guestEnded: false };

  if (session?.user?.id) {
    const participant = await prisma.participant.findFirst({ where: { projectId, userId: session.user.id } });
    if (participant && !participant.retired) return { participant, session, isGuest: false };
  }

  const code = normalizeGuestCode((await cookies()).get(guestCookieName(projectId))?.value);
  const participant = await findParticipantByGuestCode(code);
  if (participant?.projectId === projectId && !participant.retired) return { participant, session, isGuest: true };

  return { participant: null, session, isGuest: false, guestEnded: Boolean(code) };
}

// 参加者でなければエラーを返す（Server Action 用）
export async function requireParticipant(projectId) {
  const actor = await getActor(projectId);
  if (actor.participant) return actor;
  return { error: actor.session?.user?.id ? NOT_MEMBER : LOGIN_REQUIRED };
}

// 幹事でなければエラーを返す（Server Action 用）
export async function requireOwner(projectId) {
  const actor = await requireParticipant(projectId);
  if (actor.error) return actor;
  if (!actor.participant.isOwner) return { error: OWNER_ONLY };
  return actor;
}
