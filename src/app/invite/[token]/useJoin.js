"use client";
import { useState, useTransition } from "react";

// 招待リンクからの参加。action(confirmed) を呼び、失敗したらメッセージを、
// 同じ名前の人がもういたらその名前（sameName）を返す。参加できたときは、サーバーが次の画面へ移動させる。
// confirmed は、同じ名前の人とは「別の人」だと答えて、参加し直すとき true
export function useJoin(action) {
  const [error, setError] = useState("");
  const [sameName, setSameName] = useState("");
  const [isPending, startTransition] = useTransition();

  const join = ({ confirmed = false } = {}) => {
    setError("");
    startTransition(async () => {
      const result = await action(confirmed);
      if (!result) return;
      setSameName(result.sameName ?? "");
      setError(result.error ?? "");
    });
  };

  return { join, isPending, error, sameName, rename: () => setSameName("") };
}

// ニックネームを入れて参加するときの、サーバーに送る内容
export function joinForm(nickname, confirmed) {
  const formData = new FormData();
  formData.set("nickname", nickname);
  if (confirmed) formData.set("confirmed", "1");
  return formData;
}
