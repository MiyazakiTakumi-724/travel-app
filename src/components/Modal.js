"use client";
import { useEffect, useId, useRef } from "react";
import { CloseIcon } from "./icons";
import { primaryButtonClass } from "./ui";
import { useKeyboardArea } from "@/lib/keyboard";
import { lockBodyScroll } from "@/lib/scrollLock";

const FIRST_FIELD =
  'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea';

// スマホは下から出るボトムシート、sm以上は中央モーダル。
// キーボードが出ている間（data-keyboard）は、その上に乗せ、余白を詰めて、送信ボタンをシートの下端に残す。
// onClose を渡さない場合は閉じられないモーダルになる（ニックネーム設定など）。
export default function Modal({ title, description, onClose, children }) {
  const titleId = useId();
  const panelRef = useRef(null);
  const backdropRef = useRef(null);
  useKeyboardArea(panelRef, backdropRef);

  useEffect(() => {
    const previouslyFocused = document.activeElement;
    // シートを重ねても、最後の1つが閉じたときにスクロールが戻るようにする
    const unlockScroll = lockBodyScroll();
    const firstField = panelRef.current?.querySelector(FIRST_FIELD);
    if (firstField) {
      firstField.focus();
    } else if (!panelRef.current?.contains(document.activeElement)) {
      panelRef.current?.focus();
    }

    return () => {
      unlockScroll();
      previouslyFocused?.focus?.();
    };
  }, []);

  useEffect(() => {
    if (!onClose) return;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <>
      <div ref={backdropRef} className="fixed inset-0 z-40 bg-ink/55" onClick={onClose} aria-hidden="true" />

      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="group/sheet fixed inset-x-0 bottom-(--hidden-below,0px) z-50 max-h-[min(90dvh,var(--visible-height,90dvh))] overflow-y-auto rounded-t-2xl bg-paper px-5 pt-3 pb-[calc(1.75rem+env(safe-area-inset-bottom))] outline-none data-keyboard:scroll-pb-20 data-keyboard:pb-1 sm:inset-auto sm:top-[calc(100%-var(--hidden-below,0px)-var(--visible-height,100%)/2)] sm:left-1/2 sm:w-[calc(100%-2rem)] sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:p-8 sm:shadow-[0_24px_48px_-24px_rgb(16_53_74_/_0.45)]"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-sm bg-line-soft group-data-keyboard/sheet:hidden sm:hidden" aria-hidden="true" />

        <div className="mb-5 flex items-center justify-between gap-4 group-data-keyboard/sheet:mb-1">
          <h2 id={titleId} className="text-xl font-bold">
            {title}
          </h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="-mr-2 flex size-11 shrink-0 items-center justify-center text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-primary"
            >
              <CloseIcon />
            </button>
          )}
        </div>

        {description && (
          <p className="-mt-3 mb-5 text-sm leading-relaxed text-ink-sub">{description}</p>
        )}

        {children}
      </div>
    </>
  );
}

export function ModalActions({ submitLabel, onCancel, disabled }) {
  return (
    <div className="flex items-center gap-3 pt-1 group-data-keyboard/sheet:sticky group-data-keyboard/sheet:bottom-0 group-data-keyboard/sheet:bg-paper group-data-keyboard/sheet:pb-3">
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="hidden min-h-13.5 items-center px-4 text-sm font-bold text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-primary sm:inline-flex"
        >
          キャンセル
        </button>
      )}
      <button
        type="submit"
        disabled={disabled}
        className={`${primaryButtonClass} min-h-13.5 flex-1 text-base`}
      >
        {submitLabel}
      </button>
    </div>
  );
}
