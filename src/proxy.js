import { NextResponse } from "next/server";

// すべての画面に Content-Security-Policy（CSP）を付ける。
// もしどこかに悪意のあるスクリプトを埋め込まれても、リクエストごとに変わる番号（nonce）を知らなければ動かない。
// Next.js は、リクエストの CSP から番号を読み取り、自分のスクリプトに付ける（画面は毎回サーバーで描画する必要がある）
function contentSecurityPolicy(nonce) {
  const isDev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    // 'strict-dynamic'：番号の付いたスクリプトが読み込むスクリプトも許す。開発中の React は eval を使う
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' https://fonts.googleapis.com${isDev ? " 'unsafe-inline'" : ""}`,
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    // Googleでログインするボタンは、フォームの送信から Google へ移動する
    "form-action 'self' https://accounts.google.com",
    // ほかのサイトの枠（iframe）の中に表示させない（透明な枠を重ねてボタンを押させる攻撃を防ぐ）
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'none'",
  ].join("; ");
}

export function proxy(request) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce);
  const headers = new Headers(request.headers);
  // 自分で書いたスクリプト（src/app/layout.js のフォントの読み込み）にも付けられるように渡す
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // 画面だけに付ける（スクリプトや画像などのファイルと、画面の先読みには要らない）
  matcher: [
    {
      source: "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|webmanifest)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
