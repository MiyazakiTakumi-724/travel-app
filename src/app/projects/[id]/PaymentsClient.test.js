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
