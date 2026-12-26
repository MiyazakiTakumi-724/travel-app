import { cookies, headers } from "next/headers";
import { prisma } from "./prisma";
import { keyedHash } from "./secretHash";
import {
  generateGuestCode,
  GUEST_COOKIE_OPTIONS,
  guestCookieName,
  hashGuestCode,
  legacyHashGuestCode,
  normalizeGuestCode,
} from "./guestCode";

// 回数の制限。同じ端末（IPアドレス）から、決まった時間のあいだに何回までできるか
const RATE_LIMITS = {
  // 復帰用コードの入力ミス：15分に10回まで
  "guest-code": { windowMs: 15 * 60 * 1000, max: 10 },
  // ゲストでのプロジェクト作成：1時間に10件まで
  "guest-create": { windowMs: 60 * 60 * 1000, max: 10 },
  // ゲストとしての招待参加：1時間に20回まで
  "guest-join": { windowMs: 60 * 60 * 1000, max: 20 },
};
// 記録はいちばん長い制限の時間だけ残し、それより古いものは消す
const KEEP_RECORDS_MS = Math.max(...Object.values(RATE_LIMITS).map((limit) => limit.windowMs));

// IPアドレスはそのまま保存せず、サーバーの鍵を使ったハッシュにして回数を数える
async function rateLimitKey(kind) {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for") ?? "";
  const ip =
    h.get("x-vercel-forwarded-for")?.trim() ||
    h.get("x-real-ip")?.trim() ||
    forwarded.split(",")[0].trim() ||
    "unknown";
  return keyedHash("rate-limit", `${kind}:${ip}`);
}

// 1回分を使う。制限を超えていれば null、使えたら記録のID（releaseRateLimit で取り消せる）を返す。
// 数えてから記録すると、同時に送られたときに全部が「まだ0回」と数えて通ってしまう。
// 先に記録してから数えれば、先に記録を済ませた分が必ず数に入るので、同時でも上限を超えて通ることはない
export async function takeRateLimit(kind) {
  const { windowMs, max } = RATE_LIMITS[kind];
  const key = await rateLimitKey(kind);
  const { id } = await prisma.guestCodeAttempt.create({ data: { key } });
  const since = new Date(Date.now() - windowMs);
  if ((await prisma.guestCodeAttempt.count({ where: { key, createdAt: { gte: since } } })) > max) {
    // 断った分は残さない（待っているあいだに試しても、待ち時間が延びないように）
    await releaseRateLimit(id);
    return null;
  }
  // 古い記録はついでに消す
  await prisma.guestCodeAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_RECORDS_MS) } } });
  return id;
}

// 使った1回分を取り消す
export async function releaseRateLimit(id) {
  await prisma.guestCodeAttempt.deleteMany({ where: { id } });
}

// 50ビットの復帰用コードを作って処理を実行する。万が一ハッシュが衝突したら作り直す
export async function withUniqueGuestCode(run) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateGuestCode();
    const guestCodeHash = hashGuestCode(normalizeGuestCode(code));
    try {
      const result = await run(guestCodeHash);
      return { code, result };
    } catch (error) {
      if (error?.code !== "P2002") throw error;
    }
  }
  throw new Error("復帰用コードを発行できませんでした");
}

// 参加者に新しい復帰用コードを発行し、ハッシュを保存してコードを返す（前のコードは使えなくなる）
export async function issueGuestCode(participantId) {
  const { code } = await withUniqueGuestCode((guestCodeHash) =>
    prisma.participant.update({ where: { id: participantId }, data: { guestCodeHash } })
  );
  return code;
}

// 復帰用コード（そろえた形）から参加者を探す。
// 以前の形式（鍵なしのハッシュ）で保存されていたら、見つけたときに新しい形式へ置き換える
export async function findParticipantByGuestCode(normalized) {
  if (!normalized) return null;
  const hash = hashGuestCode(normalized);
  const participant = await prisma.participant.findUnique({ where: { guestCodeHash: hash } });
  if (participant) return participant.retired ? null : participant;

  const legacy = await prisma.participant.findUnique({ where: { guestCodeHash: legacyHashGuestCode(normalized) } });
  if (!legacy || legacy.retired) return null;
  return prisma.participant.update({ where: { id: legacy.id }, data: { guestCodeHash: hash } });
}

// このブラウザに、そのプロジェクトのゲストとしてのログイン状態を保存する
export async function setGuestCookie(projectId, code) {
  (await cookies()).set(guestCookieName(projectId), normalizeGuestCode(code), GUEST_COOKIE_OPTIONS);
}

export async function clearGuestCookie(projectId) {
  (await cookies()).delete(guestCookieName(projectId));
}

// このブラウザにある、ゲストのログイン状態をすべて消す（ログアウト・アカウント削除のとき）
export async function clearAllGuestCookies() {
  const jar = await cookies();
  for (const cookie of jar.getAll()) {
    if (cookie.name.startsWith(guestCookieName(""))) jar.delete(cookie.name);
  }
}

// このブラウザでゲストとして参加しているプロジェクト（トップページなどから開けるようにする）。
// Cookie に入っている復帰用コードをまとめて確かめ、使えるものだけを返す（新しく作った順）
export async function listBrowserGuestProjects({ exceptProjectIds = [] } = {}) {
  const prefix = guestCookieName("");
  const candidates = [];
  for (const cookie of (await cookies()).getAll()) {
    if (!cookie.name.startsWith(prefix) || candidates.length >= 20) continue;
    const projectId = cookie.name.slice(prefix.length);
    if (exceptProjectIds.includes(projectId)) continue;
    const code = normalizeGuestCode(cookie.value);
    if (!code) continue;
    candidates.push({ projectId, hash: hashGuestCode(code), legacyHash: legacyHashGuestCode(code) });
  }
  if (candidates.length === 0) return [];

  const byProject = new Map();
  const participants = await prisma.participant.findMany({
    where: { guestCodeHash: { in: candidates.map((c) => c.hash) }, retired: false },
    select: { id: true, projectId: true, name: true, guestCodeHash: true },
  });
  for (const p of participants) {
    if (candidates.some((c) => c.projectId === p.projectId && c.hash === p.guestCodeHash)) {
      byProject.set(p.projectId, p);
    }
  }

  const unresolved = candidates.filter((c) => !byProject.has(c.projectId));
  if (unresolved.length > 0) {
    const legacies = await prisma.participant.findMany({
      where: { guestCodeHash: { in: unresolved.map((c) => c.legacyHash) }, retired: false },
      select: { id: true, projectId: true, name: true, guestCodeHash: true },
    });
    for (const p of legacies) {
      const match = unresolved.find((c) => c.projectId === p.projectId && c.legacyHash === p.guestCodeHash);
      if (!match) continue;
      await prisma.participant.update({ where: { id: p.id }, data: { guestCodeHash: match.hash } });
      byProject.set(p.projectId, p);
    }
  }

  if (byProject.size === 0) return [];

  const projects = await prisma.project.findMany({
    where: { id: { in: [...byProject.keys()] } },
    select: { id: true, kind: true, title: true, destination: true, startDate: true, endDate: true, days: true, tentativeStart: true },
    orderBy: { createdAt: "desc" },
  });
  return projects.map((project) => ({ ...project, nickname: byProject.get(project.id).name }));
}

// 復帰用コードを確かめる。正しければプロジェクトのIDと、Cookie に入れる値を返す（Cookie はまだ保存しない）
export async function verifyGuestCode(rawCode) {
  const attemptId = await takeRateLimit("guest-code");
  if (!attemptId) {
    return { error: "コードの入力を何度も間違えたため、しばらく受け付けられません。15分ほど待ってからお試しください" };
  }

  const code = normalizeGuestCode(rawCode);
  const participant = await findParticipantByGuestCode(code);
  if (!participant) return { error: "コードが見つかりません。入力した文字を確かめてください" };

  // 制限するのは入力ミスだけ。正しいコードは回数に入れない
  await releaseRateLimit(attemptId);
  return { ok: true, projectId: participant.projectId, code };
}

// 復帰用コードでゲストとしてログインする（Server Action 用。Cookie も保存する）
export async function signInWithGuestCode(rawCode) {
  const result = await verifyGuestCode(rawCode);
  if (result.ok) await setGuestCookie(result.projectId, result.code);
  return result;
}

// ゲストとして参加していた分を、Googleでログインしたアカウントに引き継ぐ。
// 支払い・行ける日・回答などはそのままで、参加者に Google のユーザーを結びつけ、復帰用コードを消す。
// 結果は "done"（引き継いだ）・"conflict"（そのアカウントで、すでに参加している）・"none"（ゲストではない）
export async function claimGuestParticipant({ projectId, userId, code }) {
  const normalized = normalizeGuestCode(code);
  if (!normalized) return "none";
  const hash = hashGuestCode(normalized);
  const legacyHash = legacyHashGuestCode(normalized);

  try {
    return await prisma.$transaction(async (tx) => {
      const guest =
        (await tx.participant.findUnique({ where: { guestCodeHash: hash } })) ??
        (await tx.participant.findUnique({ where: { guestCodeHash: legacyHash } }));
      if (!guest || guest.retired || guest.projectId !== projectId || guest.userId) return "none";

      // 同じ Google アカウントで、すでにこのプロジェクトに参加していたら、2人をひとつにはまとめられない
      const already = await tx.participant.findFirst({ where: { projectId, userId } });
      if (already) return "conflict";

      const updated = await tx.participant.updateMany({
        where: { id: guest.id, userId: null, retired: false },
        data: { userId, guestCodeHash: null },
      });
      if (updated.count === 0) return "none";

      // まだニックネームを決めていなければ、ゲストのときのニックネームを使う
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user?.nickname) await tx.user.update({ where: { id: userId }, data: { nickname: guest.name } });
      return "done";
    });
  } catch (error) {
    if (error?.code === "P2002") return "conflict";
    throw error;
  }
}
