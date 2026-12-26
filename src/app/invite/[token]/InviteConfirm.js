"use client";
import Link from "next/link";
import { joinProject } from "./actions";
import { primaryButtonClass, textButtonClass } from "@/components/ui";
import InviteSummary from "./InviteSummary";
import SameNamePrompt from "./SameNamePrompt";
import { useJoin } from "./useJoin";

// Googleでログイン済みの人に、旅行の内容を見せてから明示的な操作で参加してもらう
export default function InviteConfirm({ inviteToken, projectTitle, details, nickname }) {
  const { join, isPending, error, sameName } = useJoin((confirmed) => joinProject(inviteToken, confirmed));

  return (
    <div className="w-full max-w-sm drop-shadow-[0_16px_24px_rgb(21_128_196/0.15)]">
      <div className="ticket-top px-7 pt-7 pb-6">
        <h1 className="wrap-break-word heading text-2xl leading-snug">「{projectTitle}」に参加</h1>
        <InviteSummary details={details} />
      </div>

      {sameName ? (
        <div className="ticket-bottom px-7 pt-6 pb-7">
          <SameNamePrompt name={sameName} isPending={isPending} onJoinAsOther={() => join({ confirmed: true })} />
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            join();
          }}
          className="ticket-bottom flex flex-col gap-4 px-7 pt-6 pb-7">
          <p className="phrase text-sm leading-relaxed text-ink-sub">
            「<b className="wrap-break-word text-ink">{nickname}</b>」として参加します。
          </p>
          {error && (
            <p role="alert" className="text-sm font-bold text-pay">
              {error}
            </p>
          )}
          <button type="submit" disabled={isPending} className={`${primaryButtonClass} min-h-13.5 text-base`}>
            参加する
          </button>
          <Link href="/projects" className={`${textButtonClass} self-center hover:text-ink`}>
            マイプロジェクトへ戻る
          </Link>
        </form>
      )}
    </div>
  );
}
