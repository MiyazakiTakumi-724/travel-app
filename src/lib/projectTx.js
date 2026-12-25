import { prisma } from "./prisma";
import { NOT_MEMBER, OWNER_ONLY } from "./access";

// 同じプロジェクトを変える処理を、1つずつ順番に実行するためのトランザクション。
// トランザクションの中で読み直すだけでは、同時に動いている別の処理の変更はまだ見えず、
// 「全員 ○ なのに確定しない」「幹事が0人になる」といったことが起きる。
// 先にプロジェクトの行をロックして、前の処理が終わるのを待ってから読む

// 最新の状態を読み直し、操作している人が今もメンバー（ownerOnly なら幹事）であることを確かめてから fn を実行する
export async function withProjectTx(projectId, participantId, { ownerOnly = false } = {}, fn) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${projectId} FOR UPDATE`;
    const project = await tx.project.findUnique({ where: { id: projectId }, include: { participants: true } });
    const me = project?.participants.find((p) => p.id === participantId && !p.retired);
    if (!me) return NOT_MEMBER;
    if (ownerOnly && !me.isOwner) return OWNER_ONLY;
    return fn(tx, project, me);
  });
}

// その人が参加しているプロジェクトを、まとめてロックする（アカウントの削除用）。
// 2人が同時に削除しても待ち合いにならないよう、いつも同じ順番（IDの順）でロックする
export async function lockProjectsOfUser(tx, userId) {
  await tx.$queryRaw`
    SELECT "id" FROM "Project"
    WHERE "id" IN (SELECT "projectId" FROM "Participant" WHERE "userId" = ${userId})
    ORDER BY "id" FOR UPDATE`;
}
