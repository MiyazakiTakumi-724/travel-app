import { PlusIcon } from "@/components/icons";
import { primaryButtonClass } from "@/components/ui";
import { formatSignedYen, formatYen } from "@/lib/format";
import { summarizeSettlement } from "@/lib/settlement";
import { describeSplit } from "@/lib/split";

const toneOf = (amount) => (amount > 0 ? "text-primary" : amount < 0 ? "text-pay" : "text-ink-faint");

// 内訳の中の小見出し
function Label({ children }) {
  return <p className="mb-1.5 text-[13px] font-bold text-ink-muted">{children}</p>;
}

// 項目と金額の1行。signed なら、足す・引くが分かるように符号を付ける
function Line({ label, amount, muted, signed }) {
  return (
    <div className={`flex justify-between gap-3 py-0.5 ${muted ? "text-[13px] text-ink-muted" : "text-sm"}`}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 amount text-[15px]">{signed ? formatSignedYen(amount) : formatYen(amount)}</span>
    </div>
  );
}

const Divider = () => <hr className="my-3.5 border-0 border-t-2 border-dashed border-line-dashed" />;

// 送金の一覧。送る人（左）から受け取る人（右）へ矢印を引き、その上に金額をのせる。
// 自分が受け取る矢印は青、自分が払う矢印は赤にして、ほかの人どうしの送金と見分ける
function TransferList({ transfers, currentParticipantId, nameOf, large = false }) {
  const toneOfTransfer = ({ from, to }) =>
    to === currentParticipantId ? "text-primary" : from === currentParticipantId ? "text-pay" : "text-ink-faint";
  return (
    <ul className={large ? "mt-1 text-base" : "divide-y divide-line-soft text-[15px]"}>
      {transfers.map((transfer, index) => (
        <li key={index} className={`flex items-center gap-3 ${large ? "py-2" : "py-2.5"}`}>
          <span className="max-w-[36%] shrink-0 leading-snug font-bold wrap-anywhere">
            {nameOf(transfer.from)}
            <span className="sr-only"> から </span>
          </span>
          <span className={`flex min-w-0 flex-1 flex-col items-center ${toneOfTransfer(transfer)}`}>
            <span className={`amount leading-tight text-ink ${large ? "text-xl" : "text-base"}`}>{formatYen(transfer.amount)}</span>
            <span
              aria-hidden="true"
              className="relative mt-1 mb-1.5 h-0.5 w-full bg-current after:absolute after:-top-[5px] after:-right-0.5 after:border-y-[6px] after:border-l-[9px] after:border-y-transparent after:border-l-current"
            />
          </span>
          <span className="max-w-[36%] shrink-0 text-right leading-snug font-bold wrap-anywhere">
            {nameOf(transfer.to)}
            <span className="sr-only"> へ </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// 折りたたみ。最初から開いておくかは defaultOpen で決める
function Fold({ title, defaultOpen = false, children }) {
  return (
    <details open={defaultOpen || undefined} className="group rounded-xl bg-paper">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4.5 font-bold focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden="true"
          className="text-ink-muted transition-transform motion-reduce:transition-none group-open:rotate-180">
          ▾
        </span>
        {title}
      </summary>
      <div className="px-4.5 pb-4.5">{children}</div>
    </details>
  );
}

// 精算タブ。いちばん知りたい「自分はいくら、だれと」を最初のレシートに大きく出し、
// 全員の送金と計算の内訳は、その下に折りたたんで置く
export default function SettlementReceipt({
  participants,
  payments,
  displayNames,
  currentParticipantId,
  isOwner,
  roundTo100,
  onToggleRound,
  onRecord,
}) {
  if (payments.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl bg-paper px-6 py-10 text-center">
        <h2 className="font-bold">まだ支払いがありません</h2>
        <p className="text-sm leading-relaxed text-ink-sub">支払いを記録すると、誰が誰にいくら払えばいいかがここに表示されます。</p>
        <button onClick={onRecord} className={`${primaryButtonClass} mt-2 min-h-12 text-[15px]`}>
          <PlusIcon />
          支払いを記録
        </button>
      </div>
    );
  }

  const summary = summarizeSettlement(participants, payments, { roundTo100 });
  // 100円単位の差額は、退会した人には持たせない。いちばん多く払ったのが退会した人なら、そのことも書く
  const paidOf = (id) => summary.rows.find((row) => row.id === id)?.paid ?? 0;
  const retiredPaidMost = participants.some((p) => p.retired && paidOf(p.id) >= paidOf(summary.rounding?.id));
  const me = summary.rows.find((row) => row.id === currentParticipantId) ?? { paid: 0, share: 0, balance: 0 };
  const myLabel = me.balance > 0 ? "あなたが受け取る金額" : me.balance < 0 ? "あなたが支払う金額" : "あなたの精算";
  // 100円単位にまるめて動いた分。これも並べれば、払った額・負担額と足して、上の金額になる
  const myRounding = me.balance - (me.paid - me.share);
  const myTransfers = summary.transfers.filter(({ from, to }) => from === currentParticipantId || to === currentParticipantId);

  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      {/* 下の端をギザギザにしたレシート */}
      <div className="drop-shadow-[0_12px_16px_rgb(21_128_196/0.14)]">
        <div className="receipt bg-white px-5 pt-5 pb-8 sm:px-6.5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="heading text-base">精算レシート</h2>
            <p className="text-xs text-ink-muted">{participants.length}人で精算</p>
          </div>

          <Divider />
          <p className="text-sm font-bold text-ink-sub">{myLabel}</p>
          <p className={`amount text-[48px] leading-tight ${toneOf(me.balance)}`}>{formatYen(Math.abs(me.balance))}</p>
          {myTransfers.length === 0 ? (
            <p className="mt-1 text-[15px] text-ink-sub">
              {summary.transfers.length === 0 ? "精算の必要はありません" : "あなたの送金・受け取りはありません"}
            </p>
          ) : (
            <TransferList
              transfers={myTransfers}
              currentParticipantId={currentParticipantId}
              nameOf={(id) => (id === currentParticipantId ? "あなた" : displayNames.get(id))}
              large
            />
          )}

          <Divider />
          <Line label="あなたが払った額" amount={me.paid} />
          <Line label="あなたの負担額" amount={-me.share} signed />
          {myRounding !== 0 && <Line label="100円単位のまるめ" amount={myRounding} signed />}
          {summary.rounding && (
            <p className="mt-2 text-[13px] leading-relaxed text-ink-muted wrap-anywhere">
              送金は100円単位にしています。差額の{summary.rounding.amount.toLocaleString("ja-JP")}円は、{retiredPaidMost && "退会した人を除いて、"}いちばん多く払った
              {displayNames.get(summary.rounding.id)}が持ちます
            </p>
          )}
        </div>
      </div>

      {isOwner && (
        <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl bg-paper px-4.5 py-3.5">
          <input
            type="checkbox"
            checked={roundTo100}
            onChange={(event) => onToggleRound(event.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] font-bold">100円単位にまるめる</span>
            <span className="phrase text-xs leading-relaxed text-ink-muted">
              差額は、いちばん多く払った人が持ちます。この設定は幹事だけに出ています。
            </span>
          </span>
        </label>
      )}

      {/* 幹事は集金を確かめるのに使うので、最初から開いておく */}
      <Fold title={`全員の送金${summary.transfers.length > 0 ? `（${summary.transfers.length}回）` : ""}`} defaultOpen={isOwner}>
        {summary.transfers.length === 0 ? (
          <p className="text-sm text-ink-sub">精算の必要はありません</p>
        ) : (
          <TransferList
            transfers={summary.transfers}
            currentParticipantId={currentParticipantId}
            nameOf={(id) => (
              <>
                {displayNames.get(id)}
                {id === currentParticipantId && <span className="block text-xs text-ink-muted">（あなた）</span>}
              </>
            )}
          />
        )}
      </Fold>

      <Fold title="計算の内訳">
        <Label>支払い</Label>
        <Line label={`支払いの合計（${summary.count}件）`} amount={summary.total} />
        {summary.unevenPayments.length === 0 ? (
          <Line label={`1人あたり（÷ ${participants.length}人）`} amount={summary.share} />
        ) : (
          summary.evenTotal > 0 && (
            <Line label={`1人あたり（${formatYen(summary.evenTotal)} ÷ ${participants.length}人）`} amount={summary.share} />
          )
        )}
        {summary.unevenPayments.length > 0 && (
          <div className="mt-3">
            <Label>割り方を変えた支払い</Label>
            <ul>
              {summary.unevenPayments.map((payment) => (
                <li key={payment.id}>
                  <Line label={payment.memo || `${displayNames.get(payment.payerId)}の支払い`} amount={payment.amount} />
                  <p className="text-[13px] leading-relaxed text-ink-muted wrap-anywhere">
                    {describeSplit(payment, participants, (id) => displayNames.get(id))}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
        {summary.remainder > 0 && (
          <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">
            割り切れない{summary.remainder}円は、多く払った{summary.extraIds.map((id) => displayNames.get(id)).join("・")}が1円ずつ負担します
          </p>
        )}
        {summary.excludedCount > 0 && (
          <div className="mt-3">
            <Line label={`精算に入れない支払い（${summary.excludedCount}件）`} amount={summary.excludedTotal} muted />
          </div>
        )}

        <Divider />
        <Label>メンバーごとの内訳</Label>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-xs text-ink-muted">
              <th className="w-[30%] pb-1 text-left font-bold">人</th>
              <th className="pb-1 text-right font-bold">払った額</th>
              <th className="pb-1 text-right font-bold">負担額</th>
              <th className="pb-1 text-right font-bold">収支</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map((row) => (
              <tr key={row.id} className={row.id === currentParticipantId ? "font-bold" : ""}>
                {/* 名前は省略せず、長いときは折り返す */}
                <td className="py-1 pr-2 leading-snug wrap-anywhere">{displayNames.get(row.id)}</td>
                <td className="py-1 pl-1.5 text-right whitespace-nowrap amount">{formatYen(row.paid)}</td>
                <td className="py-1 pl-1.5 text-right whitespace-nowrap amount">{formatYen(row.share)}</td>
                <td className={`py-1 pl-1.5 text-right whitespace-nowrap amount ${toneOf(row.balance)}`}>{formatSignedYen(row.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {summary.rounding && <p className="mt-2 text-[13px] text-ink-muted">収支は、100円単位にまるめた金額です</p>}
      </Fold>
    </div>
  );
}
