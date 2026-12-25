import { AsyncLocalStorage } from "node:async_hooks";
import { vi } from "vitest";
import { prisma } from "@/lib/prisma";

// 本物のDBを使うテストの道具。ログイン・Cookie・画面の移動だけを偽物にする（DB は本物）。
// 何人かが同時に操作するテストを書けるよう、「だれの操作か」を処理ごとに持つ
const current = new AsyncLocalStorage();

vi.mock("@/auth", () => ({
  auth: async () => {
    const { user } = current.getStore();
    return user ? { user: { id: user, nickname: user } } : null;
  },
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { path });
  },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-real-ip": current.getStore().ip }),
  cookies: async () => {
    const { jar } = current.getStore();
    return {
      get: (name) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      set: (name, value) => jar.set(name, value),
      delete: (name) => jar.delete(name),
    };
  },
}));

// その人として実行する。as({ user: "u1" }, () => leaveProject(id))
export function as({ user = null, ip = "203.0.113.1", jar = new Map() }, run) {
  return current.run({ user, ip, jar }, run);
}

export function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.append(key, value);
  return data;
}

// テスト専用のDBを空にする（接続先が本番や開発用でないことは databaseUrl.mjs で確かめている）
export async function resetDatabase() {
  await prisma.$executeRaw`TRUNCATE "User", "Project", "GuestCodeAttempt" CASCADE`;
}

// 日程調整中のプロジェクトを作る。people は { id: 参加者のデータ }（id と同じ名前のユーザーも作る）
export async function createTrip(people, fields = {}) {
  const ids = Object.keys(people);
  await prisma.user.createMany({ data: ids.map((id) => ({ id })), skipDuplicates: true });
  return prisma.project.create({
    data: {
      inviteToken: crypto.randomUUID(),
      title: "沖縄旅行",
      destination: "",
      days: 1,
      rangeStart: "2027-01-01",
      rangeEnd: "2027-01-10",
      ...fields,
      participants: { create: ids.map((id) => ({ name: id, userId: id, availabilitySubmitted: true, ...people[id] })) },
    },
  });
}

export const loadTrip = (id) => prisma.project.findUnique({ where: { id }, include: { participants: true } });
