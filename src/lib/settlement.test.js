import { describe, expect, it } from "vitest";
import { buildDisplayNames, calculateSettlements, summarizeSettlement } from "./settlement";
import { weightsOf } from "./split";

const people = (...names) => names.map((name, index) => ({ id: `p${index + 1}`, name }));
const pay = (payerId, amount) => ({ payerId, amount });
const sum = (map) => [...map.values()].reduce((a, b) => a + b, 0);

describe("calculateSettlements", () => {
  it("README の例（4人で ¥76,000）を3回の送金で精算する", () => {
    const participants = people("あきら", "ゆうき", "はなこ", "じろう");
    const payments = [pay("p1", 40000), pay("p2", 30000), pay("p3", 6000)];

    const { transfers, balances } = calculateSettlements(participants, payments);

    expect(Object.fromEntries(balances)).toEqual({ p1: 21000, p2: 11000, p3: -13000, p4: -19000 });
    expect(transfers).toEqual([
      { from: "p4", to: "p1", amount: 19000 },
      { from: "p3", to: "p1", amount: 2000 },
      { from: "p3", to: "p2", amount: 11000 },
    ]);
  });

  it("同じニックネームの参加者がいても、IDごとに別人として計算する", () => {
    const participants = [
      { id: "a", name: "たろう" },
      { id: "b", name: "たろう" },
      { id: "c", name: "はなこ" },
    ];

    const { transfers, balances } = calculateSettlements(participants, [pay("a", 9000)]);

    expect(sum(balances)).toBe(0);
    expect(transfers).toEqual([
      { from: "b", to: "a", amount: 3000 },
      { from: "c", to: "a", amount: 3000 },
    ]);
  });

  it("全員が同じ額を払っていれば送金はない", () => {
    const participants = people("あきら", "ゆうき", "はなこ");
    const payments = [pay("p1", 3000), pay("p2", 3000), pay("p3", 3000)];

    expect(calculateSettlements(participants, payments).transfers).toEqual([]);
  });

  it("割り切れない端数は多く払った人が持ち、受け取る金額と送金の合計がぴったり合う", () => {
    const participants = people("あきら", "ゆうき", "はなこ");

    const { transfers, balances } = calculateSettlements(participants, [pay("p1", 10000)]);

    // 10,000 ÷ 3 = 3,333 あまり 1。あまりの1円は、払ったあきらが負担する
    expect(Object.fromEntries(balances)).toEqual({ p1: 6666, p2: -3333, p3: -3333 });
    expect(transfers).toEqual([
      { from: "p2", to: "p1", amount: 3333 },
      { from: "p3", to: "p1", amount: 3333 },
    ]);
  });

  it("端数が2円以上なら、多く払った順に1円ずつ持つ", () => {
    const participants = people("A", "B", "C", "D");
    // 合計 10,003 ÷ 4 = 2,500 あまり 3 → 多く払った B・A・D の順に1円ずつ
    const { balances } = calculateSettlements(participants, [pay("p1", 3000), pay("p2", 7000), pay("p4", 3)]);

    expect(Object.fromEntries(balances)).toEqual({ p1: 499, p2: 4499, p3: -2500, p4: -2498 });
    expect(sum(balances)).toBe(0);
  });

  it("支払いがない・参加者がいないときは空を返す", () => {
    expect(calculateSettlements(people("あきら"), []).transfers).toEqual([]);
    expect(calculateSettlements([], [pay("p1", 1000)])).toEqual({ transfers: [], balances: new Map(), rounding: null });
  });

  it("どの組み合わせでも、収支の合計は0になり、送金で全員の収支が0になる", () => {
    const participants = people("A", "B", "C", "D", "E");
    const payments = [pay("p1", 12345), pay("p2", 678), pay("p3", 9000), pay("p1", 4321), pay("p5", 150)];

    const { transfers, balances } = calculateSettlements(participants, payments);

    expect(sum(balances)).toBe(0);
    const after = new Map(balances);
    for (const { from, to, amount } of transfers) {
      expect(Number.isInteger(amount)).toBe(true);
      after.set(from, after.get(from) + amount);
      after.set(to, after.get(to) - amount);
    }
    // 送金のあとは、全員の収支がちょうど0になる
    for (const rest of after.values()) expect(rest).toBe(0);
    // 送金回数は「人数 − 1」以下
    expect(transfers.length).toBeLessThanOrEqual(participants.length - 1);
  });
});

describe("人ごとに割合を変えた支払い（詳細割り勘）", () => {
  const participants = people("幹事", "部長", "はなこ", "鈴木");
  const shareOf = (payments, members = participants) =>
    Object.fromEntries(summarizeSettlement(members, payments).rows.map((row) => [row.id, row.share]));

  it("2倍の人はふつうの人の2倍、なしの人は0円を負担する", () => {
    // 2 + 1 + 0 + 1 = 4人分。1人分は 2,000円
    const payment = { ...pay("p1", 8000), weights: { p2: 200, p3: 0 } };
    expect(shareOf([payment])).toEqual({ p1: 2000, p2: 4000, p3: 0, p4: 2000 });
  });

  it("半分・1.5倍も、割合どおりに負担する", () => {
    // 1 + 1.5 + 0.5 + 1 = 4人分
    const payment = { ...pay("p1", 8000), weights: { p2: 150, p3: 50 } };
    expect(shareOf([payment])).toEqual({ p1: 2000, p2: 3000, p3: 1000, p4: 2000 });
  });

  it("割合を変えた支払いと、ふつうの支払いを足して精算する", () => {
    const { transfers, balances } = calculateSettlements(participants, [pay("p1", 4000), { ...pay("p1", 3000), weights: { p2: 0 } }]);
    expect(Object.fromEntries(balances)).toEqual({ p1: 5000, p2: -1000, p3: -2000, p4: -2000 });
    expect(transfers).toHaveLength(3);
  });

  it("端数の1円は、負担のある人だけで持つ（なしの人には、いちばん多く払っていても付けない）", () => {
    const payment = { ...pay("p1", 10000), weights: { p1: 0 } };
    expect(shareOf([payment])).toEqual({ p1: 0, p2: 3334, p3: 3333, p4: 3333 });
  });

  it("お酒代は、お酒を飲まない人を自動で外す", () => {
    const members = participants.map((p) => (p.id === "p3" ? { ...p, noAlcohol: true } : p));
    expect(shareOf([{ ...pay("p1", 6000), alcohol: true }], members)).toEqual({ p1: 2000, p2: 2000, p3: 0, p4: 2000 });
    // お酒代でなければ、ふつうに負担する
    expect(shareOf([pay("p1", 6000)], members).p3).toBe(1500);
  });

  it("お酒を飲まない人でも、割合を選んであればそちらを使う", () => {
    const members = participants.map((p) => (p.id === "p3" ? { ...p, noAlcohol: true } : p));
    expect(shareOf([{ ...pay("p1", 8000), alcohol: true, weights: { p3: 100 } }], members).p3).toBe(2000);
  });

  it("負担する人がいなくなった支払いは、全員で同じに割る（お金の行き先がなくならないように）", () => {
    const members = participants.map((p) => ({ ...p, noAlcohol: true }));
    expect(shareOf([{ ...pay("p1", 4000), alcohol: true }], members)).toEqual({ p1: 1000, p2: 1000, p3: 1000, p4: 1000 });
  });

  it("内訳では、同じに割る分の1人あたりと、割り方を変えた支払いを分けて出す", () => {
    const custom = { id: "beer", ...pay("p2", 6000), weights: { p3: 0 } };
    const summary = summarizeSettlement(participants, [pay("p1", 8001), custom]);
    expect(summary).toMatchObject({ count: 2, total: 14001, evenTotal: 8001, share: 2000, remainder: 1, extraIds: ["p1"] });
    expect(summary.unevenPayments).toEqual([custom]);
    // 全員が同じ割合なら、変えていないのと同じ
    const same = { ...pay("p1", 4000), weights: { p1: 200, p2: 200, p3: 200, p4: 200 } };
    expect(summarizeSettlement(participants, [same]).unevenPayments).toEqual([]);
  });

  it("どんな割合の組み合わせでも、合計が合い、だれの負担も正確な額から1円以上ずれない", () => {
    // 毎回同じ並びになる乱数
    let seed = 7;
    const random = (max) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    const options = [0, 50, 100, 150, 200];
    for (let round = 0; round < 200; round++) {
      const members = Array.from({ length: 2 + random(9) }, (_, i) => ({ id: `m${i}`, name: `${i}`, noAlcohol: random(4) === 0 }));
      const payments = Array.from({ length: 1 + random(8) }, () => ({
        ...pay(`m${random(members.length)}`, 1 + random(50000)),
        alcohol: random(3) === 0,
        weights: Object.fromEntries(members.filter(() => random(3) === 0).map((m) => [m.id, options[random(5)]])),
      }));
      const { rows, total, transfers } = summarizeSettlement(members, payments);

      expect(rows.reduce((a, row) => a + row.share, 0)).toBe(total);
      expect(rows.reduce((a, row) => a + row.balance, 0)).toBe(0);
      expect(transfers.length).toBeLessThan(members.length);
      for (const [index, member] of members.entries()) {
        const exact = payments.reduce((a, payment) => {
          const weights = weightsOf(payment, members);
          const all = [...weights.values()].reduce((x, y) => x + y, 0);
          return a + (payment.amount * weights.get(member.id)) / all;
        }, 0);
        expect(Math.abs(rows[index].share - exact)).toBeLessThan(1);
      }
      const after = new Map(rows.map((row) => [row.id, row.balance]));
      for (const { from, to, amount } of transfers) {
        after.set(from, after.get(from) + amount);
        after.set(to, after.get(to) - amount);
      }
      expect([...after.values()].every((rest) => rest === 0)).toBe(true);
    }
  });
});

describe("100円単位にまるめる", () => {
  const participants = people("幹事", "はなこ", "部長", "鈴木", "佐藤");
  const beer = { ...pay("p2", 6800), weights: { p2: 0, p3: 200 } };
  const payments = [pay("p1", 18650), beer];
  const rounded = { roundTo100: true };

  it("送金はすべて100円単位になり、差額は、いちばん多く払った人が持つ", () => {
    // まるめる前の収支は +13,560・+3,070・−6,450・−5,090・−5,090
    const { balances, transfers } = calculateSettlements(participants, payments, rounded);
    expect(Object.fromEntries(balances)).toEqual({ p1: 13300, p2: 3100, p3: -6400, p4: -5000, p5: -5000 });
    expect(transfers.every(({ amount }) => amount % 100 === 0)).toBe(true);
    expect(summarizeSettlement(participants, payments, rounded).rounding).toEqual({ id: "p1", amount: 260 });
  });

  it("負担額は1円単位のまま変えない（1人あたりの金額と合うように）", () => {
    const shares = (options) => summarizeSettlement(participants, payments, options).rows.map((row) => row.share);
    expect(shares(rounded)).toEqual(shares());
  });

  it("オフのとき・もともと100円単位のときは、何も変わらない", () => {
    expect(summarizeSettlement(participants, payments).rounding).toBe(null);
    expect(calculateSettlements(participants, payments, { roundTo100: false })).toEqual(calculateSettlements(participants, payments));
    const even = [pay("p1", 5000)];
    expect(summarizeSettlement(participants, even, rounded)).toEqual(summarizeSettlement(participants, even));
  });

  it("支払いがない・全部を精算に入れないときも、だれも持たない", () => {
    expect(summarizeSettlement(participants, [], rounded)).toMatchObject({ rounding: null, transfers: [] });
    expect(summarizeSettlement(participants, [{ ...pay("p1", 999), excluded: true }], rounded)).toMatchObject({ rounding: null, transfers: [] });
    expect(summarizeSettlement([], [], rounded)).toMatchObject({ rounding: null, transfers: [] });
  });

  it("退会した人には差額を持たせず、残っている人の中でいちばん多く払った人が持つ", () => {
    const members = participants.map((p) => (p.id === "p1" ? { ...p, retired: true } : p));
    const { rounding, rows } = summarizeSettlement(members, payments, rounded);
    expect(rounding.id).toBe("p2");
    // 退会した人も、100円単位に切り上げて受け取る（損をしない）
    expect(rows[0].balance).toBe(13600);
    expect(rows.reduce((a, row) => a + row.balance, 0)).toBe(0);
  });

  it("同じ額を払った人が何人もいるときは、先に参加した人が持つ", () => {
    const { rounding } = summarizeSettlement(people("A", "B", "C"), [pay("p2", 1000), pay("p3", 1000)], rounded);
    expect(rounding.id).toBe("p2");
  });

  it("どんな支払いでも、合計が合い、差額を持つ人のほかはだれも損をしない", () => {
    let seed = 11;
    const random = (max) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    for (let round = 0; round < 200; round++) {
      const members = Array.from({ length: 1 + random(20) }, (_, i) => ({ id: `m${i}`, name: `${i}` }));
      const list = Array.from({ length: 1 + random(8) }, () => ({
        ...pay(`m${random(members.length)}`, 1 + random(50000)),
        weights: Object.fromEntries(members.filter(() => random(4) === 0).map((m) => [m.id, [0, 50, 150, 200][random(4)]])),
      }));
      const before = calculateSettlements(members, list).balances;
      const { rows, transfers, rounding } = summarizeSettlement(members, list, rounded);

      expect(rows.reduce((a, row) => a + row.balance, 0)).toBe(0);
      expect(rows.every((row) => row.balance % 100 === 0)).toBe(true);
      expect(transfers.every(({ amount }) => amount > 0 && amount % 100 === 0)).toBe(true);
      expect(transfers.length).toBeLessThan(members.length);
      for (const row of rows) {
        const change = row.balance - before.get(row.id);
        if (row.id === rounding?.id) expect(change).toBe(-rounding.amount);
        else expect(change >= 0 && change < 100).toBe(true);
      }
      if (rounding) expect(rounding.amount).toBeLessThan(100 * (members.length - 1));
    }
  });
});

describe("精算に入れない支払い（差し入れなど）", () => {
  const participants = people("あきら", "ゆうき", "はなこ");
  const payments = [pay("p1", 9000), { ...pay("p2", 5000), excluded: true }];

  it("負担額にも、払った額にも、送金にも数えない", () => {
    const { transfers, balances } = calculateSettlements(participants, payments);
    expect(Object.fromEntries(balances)).toEqual({ p1: 6000, p2: -3000, p3: -3000 });
    expect(transfers).toEqual(calculateSettlements(participants, [payments[0]]).transfers);
  });

  it("内訳では、入れなかった件数と金額を別に出す", () => {
    expect(summarizeSettlement(participants, payments)).toMatchObject({
      count: 1,
      total: 9000,
      share: 3000,
      excludedCount: 1,
      excludedTotal: 5000,
    });
  });

  it("すべて精算に入れないときは、だれも払わない", () => {
    const { transfers, balances } = calculateSettlements(participants, [payments[1]]);
    expect(transfers).toEqual([]);
    expect([...balances.values()]).toEqual([0, 0, 0]);
  });
});

describe("buildDisplayNames", () => {
  it("同じ名前の2人目以降に番号を付ける", () => {
    const names = buildDisplayNames([
      { id: "a", name: "たろう" },
      { id: "b", name: "はなこ" },
      { id: "c", name: "たろう" },
      { id: "d", name: "たろう" },
    ]);

    expect(Object.fromEntries(names)).toEqual({
      a: "たろう",
      b: "はなこ",
      c: "たろう（2）",
      d: "たろう（3）",
    });
  });
});

describe("summarizeSettlement", () => {
  it("支払いの件数・合計と、メンバーごとの払った額・負担額・収支を出す", () => {
    const participants = people("まさのり", "田中 太郎", "はなこ");
    const payments = [
      pay("p1", 24000),
      pay("p2", 9000),
      pay("p1", 4500),
      pay("p3", 6300),
    ];

    const summary = summarizeSettlement(participants, payments);

    expect(summary).toMatchObject({ count: 4, total: 43800, share: 14600 });
    expect(summary.rows).toEqual([
      { id: "p1", paid: 28500, share: 14600, balance: 13900 },
      { id: "p2", paid: 9000, share: 14600, balance: -5600 },
      { id: "p3", paid: 6300, share: 14600, balance: -8300 },
    ]);
    expect(summary.transfers).toEqual([
      { from: "p3", to: "p1", amount: 8300 },
      { from: "p2", to: "p1", amount: 5600 },
    ]);
  });

  it("割り切れないときは、端数を持つ人の負担額が1円多くなる", () => {
    const summary = summarizeSettlement(people("あきら", "ゆうき", "はなこ"), [pay("p2", 10000)]);

    expect(summary).toMatchObject({ total: 10000, share: 3333, remainder: 1, extraIds: ["p2"] });
    expect(summary.rows.map((row) => row.share)).toEqual([3333, 3334, 3333]);
  });

  it("支払いがなければ、すべて0で送金もない", () => {
    expect(summarizeSettlement(people("あきら", "ゆうき"), [])).toMatchObject({
      count: 0,
      total: 0,
      share: 0,
      transfers: [],
    });
  });
});
