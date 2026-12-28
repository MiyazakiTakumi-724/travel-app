import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("./actions", () => ({}));
vi.mock("./scheduleActions", () => ({}));
vi.mock("./itineraryActions", () => ({}));
vi.mock("@/app/guestActions", () => ({ startGuestClaim: () => {} }));

const { default: PaymentsClient } = await import("./PaymentsClient");
const { default: PaymentFormModal } = await import("./PaymentFormModal");
const { default: ProjectFormFields } = await import("@/components/ProjectFormFields");

const member = (id, fields) => ({ id, name: id, isOwner: false, retired: false, availableDays: [], availabilitySubmitted: true, tentativeAnswer: null, ...fields });
const project = (fields) => ({
  id: "bbq",
  kind: "other",
  title: "バーベキュー",
  destination: "",
  inviteToken: "token",
  startDate: "",
  endDate: "",
  days: 1,
  rangeStart: "2027-05-01",
  rangeEnd: "2027-05-10",
  tentativeStart: null,
  participants: [member("まさのり", { isOwner: true }), member("はなこ")],
  payments: [],
  itineraryItems: [],
  ...fields,
});
const render = (fields, viewer = "まさのり") =>
  renderToStaticMarkup(<PaymentsClient project={project(fields)} currentParticipantId={viewer} isOwner={viewer === "まさのり"} isGuest={false} />);

// アプリの名前（旅行清算アプリ）のほかに出てはいけない、旅行だけの言葉
const TRAVEL_WORDS = /旅行(?!清算)|目的地|出発日|日帰り|[0-9]泊|[0-9]日目|沖縄|那覇|レンタカー|友達/;

describe("種類が「その他」のプロジェクト", () => {
  it.each([
    ["行ける日を集めている", { participants: [member("まさのり", { isOwner: true, availabilitySubmitted: false }), member("はなこ")] }],
    ["幹事が日にちを選ぶ", {}],
    ["仮決定に答えている", { tentativeStart: "2027-05-03" }],
    ["日にちが決まった", { startDate: "2027-05-03", endDate: "2027-05-03" }],
    ["日程調整が始まっていない", { days: null, rangeStart: null, rangeEnd: null }],
    ["まだ自分だけ", { participants: [member("まさのり", { isOwner: true })] }],
  ])("%s画面に、旅行の言葉が出ない", (_name, fields) => {
    expect(render(fields)).not.toMatch(TRAVEL_WORDS);
    expect(render(fields)).toContain("場所未定");
  });

  it("旅行のプロジェクトでは、今までどおりの言葉を使う", () => {
    const html = render({ kind: "trip", startDate: "2027-05-03", endDate: "2027-05-05" });
    for (const word of ["目的地未定", "旅行の予定", "2泊3日", "3日目"]) expect(html).toContain(word);
  });
});

describe("精算に入れない支払い", () => {
  const payments = [
    { id: "a", payerId: "まさのり", memo: "食材", amount: 6000, excluded: false },
    { id: "b", payerId: "はなこ", memo: "差し入れ", amount: 3000, excluded: true },
  ];

  it("一覧では印を付けて残し、合計・収支・レシートには数えない", () => {
    const html = render({ payments });
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*checked=""[^>]*aria-label="「差し入れ」を精算に入れない"|<input[^>]*aria-label="「差し入れ」を精算に入れない"[^>]*checked=""/);
    expect(html).toContain("合計 ¥6,000");
    expect(html).toContain("精算に入れない支払い（1件）");
    // まさのりが受け取る 3,000円（6,000円を2人で割る）
    expect(html).toContain("支払いの合計（1件）");
  });

  it("精算に入れない支払いがなければ、「隠す」の切り替えは出さない", () => {
    expect(render({ payments })).toContain("精算に入れない支払いを隠す");
    expect(render({ payments: [payments[0]] })).not.toContain("精算に入れない支払いを隠す");
  });
});

describe("メンバーの一覧", () => {
  it("幹事・お酒なし・あなた の印は付けるが、ゲストかどうかは出さない", () => {
    const html = render({ participants: [member("まさのり", { isOwner: true }), member("はなこ", { isGuest: true, noAlcohol: true })] });
    const list = html.slice(html.indexOf('id="panel-members"')).match(/<ul.*?<\/ul>/s)[0];
    for (const text of ["はなこ", "幹事", "お酒なし", "あなた"]) expect(list).toContain(text);
    expect(list).not.toContain("ゲスト");
  });
});

describe("支払いを直せる人（記録した人と幹事だけ）", () => {
  const payments = [
    { id: "a", payerId: "はなこ", createdById: "まさのり", memo: "食材", amount: 6000 },
    { id: "b", payerId: "まさのり", createdById: "はなこ", memo: "炭", amount: 1000 },
  ];
  const ONLY_RECORDER = "支払いを直せるのは、記録した人と幹事だけです";
  const sheet = (props) =>
    renderToStaticMarkup(<PaymentFormModal title="支払いを記録" participants={[member("はなこ")]} displayNames={new Map([["はなこ", "はなこ"]])} submitLabel="記録する" {...props} />);

  it("幹事でない人には、自分が記録した支払いだけに、編集とチェックを出す", () => {
    const html = render({ payments }, "はなこ");
    expect(html).toContain("食材");
    expect(html).not.toContain("「食材」を編集");
    expect(html).not.toContain("「食材」を精算に入れない");
    expect(html).toContain("「炭」を編集");
    expect(html).toContain("「炭」を精算に入れない");
    expect(html).toContain("左のチェックを付けると");
    expect(html).toContain(ONLY_RECORDER);
  });

  it("幹事には、全部の支払いに編集とチェックを出す", () => {
    const html = render({ payments });
    for (const memo of ["食材", "炭"]) {
      expect(html).toContain(`「${memo}」を編集`);
      expect(html).toContain(`「${memo}」を精算に入れない`);
    }
    expect(html).not.toContain(ONLY_RECORDER);
  });

  it("直せる支払いが1つもなければ、チェックの説明は出さない", () => {
    expect(render({ payments: [payments[0]] }, "はなこ")).not.toContain("左のチェックを付けると");
  });

  it("記録のシートに、保存できなかった理由を出せる", () => {
    const html = sheet({ error: "保存できませんでした", defaultValues: { payerId: "はなこ", memo: "炭", amount: 1000 } });
    expect(html).toMatch(/role="alert"[^>]*>[^<]*保存できませんでした/);
    expect(html).toMatch(/name="amount"[^>]*value="1000"/);
    expect(sheet()).not.toContain('role="alert"');
  });
});

describe("100円単位にまるめる", () => {
  const participants = [member("まさのり", { isOwner: true }), member("はなこ"), member("部長")];
  const payments = [{ id: "a", payerId: "まさのり", memo: "食材", amount: 10000 }];

  it("切り替えは幹事だけに出す", () => {
    expect(render({ participants, payments })).toContain("100円単位にまるめる");
    expect(render({ participants, payments }, "はなこ")).not.toContain("100円単位にまるめる");
  });

  it("オンなら、だれが差額をいくら持つかを、全員のレシートに出す", () => {
    // 10,000円を3人で割り、2人が 3,333円 → 3,300円
    for (const viewer of ["まさのり", "はなこ"]) {
      const html = render({ participants, payments, roundTo100: true }, viewer);
      expect(html).toContain("¥3,300");
      expect(html).toContain("差額の66円は、いちばん多く払ったまさのりが持ちます");
    }
    expect(render({ participants, payments })).not.toContain("差額の");
  });

  it("退会した人がいちばん多く払っていたら、残っている人の中で決めたことを書く", () => {
    const withRetired = [...participants, member("退会済み", { retired: true })];
    const html = render({ participants: withRetired, roundTo100: true, payments: [...payments, { id: "b", payerId: "退会済み", memo: "場所代", amount: 20010 }] });
    expect(html).toContain("退会した人を除いて、いちばん多く払ったまさのりが持ちます");
  });

  it("画面の下に出る自分の金額も、レシートと同じ額になる", () => {
    const html = render({ participants, payments, roundTo100: true });
    expect(html).toContain("¥6,600");
    expect(html).not.toContain("¥6,666");
  });
});

describe("詳細割り勘", () => {
  const participants = [member("まさのり", { isOwner: true }), member("部長"), member("はなこ", { noAlcohol: true })];
  const beer = { id: "a", payerId: "まさのり", memo: "ビール", amount: 6000, alcohol: true, weights: { 部長: 200 } };

  it("レシートに、割り方を変えた支払いと、その割り方を出す", () => {
    const html = render({ participants, payments: [beer, { ...beer, id: "b", memo: "食材", amount: 3000, alcohol: false, weights: {} }] });
    expect(html).toContain("はなこ なし／部長 2倍");
    expect(html).toContain("1人あたり（¥3,000 ÷ 3人）");
  });

  it("一覧の行に、お酒代・詳細割り勘の印を付ける", () => {
    expect(render({ participants, payments: [beer] })).toContain("まさのりが支払い・お酒代");
    expect(render({ participants, payments: [{ ...beer, alcohol: false }] })).toContain("まさのりが支払い・詳細割り勘");
  });

  it("支払いのシートでは、選んである割り方がそのまま送られる", () => {
    const html = renderToStaticMarkup(
      <PaymentFormModal title="支払いを編集" participants={participants} displayNames={new Map(participants.map((p) => [p.id, p.name]))} defaultValues={beer} submitLabel="更新する" />
    );
    expect(html).toMatch(/<input type="hidden" name="weight" value="部長:200"\/>/);
    expect(html).toMatch(/<input type="hidden" name="alcohol" value="1"\/>/);
    expect(html).toContain("お酒代：はなこ なし／部長 2倍");
  });

  it("支払者とお酒代は、「詳細割り勘」を開くまで選べないが、だれが払ったことになるかと割り方は見せる", () => {
    const html = renderToStaticMarkup(
      <PaymentFormModal title="支払いを記録" participants={participants} displayNames={new Map(participants.map((p) => [p.id, `${p.name}さん`]))} defaultPayerId="部長" submitLabel="記録する" />
    );
    const toggle = html.match(/<button[^>]*aria-expanded="false"[^>]*>.*?<\/button>/)[0];
    for (const text of ["詳細割り勘", "支払者：部長さん", "全員で同じ金額"]) expect(toggle).toContain(text);
    expect(html).toMatch(/<input type="hidden" name="payerId" value="部長"\/>/);
    expect(html).not.toContain('type="radio"');
    expect(html).not.toContain("お酒代");
  });
});

describe("プロジェクトの入力欄", () => {
  const dateInputs = (html) => html.match(/<input[^>]*type="date"[^>]*>/g) ?? [];

  it("「その他」では、日付は1つだけで、日数を選ぶ欄がない", () => {
    const html = renderToStaticMarkup(<ProjectFormFields project={project({ startDate: "2027-05-03", endDate: "2027-05-03" })} />);
    expect(dateInputs(html)).toHaveLength(1);
    expect(html).not.toContain("<select");
    // 選ぶボタンの「旅行」のほかには、旅行の言葉を出さない
    expect(html.replace(">旅行<", "><").replace(/旅行<\/label>/, "</label>")).not.toMatch(TRAVEL_WORDS);
  });

  it("新しく作るときは「旅行」を選んでおく", () => {
    expect(renderToStaticMarkup(<ProjectFormFields />)).toMatch(/<input[^>]*name="kind"[^>]*checked=""[^>]*value="trip"|<input[^>]*name="kind"[^>]*value="trip"[^>]*checked=""/);
  });
});
