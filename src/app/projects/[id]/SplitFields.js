"use client";
import { useState } from "react";
import { fieldLabelClass, textButtonClass } from "@/components/ui";
import { chosenWeights, defaultWeight, describeSplit, WEIGHTS } from "@/lib/split";

// 支払いのシートの下に置く「詳細割り勘」。中に、支払者の欄（children）と「お酒代」と、人ごとの割合を入れる。
// 変えない人のほうが多いので、押すまで中身は出さない。だれが払って、どう割るかは、閉じていても文で見せる
export default function SplitFields({ participants, displayNames, payerName, alcohol, weights, onChange, children }) {
  const [isOpen, setIsOpen] = useState(false);
  const chosen = chosenWeights({ alcohol, weights }, participants);
  const split = describeSplit({ alcohol, weights }, participants, (id) => displayNames.get(id));
  const summary = `支払者：${payerName}・${alcohol ? "お酒代：" : ""}${split || "全員で同じ金額"}`;
  // お酒代で自動で外れた人のほかに、割合を変えた人だけを送る
  const changed = participants.filter((p) => chosen.get(p.id) !== defaultWeight(p, { alcohol }));

  return (
    <div className="rounded-xl bg-sky-ground">
      {alcohol && <input type="hidden" name="alcohol" value="1" />}
      {changed.map((p) => (
        <input key={p.id} type="hidden" name="weight" value={`${p.id}:${chosen.get(p.id)}`} />
      ))}

      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
        className="flex min-h-12 w-full items-baseline gap-2 rounded-xl px-4 py-2.5 text-left text-primary transition-colors hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-primary">
        <span aria-hidden="true" className={`text-xs transition-transform motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}>
          ▾
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-bold">詳細割り勘</span>
          <span className="text-xs leading-relaxed wrap-anywhere text-ink-sub">{summary}</span>
        </span>
      </button>

      {isOpen && (
        <div className="mx-3 border-t border-line-soft pt-3.5 pb-1">
          {/* 開いている間に割り方が変わったら、読み上げでも知らせる */}
          <p role="status" className="sr-only">{summary}</p>
          {children}
          <p className={`${fieldLabelClass} mt-4`}>割り方</p>
          <label className="flex cursor-pointer items-start gap-3 border-b border-line-soft py-3">
            <input
              type="checkbox"
              checked={alcohol}
              onChange={(event) => onChange({ alcohol: event.target.checked, weights })}
              className="mt-0.5 size-5 shrink-0 accent-primary"
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-bold">お酒代</span>
              <span className="phrase text-xs leading-relaxed text-ink-muted">
                {participants.some((p) => p.noAlcohol)
                  ? "お酒を飲まない人を、自動で「なし」にします。"
                  : "「メンバー」の画面で「お酒を飲まない」にした人を、自動で「なし」にします。今は、設定した人がいません。"}
              </span>
            </span>
          </label>
          <ul className="divide-y divide-line-soft">
            {participants.map((participant) => {
              const name = displayNames.get(participant.id);
              return (
                <li key={participant.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="min-w-0 text-sm leading-snug font-bold wrap-anywhere">{name}</span>
                  <div role="radiogroup" aria-label={`${name}さんの割合`} className="flex shrink-0 rounded-lg bg-paper p-0.5">
                    {WEIGHTS.map((weight) => (
                      <label
                        key={weight.value}
                        className="flex min-h-10 w-11 cursor-pointer items-center justify-center rounded-md text-xs font-bold text-ink-sub transition-colors has-checked:bg-primary has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-ink">
                        <input
                          type="radio"
                          name={`split-${participant.id}`}
                          value={weight.value}
                          checked={chosen.get(participant.id) === weight.value}
                          onChange={() => onChange({ alcohol, weights: { ...weights, [participant.id]: weight.value } })}
                          className="sr-only"
                        />
                        {weight.label}
                      </label>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
          {changed.length > 0 && (
            <button type="button" onClick={() => onChange({ alcohol, weights: {} })} className={`${textButtonClass} -ml-2.5 text-xs hover:text-primary`}>
              割合を元に戻す
            </button>
          )}
        </div>
      )}
    </div>
  );
}
