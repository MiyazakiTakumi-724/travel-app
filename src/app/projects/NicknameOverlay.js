"use client";

import { useState, useTransition } from "react";
import { setNickname } from "./actions";
import Modal, { ModalActions } from "@/components/Modal";
import { textFieldClass } from "@/components/ui";
import { LIMITS } from "@/lib/limits";
import { runServerAction } from "@/lib/runServerAction";

export default function NicknameOverlay() {
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  const submit = (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setError("");
    startTransition(async () => {
      const result = await runServerAction(() => setNickname(formData));
      if (result.error) setError(result.error);
    });
  };

  return (
    <Modal title="ニックネームを設定してください" description="ほかのメンバーに表示される名前です。">
      <form onSubmit={submit} className="flex flex-col gap-5">
        <input
          type="text"
          name="nickname"
          required
          maxLength={LIMITS.nickname}
          aria-label="ニックネーム"
          className={textFieldClass}
          placeholder="例：たろう"
        />
        {error && (
          <p role="alert" className="rounded-lg bg-[#FCECE8] px-4 py-3 text-sm font-bold text-pay">
            {error}
          </p>
        )}
        <ModalActions submitLabel="決定する" disabled={isPending} />
      </form>
    </Modal>
  );
}
