import { describe, expect, it } from "vitest";
import { formatTripPeriod } from "./format";

describe("formatTripPeriod", () => {
  it("旅行の日程調整中は、日数を添える", () => {
    expect(formatTripPeriod({ kind: "trip", days: 3 })).toBe("日程調整中（2泊3日）");
  });

  it("「その他」はいつも1日なので、日数を出さない", () => {
    expect(formatTripPeriod({ kind: "other", days: 1 })).toBe("日程調整中");
  });
});
