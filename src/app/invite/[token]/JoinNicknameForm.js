"use client";
import { useState } from "react";
import { setNicknameAndJoin } from "./actions";
import { primaryButtonClass, textFieldClass } from "@/components/ui";
import { LIMITS } from "@/lib/limits";
import InviteSummary from "./InviteSummary";
import SameNamePrompt from "./SameNamePrompt";
import { joinForm, useJoin } from "./useJoin";

export default function JoinNicknameForm({ inviteToken, projectTitle, details }) {
  const [nickname, setNickname] = useState("");
  const { join, isPending, error, sameName, rename } = useJoin((confirmed) => setNicknameAndJoin(inviteToken, joinForm(nickname, confirmed)));

  return (
    <div className="w-full max-w-sm drop-shadow-[0_16px_24px_rgb(21_128_196/0.15)]">
      <div className="ticket-top px-7 pt-7 pb-6">
        <h1 className="wrap-break-word heading text-2xl leading-snug">「{projectTitle}」に参加</h1>
        <InviteSummary details={details} />
        {!sameName && (
          <p className="phrase mt-2 text-sm leading-relaxed text-ink-sub">
            ほかのメンバーに表示されるニックネームを決めてください。
          </p>
        )}
      </div>

      {sameName ? (
        <div className="ticket-bottom px-7 pt-6 pb-7">
          <SameNamePrompt
            name={sameName}
            isPending={isPending}
            onJoinAsOther={() => join({ confirmed: true })}
            onRename={rename}
          />
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            join();
          }}
          className="ticket-bottom flex flex-col gap-4 px-7 pt-6 pb-7">
          <input
            type="text"
            name="nickname"
            required
            maxLength={LIMITS.nickname}
            aria-label="ニックネーム"
            autoFocus
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            className={textFieldClass}
            placeholder="例：たろう"
          />
          {error && (
            <p role="alert" className="text-sm font-bold text-pay">
              {error}
            </p>
          )}
          <button type="submit" disabled={isPending} className={`${primaryButtonClass} min-h-13.5 text-base`}>
            参加する
          </button>
        </form>
      )}
    </div>
  );
}
