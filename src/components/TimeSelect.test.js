import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import TimeSelect, { joinTime } from "./TimeSelect";

const render = (value) => renderToStaticMarkup(<TimeSelect value={value} onChange={() => {}} />);
const selects = (value) => render(value).match(/<select[\s\S]*?<\/select>/g);
const selected = (html) => html.match(/<option[^>]*selected=""[^>]*>([^<]*)</)?.[1];
const options = (html) => [...html.matchAll(/<option[^>]*value="([^"]*)"/g)].map((m) => m[1]);

describe("時刻を選ぶ欄", () => {
  it("スマホの時計の画面を使わず、時と分を選ぶ", () => {
    const [hour, minute] = selects("09:07");
    expect(render("09:07")).not.toContain('type="time"');
    expect([selected(hour), selected(minute)]).toEqual(["9時", "07分"]);
  });

  it("時刻はなくてもよく、「時」を選ぶまで「分」は選べない", () => {
    const [hour, minute] = selects("");
    expect(selected(hour)).toBe("なし");
    expect(minute).toMatch(/^<select[^>]*disabled=""/);
    expect(selects("09:00")[1]).not.toMatch(/^<select[^>]*disabled=""/);
  });

  it("よく使う5分ごとを先に並べ、1分単位でも選べる", () => {
    const [hour, minute] = selects("09:00");
    expect(options(hour)).toEqual(["", ...Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"))]);
    expect(options(minute).slice(0, 4)).toEqual(["00", "05", "10", "15"]);
    expect(options(minute).toSorted()).toEqual(Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")));
  });

  it("「時」だけ選んだら0分にし、「なし」に戻したら時刻を消す", () => {
    expect(joinTime("09", "")).toBe("09:00");
    expect(joinTime("23", "55")).toBe("23:55");
    expect(joinTime("", "55")).toBe("");
  });
});
