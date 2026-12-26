import Skeleton from "@/components/Skeleton";

// プロジェクトの詳細を読み込んでいる間に出す枠。並びと大きさは PaymentsClient に合わせ、中身が出たときにずれないようにする。
// (detail) に入れているのは、復帰用コードの画面（welcome）では出さないため
export default function Loading() {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="mx-auto flex w-full max-w-280 items-center px-2.5 pt-2 sm:px-6 sm:pt-4">
        <span className="flex min-h-11 items-center px-2.5">
          <Skeleton className="h-5 w-14" />
        </span>
      </div>
      <main className="mx-auto flex w-full max-w-280 flex-1 flex-col gap-6 px-5 pt-2 pb-12 sm:gap-8 sm:px-6 sm:pt-6">
        <p role="status" className="sr-only">読み込み中</p>
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-9 w-3/5 max-w-80 sm:h-12" />
          <Skeleton className="h-5 w-2/5 max-w-56" />
        </div>
        <Skeleton className="h-13 w-121 max-lg:hidden" />
        <div className="flex w-full max-w-2xl flex-col gap-3.5">
          <Skeleton className="h-7 w-28" />
          <div className="divide-y divide-sky-ground rounded-xl bg-paper">
            {[1, 2, 3, 4].map((key) => (
              <div key={key} className="flex items-center justify-between gap-4 px-4.5 py-4">
                <Skeleton className="h-9 w-2/5" />
                <Skeleton className="h-6 w-16" />
              </div>
            ))}
          </div>
        </div>
      </main>
      {/* スマホの画面下のタブが入る場所 */}
      <div className="sticky bottom-0 border-t border-line-soft bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="h-14" />
      </div>
    </div>
  );
}
