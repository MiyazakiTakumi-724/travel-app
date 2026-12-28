import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SettlementReceipt from "./SettlementReceipt";

// 5人で 25,450円（1人 5,090円）。田中部長・鈴木 → まさのり 5,090円、佐藤 → まさのり 3,380円・はなこ 1,710円
const participants = ["まさのり", "はなこ", "田中部長", "鈴木", "佐藤"].map((name) => ({ id: name, name, retired: false }));
const payments = [
  { id: "a", payerId: "まさのり", memo: "食材", amount: 18650 },
  { id: "b", payerId: "はなこ", memo: "ビール", amount: 6800 },
];

const render = (viewer, props) =>
  renderToStaticMarkup(
    <SettlementReceipt
      participants={participants}
      payments={payments}
      displayNames={new Map(participants.map((p) => [p.id, p.name]))}
      currentParticipantId={viewer}
      isOwner={false}
      roundTo100={false}
      {...props}
    />
  );
const textOf = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
// 折りたたみの外（開かなくても見える部分）と、折りたたみ1つ分
const visible = (html) => textOf(html.replace(/<details.*?<\/details>/gs, ""));
const fold = (html, title) => (html.match(/<details.*?<\/details>/gs) ?? []).find((part) => part.includes(title));

describe("精算の画面で、最初に見えるもの", () => {
  // 送る人 →（矢印の上に金額）→ 受け取る人 の順に並べる。「から」「へ」は読み上げ用
  it("受け取る人には、金額と、相手から自分への矢印を出す", () => {
    const text = visible(render("まさのり"));
    expect(text).toContain("あなたが受け取る金額 ¥13,560");
    expect(text).toContain("田中部長 から ¥5,090 あなた へ");
    expect(text).toContain("鈴木 から ¥5,090 あなた へ");
    expect(text).toContain("佐藤 から ¥3,380 あなた へ");
  });

  it("支払う人には、金額と、自分から相手への矢印を出す", () => {
    const text = visible(render("佐藤"));
    expect(text).toContain("あなたが支払う金額 ¥5,090");
    expect(text).toContain("あなた から ¥3,380 まさのり へ");
    expect(text).toContain("あなた から ¥1,710 はなこ へ");
  });

  it("自分が払った額と負担額で、なぜその金額かが分かる", () => {
    expect(visible(render("まさのり"))).toContain("あなたが払った額 ¥18,650 あなたの負担額 -¥5,090");
    expect(visible(render("佐藤"))).toContain("あなたが払った額 ¥0 あなたの負担額 -¥5,090");
  });

  it("関係のない送金や、支払いの合計・メンバーごとの表は出さない", () => {
    const text = visible(render("まさのり"));
    for (const hidden of ["はなこ", "支払いの合計", "1人あたり", "メンバーごとの内訳"]) expect(text).not.toContain(hidden);
  });

  it("100円単位にまるめたときも、払った額・負担額・まるめを足すと自分の金額になる", () => {
    // 払う3人は 5,090円 → 5,000円、はなこは 1,710円 → 1,800円。90円 × 4人の差額を、まさのりが持つ
    const payer = visible(render("佐藤", { roundTo100: true }));
    expect(payer).toContain("あなたが支払う金額 ¥5,000");
    expect(payer).toContain("あなたの負担額 -¥5,090 100円単位のまるめ +¥90");
    const receiver = visible(render("まさのり", { roundTo100: true }));
    expect(receiver).toContain("あなたが受け取る金額 ¥13,200");
    expect(receiver).toContain("あなたの負担額 -¥5,090 100円単位のまるめ -¥360");
    expect(receiver).toContain("差額の360円は、いちばん多く払ったまさのりが持ちます");
    expect(visible(render("佐藤"))).not.toContain("まるめ");
  });

  it("送金がないときは、そのことを知らせる", () => {
    const paidEvenly = participants.map((p) => ({ id: p.id, payerId: p.id, memo: "", amount: 1000 }));
    expect(visible(render("佐藤", { payments: paidEvenly }))).toContain("精算の必要はありません");
    const settled = [...payments, { id: "c", payerId: "佐藤", memo: "炭", amount: 6362 }];
    // 31,812円を5人で割ると 6,362円ずつ（端数2円は多く払った2人）。佐藤だけは払った額と負担額が同じ
    expect(visible(render("佐藤", { payments: settled }))).toContain("あなたの送金・受け取りはありません");
  });
});

describe("折りたたみ", () => {
  it("全員の送金は、1つの送金を1回だけ出す", () => {
    const part = fold(render("まさのり"), "全員の送金（4回）");
    expect(part.match(/<li/g)).toHaveLength(4);
    expect(textOf(part)).toContain("佐藤 から ¥1,710 はなこ へ");
    // 画面を人に見せることもあるので、自分のところにも名前を出す
    expect(textOf(part)).toContain("田中部長 から ¥5,090 まさのり （あなた） へ");
  });

  it("全員の送金は、集金を確かめる幹事だけ、最初から開いておく", () => {
    expect(fold(render("まさのり", { isOwner: true }), "全員の送金")).toMatch(/^<details open=""/);
    expect(fold(render("まさのり"), "全員の送金")).not.toMatch(/^<details open/);
  });

  it("計算の内訳に、支払いの合計・1人あたり・メンバーごとの表をまとめ、だれの画面でも閉じておく", () => {
    const part = fold(render("まさのり", { isOwner: true }), "計算の内訳");
    expect(part).not.toMatch(/^<details open/);
    const text = textOf(part);
    expect(text).toContain("支払いの合計（2件） ¥25,450");
    expect(text).toContain("1人あたり（÷ 5人） ¥5,090");
    expect(text).toContain("佐藤 ¥0 ¥5,090 -¥5,090");
  });

  it("メンバーごとの表は、収支だけがまるめた金額のとき、そのことを書く", () => {
    const NOTE = "収支は、100円単位にまるめた金額です";
    expect(textOf(fold(render("佐藤", { roundTo100: true }), "計算の内訳"))).toContain(`佐藤 ¥0 ¥5,090 -¥5,000 ${NOTE}`);
    expect(render("佐藤")).not.toContain(NOTE);
  });
});
