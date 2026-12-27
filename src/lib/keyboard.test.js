import { describe, expect, it } from "vitest";
import { visibleArea } from "./keyboard";

// layoutHeight は固定表示の基準になる高さ、ほかは window.visualViewport の値
const area = (fields) => visibleArea({ layoutHeight: 800, offsetTop: 0, height: 800, scale: 1, ...fields });

describe("キーボードに隠れていない範囲", () => {
  it("キーボードが出ていなければ、画面全体が見えている", () => {
    expect(area()).toEqual({ bottom: 0, height: 800, isKeyboardOpen: false });
  });

  it("キーボードが重なった分だけ、下が隠れる", () => {
    expect(area({ height: 500 })).toEqual({ bottom: 300, height: 500, isKeyboardOpen: true });
  });

  it("iPhone のように、ブラウザが画面をずらしたときも、見えている範囲の下端に合わせる", () => {
    expect(area({ height: 460, offsetTop: 120 })).toEqual({ bottom: 220, height: 460, isKeyboardOpen: true });
  });

  it("ブラウザが画面を下までずらしたときは、持ち上げずに、高さだけを合わせる", () => {
    expect(area({ height: 460, offsetTop: 340 })).toEqual({ bottom: 0, height: 460, isKeyboardOpen: true });
  });

  it("キーボードの分だけ画面そのものが縮むブラウザでは、持ち上げない", () => {
    expect(area({ layoutHeight: 500, height: 500 })).toEqual({ bottom: 0, height: 500, isKeyboardOpen: false });
  });

  it("アドレスバーの出入りなどの小さな差は、キーボードとみなさない", () => {
    expect(area({ height: 744 })).toMatchObject({ isKeyboardOpen: false });
    expect(area({ height: 801.5 })).toMatchObject({ bottom: 0 });
  });

  it("指で拡大しているときは、キーボードとみなさない", () => {
    expect(area({ height: 400, offsetTop: 100, scale: 2 })).toEqual({ bottom: 0, height: 800, isKeyboardOpen: false });
  });
});
