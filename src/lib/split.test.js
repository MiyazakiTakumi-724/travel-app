import { describe, expect, it } from "vitest";
import { describeSplit } from "./split";

const participants = [
  { id: "a", name: "幹事" },
  { id: "b", name: "部長" },
  { id: "c", name: "はなこ", noAlcohol: true },
  { id: "d", name: "鈴木" },
];
const nameOf = (id) => participants.find((p) => p.id === id).name;
const describeOf = (payment) => describeSplit(payment, participants, nameOf);

describe("describeSplit（割り方の説明）", () => {
  it("ふつうと違う人だけを、割合ごとに並べる", () => {
    expect(describeOf({ weights: { d: 0, b: 200, c: 0 } })).toBe("はなこ・鈴木 なし／部長 2倍");
  });

  it("お酒代で自動で外れた人も出す", () => {
    expect(describeOf({ alcohol: true, weights: {} })).toBe("はなこ なし");
  });

  it("全員が同じなら、何も出さない", () => {
    expect(describeOf({ weights: {} })).toBe("");
    expect(describeOf({})).toBe("");
  });
});
