import { formatYen } from "@/lib/format";

// 幹事（canEdit）は、チェックで「精算に入れない」を切り替え、それ以外の部分をタップすると編集シートが開く。
// ほかの人には、内容だけを見せる
export default function PaymentRow({ payment, payerName, isUneven, canEdit, onEdit, onToggleExcluded }) {
  const { id: paymentId, memo, amount, excluded, alcohol } = payment;
  // 保存中の仮の行はまだIDが確定していないので操作できない
  const isPending = String(paymentId).startsWith("pending-");
  const title = memo || `${payerName}の支払い`;
  const notes = [memo && `${payerName}が支払い`, alcohol ? "お酒代" : isUneven && "詳細割り勘", excluded && "精算に入れない"].filter(Boolean);

  const content = (
    <>
      {/* 支払い内容が主、支払者が従。内容が空なら支払者を主にする */}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`wrap-break-word text-[17px] font-bold ${excluded ? "text-ink-muted line-through" : ""}`}>{title}</span>
        {notes.length > 0 && (
          <span className={`text-sm ${excluded ? "text-ink-muted" : "text-ink-sub"}`}>{notes.join("・")}</span>
        )}
      </span>
      <span className={`shrink-0 amount text-xl ${excluded ? "text-ink-muted line-through" : ""}`}>{formatYen(amount)}</span>
    </>
  );

  if (!canEdit) {
    return <li className={`flex items-center gap-3 px-4.5 py-4 sm:px-5.5 ${isPending ? "opacity-60" : ""}`}>{content}</li>;
  }

  return (
    <li className="flex items-center gap-1 px-2 sm:px-3">
      <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">
        <input
          type="checkbox"
          checked={Boolean(excluded)}
          disabled={isPending}
          onChange={() => onToggleExcluded(paymentId, !excluded)}
          aria-label={`「${title}」を精算に入れない`}
          className="size-5.5 cursor-pointer accent-primary"
        />
      </label>
      <button
        type="button"
        onClick={() => onEdit(payment)}
        disabled={isPending}
        aria-label={`「${title}」を編集`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-4 pr-2 pl-1 text-left transition-colors hover:bg-sky-ground/60 focus-visible:outline-2 focus-visible:outline-primary active:bg-sky-ground disabled:opacity-60">
        {content}
        <span aria-hidden="true" className="shrink-0 text-lg text-ink-faint">›</span>
      </button>
    </li>
  );
}
