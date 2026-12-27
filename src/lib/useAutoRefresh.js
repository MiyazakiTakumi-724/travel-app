"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

// 読み直してよいか。通信に失敗すると、Next.js はページごと開き直すので、入力した内容が消えてしまう。
// そのため、入力しているときと、電波がないときは読み直さない
export function canRefresh({ visible, online, paused, entering, elapsedMs }) {
  // focus と visibilitychange が続けて来ることがあるので、短い間に何度も読み直さない
  return visible && online && !paused && !entering && elapsedMs >= 3000;
}

// サーバーに届くか。navigator.onLine は、電波が弱くてつながらないときも true になるので、小さなファイルで確かめる
export async function isReachable(request = fetch) {
  try {
    await request("/favicon.ico", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5000) });
    return true;
  } catch {
    return false;
  }
}

// シートを開いているか、文字を入力しているか
const isEntering = () =>
  Boolean(document.querySelector('[role="dialog"]')) ||
  Boolean(document.activeElement?.matches('input:not([type="checkbox"]):not([type="radio"]), textarea, select'));

// ほかのメンバーが記録した支払いも再読み込みせずに見えるよう、サーバーのデータを読み直す。
// ・画面に戻ってきたとき（タブ切り替え・ホーム画面のアプリから戻ったとき）
// ・画面を開いている間は一定間隔で
// paused が true の間（保存中など）と、入力している間は読み直さない
export function useAutoRefresh({ intervalMs = 20000, paused = false } = {}) {
  const router = useRouter();
  const lastRefreshRef = useRef(0);
  const pausedRef = useRef(paused);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    let stopped = false;
    const refresh = async () => {
      const now = Date.now();
      const elapsedMs = now - lastRefreshRef.current;
      const isReady = () =>
        !stopped &&
        canRefresh({
          visible: document.visibilityState === "visible",
          online: navigator.onLine,
          paused: pausedRef.current,
          entering: isEntering(),
          elapsedMs,
        });
      if (!isReady()) return;
      lastRefreshRef.current = now;
      // 確かめている間に入力を始めることもあるので、読み直す直前にもう一度見る
      if ((await isReachable()) && isReady()) router.refresh();
    };

    const timer = setInterval(refresh, intervalMs);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [router, intervalMs]);
}
