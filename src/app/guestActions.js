"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth, signIn } from "@/auth";
import { prisma } from "@/lib/prisma";
import { CLAIM_COOKIE_OPTIONS, claimCookieName } from "@/lib/guestCode";
import {
  clearGuestCookie,
  issueGuestCode,
  setGuestCookie,
  signInWithGuestCode,
  takeRateLimit,
  withUniqueGuestCode,
} from "@/lib/guestSession";
import { parseNickname } from "@/lib/limits";
import { requireParticipant } from "@/lib/actor";
import { isId } from "@/lib/ids";
import { hasSameName } from "@/lib/sameName";
import { parseProjectForm } from "@/lib/projectInput";
import { newInviteToken } from "@/lib/invite";

// 招待リンクから、ゲストとしてプロジェクトに参加する。成功したら、復帰用コードを見せる画面へ移動する。
// （Cookie を保存すると今の画面が描き直され、招待ページが参加済みの人をプロジェクトへ移してしまうため、
//   コードは戻り値ではなく、移動先の画面で Cookie から読んで見せる）
export async function joinAsGuest(inviteToken, formData) {
  const { value: nickname, error: nicknameError } = parseNickname(formData.get("nickname"));
  if (nicknameError) return { error: nicknameError };

  // プロジェクトIDではなく、招待リンクの鍵で探す（IDを知っているだけでは参加できない）
  const project = await prisma.project.findUnique({ where: { inviteToken: String(inviteToken) } });
  if (!project) return { error: "招待リンクが見つかりません。新しいリンクをもらってください" };

  // 同じ名前の人がもういるときは、前に参加した人かもしれないので、参加させる前に聞く
  if (formData.get("confirmed") !== "1" && (await hasSameName(project.id, nickname))) return { sameName: nickname };

  if (!(await takeRateLimit("guest-join"))) {
    return { error: "短い時間に参加が集中したため、しばらく参加できません。1時間ほど待ってからお試しください" };
  }

  const { code } = await withUniqueGuestCode((guestCodeHash) =>
    prisma.participant.create({ data: { projectId: project.id, name: nickname, guestCodeHash } })
  );
  await setGuestCookie(project.id, code);
  redirect(`/projects/${project.id}/welcome?joined=1`);
}

// ゲストのままプロジェクトを作る。作った人は幹事になる。成功したら、復帰用コードを見せる画面へ移動する
export async function createGuestProject(formData) {
  const { value: nickname, error: nicknameError } = parseNickname(formData.get("nickname"));
  if (nicknameError) return { error: nicknameError };

  const { data, error } = parseProjectForm(formData);
  if (error) return { error };

  // だれでも作れるので、同じ端末から短い時間にたくさん作れないようにする
  if (!(await takeRateLimit("guest-create"))) {
    return { error: "短い時間にたくさんのプロジェクトが作られたため、しばらく作れません。1時間ほど待ってからお試しください" };
  }

  const { code, result: project } = await withUniqueGuestCode((guestCodeHash) =>
    prisma.project.create({
      data: {
        ...data,
        inviteToken: newInviteToken(),
        participants: { create: [{ name: nickname, isOwner: true, guestCodeHash }] },
      },
      include: { participants: true },
    })
  );
  await setGuestCookie(project.id, code);
  redirect(`/projects/${project.id}/welcome?created=1`);
}

// トップページで復帰用コードを入力して、ゲストとしてプロジェクトに戻る
export async function enterGuestCode(formData) {
  const result = await signInWithGuestCode(formData.get("code"));
  if (result.error) return result;
  redirect(`/projects/${result.projectId}`);
}

// 復帰用コードを発行し直す（前のコードは使えなくなる）。ゲスト本人か、幹事だけができる
export async function reissueGuestCode(projectId, participantId) {
  const { participant: me, error } = await requireParticipant(projectId);
  if (error) return error;

  const target = isId(participantId) ? await prisma.participant.findFirst({ where: { id: participantId, projectId } }) : null;
  if (!target || target.userId || target.retired) return { error: "ゲストのメンバーが見つかりません" };
  const isSelf = target.id === me.id;
  if (!isSelf && !me.isOwner) return { error: "コードを発行し直せるのは、本人か幹事だけです" };

  const code = await issueGuestCode(target.id);
  // 自分のコードなら、このブラウザの Cookie も新しいコードにする
  if (isSelf) await setGuestCookie(projectId, code);
  revalidatePath(`/projects/${projectId}`);
  return { ok: true, code, name: target.name };
}

// このブラウザでの、そのプロジェクトのゲストとしてのログイン状態を消す（共用のパソコンなどで使ったとき）。
// もう一度開くには、復帰用コードか専用リンクが必要になる
export async function logoutGuest(projectId) {
  await clearGuestCookie(projectId);
  redirect("/");
}

// ゲストから Google アカウントに引き継ぐ。Googleでログインしたあと、引き継ぎのページに戻ってくる
export async function startGuestClaim(projectId) {
  const claimPath = `/projects/${projectId}/claim`;
  // 本人がこのボタンを押した印。引き継ぎのページは、この印があるときだけ引き継ぐ
  (await cookies()).set(claimCookieName(projectId), "1", CLAIM_COOKIE_OPTIONS);
  if ((await auth())?.user?.id) redirect(claimPath);
  await signIn("google", { redirectTo: claimPath });
}
