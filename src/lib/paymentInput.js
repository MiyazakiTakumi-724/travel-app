import { INVALID_INPUT } from "./access";
import { isId } from "./ids";
import { isValidAmount, isWithinLength, LIMITS } from "./limits";
import { isWeight } from "./split";

const INVALID_AMOUNT = { error: "金額は1円〜1,000万円の整数で入力してください" };
const MEMO_TOO_LONG = { error: `支払い内容は${LIMITS.memo}文字以内で入力してください` };

// 人ごとの割合（"参加者のID:割合" の並び）を { ID: 割合 } にする。おかしなものがあれば null
function parseWeights(entries) {
  const weights = new Map();
  for (const entry of entries) {
    const [id, value, ...rest] = entry.toString().split(":");
    if (rest.length > 0 || !isId(id) || !/^[0-9]+$/.test(value ?? "") || !isWeight(Number(value)) || weights.has(id)) return null;
    weights.set(id, Number(value));
  }
  return Object.fromEntries(weights);
}

// 支払いの記録・編集フォームの内容をチェックして、保存する値にする（画面の先回りの表示でも使う）。
// 支払者や割合の人が、このプロジェクトのメンバーかどうかは、サーバーで別に確かめる
export function parsePaymentForm(formData) {
  // 支払者は1人だけ
  const payerIds = formData.getAll("payerId").map((id) => id.toString()).filter(Boolean);
  const memo = formData.get("memo")?.toString().trim() ?? "";
  const amount = Number(formData.get("amount"));
  const weights = parseWeights(formData.getAll("weight"));

  if (payerIds.length !== 1 || !weights) return INVALID_INPUT;
  if (!isValidAmount(amount)) return INVALID_AMOUNT;
  if (!isWithinLength(memo, LIMITS.memo)) return MEMO_TOO_LONG;
  return { data: { payerId: payerIds[0], memo, amount, alcohol: formData.get("alcohol") === "1", weights } };
}
