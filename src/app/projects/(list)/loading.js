import SiteHeader, { GuideLink } from "@/components/SiteHeader";
import Skeleton from "@/components/Skeleton";

// マイプロジェクトを読み込んでいる間に出す枠。並びと大きさは ProjectsList に合わせ、中身が出たときにずれないようにする。
// (list) と (detail) に分けているのは、詳細の画面を開いたときに、この一覧の枠が先に出ないようにするため
export default function Loading() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader logoHref="/projects">
        <GuideLink />
      </SiteHeader>
      <main className="mx-auto flex w-full max-w-280 flex-1 flex-col gap-8 px-5 pt-8 pb-24 sm:px-6 sm:pt-12">
        <p role="status" className="sr-only">読み込み中</p>
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="flex flex-col gap-1">
            <h1 className="heading text-[clamp(30px,4vw,38px)] leading-tight">マイプロジェクト</h1>
            <p className="text-sm text-ink-sub">参加しているプロジェクトの一覧です</p>
          </div>
          <Skeleton className="h-13 w-67" />
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-6">
          {[1, 2].map((key) => (
            <div key={key} className="flex flex-col drop-shadow-[0_12px_16px_rgb(21_128_196/0.12)]">
              <div className="ticket-top px-7 pt-6 pb-4.5">
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="mt-2 h-5 w-1/4" />
              </div>
              <div className="ticket-bottom px-7 pt-3.5 pb-5">
                <Skeleton className="h-5 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
