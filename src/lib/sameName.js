import { prisma } from "./prisma";

// 空白・全角と半角・大文字と小文字の違いは、同じ名前とみなす
const normalizeName = (name) => name.normalize("NFKC").replace(/\s/g, "").toLowerCase();

// 参加しようとしている人と同じ名前のメンバーが、もういるか。
// 別のスマホやブラウザで開き直した人が、気づかずに2人目として参加するのを防ぐために使う。
// 名前は誰でも名乗れるので、同じ名前だからといって本人とはみなさない（本人かどうかは、復帰用コードで確かめる）
export async function hasSameName(projectId, name) {
  const members = await prisma.participant.findMany({ where: { projectId, retired: false }, select: { name: true } });
  return members.some((member) => normalizeName(member.name) === normalizeName(name));
}
