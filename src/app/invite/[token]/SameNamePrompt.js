import GuestCodeForm from "@/components/GuestCodeForm";
import { secondaryButtonClass, textButtonClass } from "@/components/ui";

// 同じ名前の人がもう参加しているときに、前に参加した本人か、別の人かを選んでもらう。
// 本人なら復帰用コードで戻ってもらい、同じ人が2人に増えないようにする
export default function SameNamePrompt({ name, isPending, onJoinAsOther, onRename }) {
  return (
    <div role="group" aria-labelledby="same-name" className="flex flex-col gap-4">
      <div>
        <p id="same-name" className="phrase font-bold">
          「<span className="wrap-break-word">{name}</span>」さんは、すでに参加しています
        </p>
        <p className="phrase mt-1 text-sm leading-relaxed text-ink-sub">
          前に参加した方は、復帰用コードを入れると、同じメンバーとして続けられます。
        </p>
      </div>
      <div>
        <GuestCodeForm />
        <p className="phrase mt-2 text-xs leading-relaxed text-ink-muted">
          コードが分からないときは、幹事に頼むと発行し直してもらえます。Googleで参加した方は、同じGoogleアカウントでログインしてください。
        </p>
      </div>
      <div className="flex flex-col gap-1 border-t-2 border-dashed border-line-soft pt-4">
        <button type="button" onClick={onJoinAsOther} disabled={isPending} className={`${secondaryButtonClass} min-h-12 text-[15px]`}>
          別の人なので、このまま参加する
        </button>
        {onRename && (
          <button type="button" onClick={onRename} disabled={isPending} className={`${textButtonClass} self-center hover:text-ink`}>
            名前を変える
          </button>
        )}
      </div>
    </div>
  );
}
