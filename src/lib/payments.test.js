import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyPaymentChange, createPaymentId, filterPayments, sortFailedInputs } from "./payments";
import { isId } from "./ids";
import { canRefresh, isReachable } from "./useAutoRefresh";
import { formatPeriod, formatSignedYen, formatTripPeriod, formatYen } from "./format";

describe("applyPaymentChange", () => {
  const payments = [
    { id: "a", amount: 100, createdAt: "2026-01-01T00:00:00Z" },
    { id: "b", amount: 200, createdAt: "2026-01-02T00:00:00Z" },
    { id: "c", amount: 300, createdAt: "2026-01-03T00:00:00Z" },
  ];

  it("add は末尾に足す", () => {
    const result = applyPaymentChange(payments, { type: "add", payments: [{ id: "d" }] });
    expect(result.map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("edit は対象だけ書き換える", () => {
    const result = applyPaymentChange(payments, { type: "edit", id: "b", changes: { amount: 999 } });
    expect(result.map((p) => p.amount)).toEqual([100, 999, 300]);
  });

  it("delete は対象を消す", () => {
    const result = applyPaymentChange(payments, { type: "delete", id: "b" });
    expect(result.map((p) => p.id)).toEqual(["a", "c"]);
  });

  it("restore は作成日時の位置に戻す", () => {
    const deleted = applyPaymentChange(payments, { type: "delete", id: "b" });
    const result = applyPaymentChange(deleted, { type: "restore", payment: payments[1] });
    expect(result.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("元の配列は書き換えない", () => {
    applyPaymentChange(payments, { type: "delete", id: "a" });
    expect(payments).toHaveLength(3);
  });
});

describe("createPaymentId", () => {
  it("サーバーのIDのチェックを通る、毎回違うIDを作る", () => {
    const ids = Array.from({ length: 100 }, createPaymentId);
    expect(ids.every(isId)).toBe(true);
    expect(new Set(ids).size).toBe(100);
  });
});

describe("sortFailedInputs（保存できなかった入力）", () => {
  const add = { kind: "add", id: "new1" };
  const edit = { kind: "edit", id: "a" };

  it("記録も編集も、入力し直せるように返す", () => {
    expect(sortFailedInputs([add, edit], [{ id: "a" }])).toEqual({ retry: add, settled: undefined });
    expect(sortFailedInputs([edit], [{ id: "a" }])).toEqual({ retry: edit, settled: undefined });
    expect(sortFailedInputs([], [{ id: "a" }])).toEqual({ retry: undefined, settled: undefined });
  });

  it("実は記録できていた支払いと、もう削除されている支払いの編集は、開き直さない", () => {
    expect(sortFailedInputs([add], [{ id: "a" }, { id: "new1" }])).toEqual({ retry: undefined, settled: add });
    expect(sortFailedInputs([edit], [])).toEqual({ retry: undefined, settled: edit });
  });
});

describe("canRefresh（自動の読み直し）", () => {
  const ready = { visible: true, online: true, paused: false, entering: false, elapsedMs: 20000 };

  it("画面を見ていて、何もしていないときだけ読み直す", () => {
    expect(canRefresh(ready)).toBe(true);
    // 入力中・電波がないときに読み直すと、失敗したときにページごと開き直され、入力した内容が消える
    for (const change of [{ visible: false }, { online: false }, { paused: true }, { entering: true }, { elapsedMs: 1000 }]) {
      expect(canRefresh({ ...ready, ...change })).toBe(false);
    }
  });

  it("読み直す前に、サーバーに届くかを小さなファイルで確かめる", async () => {
    const calls = [];
    expect(await isReachable(async (...args) => calls.push(args))).toBe(true);
    // 前に受け取ったものを使うと、つながっていなくても届いたことになってしまう
    expect(calls).toEqual([["/favicon.ico", expect.objectContaining({ method: "HEAD", cache: "no-store" })]]);
    expect(await isReachable(async () => { throw new TypeError("Failed to fetch"); })).toBe(false);
  });
});

describe("format", () => {
  it("金額を円表記にする", () => {
    expect(formatYen(1234567)).toBe("¥1,234,567");
    expect(formatSignedYen(500)).toBe("+¥500");
    expect(formatSignedYen(-500)).toBe("-¥500");
    expect(formatSignedYen(0)).toBe("¥0");
  });

  // 「今年」で表示が変わるので、日付を 2026年11月19日 に固定する
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-19T12:00:00+09:00"));
  });
  afterEach(() => vi.useRealTimers());

  it("期間を「12/29(火)〜12/30(水)」の形で表示し、今年でなければ年を付ける", () => {
    expect(formatPeriod("2026-12-29", "2026-12-30")).toBe("12/29(火)〜12/30(水)");
    expect(formatPeriod("2026-12-30", "2027-01-02")).toBe("12/30(水)〜2027/1/2(土)");
    expect(formatPeriod("2027-01-02", "2027-01-03")).toBe("2027/1/2(土)〜1/3(日)");
    expect(formatPeriod("2026-12-29", "")).toBe("12/29(火)〜未定");
    expect(formatPeriod("", "")).toBe("日程未定");
  });

  it("日程調整中のプロジェクトは日数を添える", () => {
    expect(formatTripPeriod({ startDate: "2026-12-29", endDate: "2026-12-30", days: 2 })).toBe("12/29(火)〜12/30(水)");
    expect(formatTripPeriod({ startDate: "", endDate: "", days: 3 })).toBe("日程調整中（2泊3日）");
    expect(formatTripPeriod({ startDate: "", endDate: "", days: null })).toBe("日程未定");
    expect(formatTripPeriod({ startDate: "", endDate: "", days: 3, tentativeStart: "2026-11-14" })).toBe("仮決定 11/14(土)〜11/16(月)");
  });
});

describe("filterPayments", () => {
  const payments = [
    { id: "a", payerId: "p1" },
    { id: "b", payerId: "p2" },
    { id: "c", payerId: "p1" },
  ];
  const ids = (list) => list.map((p) => p.id);

  it("条件がなければ全部", () => {
    expect(ids(filterPayments(payments))).toEqual(["a", "b", "c"]);
  });

  it("支払った人で絞り込める（複数人も選べる）", () => {
    expect(ids(filterPayments(payments, { payerIds: ["p1"] }))).toEqual(["a", "c"]);
    expect(ids(filterPayments(payments, { payerIds: ["p1", "p2"] }))).toEqual(["a", "b", "c"]);
    expect(ids(filterPayments(payments, { payerIds: ["p3"] }))).toEqual([]);
    expect(ids(filterPayments(payments, { payerIds: [] }))).toEqual(["a", "b", "c"]);
  });

  it("精算に入れない支払いを隠せる", () => {
    const list = [...payments, { id: "d", payerId: "p1", excluded: true }];
    expect(ids(filterPayments(list))).toEqual(["a", "b", "c", "d"]);
    expect(ids(filterPayments(list, { hideExcluded: true }))).toEqual(["a", "b", "c"]);
    expect(ids(filterPayments(list, { payerIds: ["p1"], hideExcluded: true }))).toEqual(["a", "c"]);
  });
});
