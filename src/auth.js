import { cache } from "react";
import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";

const nextAuth = NextAuth({
  adapter: PrismaAdapter(prisma),
  providers: [Google],
  callbacks: {
    async session({ session, user }) {
      session.user.id = user.id;
      session.user.nickname = user.nickname;
      return session;
    },
  },
});

export const { handlers, signIn, signOut } = nextAuth;

// 404 の画面（not-found.js）は、どの画面を開いても一緒に描画されて、画面と同じくログイン情報を読む。
// 1回の描画の間は結果を使い回し、DB を2度読まないようにする。サーバーアクションの中では使い回さず、毎回読む
export const auth = cache(() => nextAuth.auth());
