import { describe, expect, it } from "vitest";
import { parsePaymentForm } from "./paymentInput";

const form = (entries) => {
  const data = new FormData();
  for (const [key, value] of entries) data.append(key, value);
  return data;
};
const base = [["payerId", "p1"], ["memo", " ビール "], ["amount", "3000"]];

describe("parsePaymentForm", () => {
  it("割り方を変えていなければ、ふつうの支払いになる", () => {
    expect(parsePaymentForm(form(base))).toEqual({ data: { payerId: "p1", memo: "ビール", amount: 3000, alcohol: false, weights: {} } });
  });

  it("お酒代と、人ごとの割合を読む", () => {
    const { data } = parsePaymentForm(form([...base, ["alcohol", "1"], ["weight", "p2:200"], ["weight", "p3:0"]]));
    expect(data).toMatchObject({ alcohol: true, weights: { p2: 200, p3: 0 } });
  });

  it("おかしな割合・おかしなID・同じ人の2回の指定は受け付けない", () => {
    for (const weights of [["p2:-100"], ["p2:75"], ["p2:"], ["p2"], [":100"], ["p2 x:100"], ["p2:100", "p2:0"], ["p2:1e2x"]]) {
      expect(parsePaymentForm(form([...base, ...weights.map((w) => ["weight", w])])).error).toBe("入力内容を確認してください");
    }
  });

  it("金額・内容・支払者を確かめる", () => {
    expect(parsePaymentForm(form([["payerId", "p1"], ["amount", "0"]])).error).toContain("1円〜");
    expect(parsePaymentForm(form([["payerId", "p1"], ["amount", "1.5"]])).error).toContain("1円〜");
    expect(parsePaymentForm(form([["payerId", "p1"], ["amount", "1"], ["memo", "あ".repeat(31)]])).error).toContain("30文字以内");
    expect(parsePaymentForm(form([["amount", "1"]])).error).toBe("入力内容を確認してください");
  });
});
