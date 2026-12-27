import { useEffect } from "react";

// 隠れた高さがこれより小さければ、アドレスバーの出入りなどで、キーボードではないとみなす
const MIN_KEYBOARD_HEIGHT = 120;

// 画面のうち、キーボードに隠れていない範囲。bottom は、下からどれだけ隠れているか。
// layoutHeight は固定表示（position: fixed）の基準になる高さで、ほかは window.visualViewport の値
export function visibleArea({ layoutHeight, offsetTop, height, scale }) {
  const isZoomed = scale > 1.01;
  if (isZoomed || layoutHeight - height < MIN_KEYBOARD_HEIGHT) return { bottom: 0, height: layoutHeight, isKeyboardOpen: false };
  return { bottom: Math.max(0, Math.round(layoutHeight - offsetTop - height)), height: Math.round(height), isKeyboardOpen: true };
}

// スマホのキーボードは、画面の下に重なって、下に固定したシートを隠してしまう。
// キーボードが出ている間、シートに data-keyboard を付け、隠れた高さ（--hidden-below）と見えている高さ（--visible-height）を渡す。
// layoutRef は、画面全体に固定した要素（シートの後ろの幕）
export function useKeyboardArea(sheetRef, layoutRef) {
  useEffect(() => {
    const viewport = window.visualViewport;
    const sheet = sheetRef.current;
    const layout = layoutRef.current;
    if (!viewport || !sheet || !layout) return;

    const update = () => {
      const area = visibleArea({
        layoutHeight: layout.getBoundingClientRect().height,
        offsetTop: viewport.offsetTop,
        height: viewport.height,
        scale: viewport.scale,
      });
      sheet.toggleAttribute("data-keyboard", area.isKeyboardOpen);
      sheet.style.setProperty("--hidden-below", `${area.bottom}px`);
      sheet.style.setProperty("--visible-height", `${area.height}px`);
    };
    const handleResize = () => {
      update();
      // シートが低くなって、入力中の欄がシートの外に出ないようにする
      if (sheet.hasAttribute("data-keyboard") && sheet.contains(document.activeElement)) {
        document.activeElement.scrollIntoView({ block: "nearest" });
      }
    };

    update();
    viewport.addEventListener("resize", handleResize);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", handleResize);
      viewport.removeEventListener("scroll", update);
    };
  }, [sheetRef, layoutRef]);
}
