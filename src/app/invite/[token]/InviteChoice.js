"use client";
import { useState } from "react";
import { joinAsGuest } from "@/app/guestActions";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { fieldLabelClass, secondaryButtonClass, textFieldClass } from "@/components/ui";
import { LIMITS } from "@/lib/limits";
import InviteSummary from "./InviteSummary";
import SameNamePrompt from "./SameNamePrompt";
import { joinForm, useJoin } from "./useJoin";

// ログインしていない人に、「Googleでログインして参加」と「ゲストとして参加」を選んでもらう
export default function InviteChoice({ inviteToken, projectTitle, details, signInAction }) {
  const [nickname, setNickname] = useState("");
  const { join, isPending, error, sameName, rename } = useJoin((confirmed) => joinAsGuest(inviteToken, joinForm(nickname, confirmed)));

  return (
    <div className="w-full max-w-sm drop-shadow-[0_16px_24px_rgb(21_128_196/0.15)]">
      <div className="ticket-top px-7 pt-7 pb-6">
        <h1 className="wrap-break-word heading text-2xl leading-snug">「{projectTitle}」に参加</h1>
        <InviteSummary details={details} />
      </div>

      {/* 「Googleで参加」と「ゲストで参加」を続けて並べ、どちらかを選んでもらう */}
      <div className="ticket-bottom flex flex-col gap-3 px-7 pt-6 pb-7">
        {sameName ? (
          <SameNamePrompt
            name={sameName}
            isPending={isPending}
            onJoinAsOther={() => join({ confirmed: true })}
            onRename={rename}
          />
        ) : (
          <>
            <GoogleSignInButton action={signInAction} label="Googleでログインして参加" />
            {/* Google のボタンとゲストの入力欄がひと続きに見えないよう、少し間を空ける */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                join();
              }}
              className="mt-3 flex flex-col gap-2.5">
              <label className="flex flex-col gap-1.5">
                <span className={fieldLabelClass}>ニックネーム</span>
                <input
                  type="text"
                  name="nickname"
                  required
                  maxLength={LIMITS.nickname}
                  className={textFieldClass}
                  value={nickname}
                  onChange={(event) => setNickname(event.target.value)}
                />
              </label>
              {error && (
                <p role="alert" className="text-sm font-bold text-pay">
                  {error}
                </p>
              )}
              <button type="submit" disabled={isPending} className={`${secondaryButtonClass} min-h-13 text-base`}>
                ゲストとして参加
              </button>
            </form>
            <p className="phrase text-xs leading-relaxed text-ink-muted">ゲストは、あとからGoogleアカウントに引き継げます。</p>
          </>
        )}
      </div>
    </div>
  );
}
