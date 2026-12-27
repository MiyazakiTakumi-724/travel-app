"use client";
import { useCallback, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { addPayment, deletePayment, deleteProject, editPayment, editProject, restorePayment, setPaymentExcluded, setRoundTo100 } from "./actions";
import Modal, { ModalActions } from "@/components/Modal";
import { useConfirm } from "@/components/ConfirmDialog";
import ProjectFormFields from "@/components/ProjectFormFields";
import { CloseIcon, CalendarIcon, ListIcon, PlusIcon, ReceiptIcon, UsersIcon } from "@/components/icons";
import { primaryButtonClass, secondaryButtonClass, textButtonClass } from "@/components/ui";
import { formatTripPeriod, formatYen } from "@/lib/format";
import ScheduleSection from "./ScheduleSection";
import SettlementReceipt from "./SettlementReceipt";
import MembersPanel from "./MembersPanel";
import PaymentFormModal from "./PaymentFormModal";
import PaymentRow from "./PaymentRow";
import InviteLinkBox from "./InviteLinkBox";
import { buildDisplayNames, calculateSettlements, countedPayments } from "@/lib/settlement";
import { applyPaymentChange, canEditPayment, createPaymentId, filterPayments, sortFailedInputs } from "@/lib/payments";
import { parsePaymentForm } from "@/lib/paymentInput";
import { isEvenSplit } from "@/lib/split";
import { useAutoRefresh } from "@/lib/useAutoRefresh";
import { runServerAction } from "@/lib/runServerAction";
import { myScheduleTodo } from "@/lib/schedule";
import { wordsOf } from "@/lib/projectKind";

// 日程タブに付ける赤い点（自分がやることがあるとき）
function TodoDot() {
  return (
    <>
      <span aria-hidden="true" className="absolute top-1.5 right-[calc(50%-18px)] size-2.5 rounded-full border-2 border-paper bg-pay" />
      <span className="sr-only">（やることがあります）</span>
    </>
  );
}

// 表示するタブ一覧（PC・スマホ共通の4タブ）
const TABS = [
  { id: "schedule", label: "日程", Icon: CalendarIcon },
  { id: "payments", label: "支払い", Icon: ListIcon },
  { id: "settle", label: "精算", Icon: ReceiptIcon },
  { id: "members", label: "メンバー", Icon: UsersIcon },
];

export default function PaymentsClient({ project, currentParticipantId, isOwner, isGuest = false }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const words = wordsOf(project);

  // 開いているタブ。URL（?tab=）にも残して、再読み込みしても同じタブに戻れるようにする。
  // 指定がなければ、日程を調整中なら日程調整、日程が決まっていれば支払いから始める
  const [tab, setTab] = useState(() => {
    const fromUrl = searchParams.get("tab");
    if (TABS.some((t) => t.id === fromUrl)) return fromUrl;
    const isScheduling = !project.startDate && !project.endDate && Boolean(project.days);
    return isScheduling ? "schedule" : "payments";
  });
  const selectTab = (id, { preserveScroll = false } = {}) => {
    setTab(id);
    window.history.replaceState(null, "", `?tab=${id}`);
    if (!preserveScroll) window.scrollTo({ top: 0 });
  };
  const handleTabKeyDown = (event, index) => {
    let nextIndex = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const tabs = event.currentTarget.parentElement?.querySelectorAll('[role="tab"]');
    tabs?.[nextIndex]?.focus();
    selectTab(TABS[nextIndex].id, { preserveScroll: true });
  };

  // 支払いを記録するシートを開いているか
  const [isOpen, setIsOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [isEditingProject, setIsEditingProject] = useState(false);
  const [editProjectError, setEditProjectError] = useState("");
  // PCのヘッダーの「メンバーを招待」で開くシート
  const [isInviting, setIsInviting] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [busyCount, setBusyCount] = useState(0);
  const [confirmDialog, confirm] = useConfirm();
  // 保存中に読み直すと楽観的更新の表示が揺れるので、子コンポーネントの操作中も含めて止める
  useAutoRefresh({ paused: isPending || busyCount > 0 });
  // 直前に削除した支払い。「元に戻す」を出している間だけ持つ
  const [deletedPayment, setDeletedPayment] = useState(null);

  useEffect(() => {
    if (!deletedPayment) return;
    const timer = setTimeout(() => setDeletedPayment(null), 6000);
    return () => clearTimeout(timer);
  }, [deletedPayment]);

  // Google への引き継ぎから戻ってきたときの結果（?claim=）。読み込み直したときにまた出ないよう、URL からは消す
  const [claimResult] = useState(() => searchParams.get("claim"));
  useEffect(() => {
    if (!claimResult) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("claim");
    window.history.replaceState(null, "", url);
  }, [claimResult]);

  // 保存に失敗したときのメッセージ。楽観的更新の表示は自動で元に戻るので、何が起きたかを知らせる
  const [saveError, setSaveError] = useState(
    claimResult === "conflict" ? "このGoogleアカウントは、すでにこのプロジェクトのメンバーです。ゲストの分は引き継げませんでした" : ""
  );

  useEffect(() => {
    if (!saveError) return;
    const timer = setTimeout(() => setSaveError(""), 6000);
    return () => clearTimeout(timer);
  }, [saveError]);

  const track = async (fn) => {
    setBusyCount((count) => count + 1);
    try {
      return await fn();
    } finally {
      setBusyCount((count) => Math.max(0, count - 1));
    }
  };

  // Server Action を呼び、失敗したらメッセージを出す。成功したかどうかを返す
  const save = async (action) => {
    const result = await track(() => runServerAction(action));
    if (result.error) setSaveError(result.error);
    return !result.error;
  };

  // サーバーの返事を待たずに支払い一覧へ先に反映する。処理が終わると最新のデータに置き換わる
  const [payments, applyOptimistic] = useOptimistic(project.payments, applyPaymentChange);

  // 保存できなかった支払いの入力。通信が切れたときなどに打ち直さなくて済むよう、入力した内容のままシートを開き直す
  const [failedInputs, setFailedInputs] = useState([]);
  const { retry, settled } = sortFailedInputs(failedInputs, project.payments);
  const dropFailedInput = (input) => setFailedInputs((current) => current.filter((item) => item !== input));

  // kind は "add"（記録）か "edit"（編集）
  const submitPayment = (kind, id, formData) => {
    const values = parsePaymentForm(formData).data;
    startTransition(async () => {
      applyOptimistic(
        kind === "add" ? { type: "add", payments: [{ id: `pending-${id}`, createdById: currentParticipantId, ...values }] } : { type: "edit", id, changes: values }
      );
      const { error } = await track(() =>
        runServerAction(() => (kind === "add" ? addPayment(project.id, formData, id) : editPayment(project.id, id, formData)))
      );
      if (error) setFailedInputs((current) => [...current, { kind, id, values, error }]);
    });
  };

  const handleAddPayment = (formData) => {
    setIsOpen(false);
    submitPayment("add", createPaymentId(), formData);
  };

  const handleEditPayment = (formData) => {
    // React Compiler が依存値として描画時に読むので、編集中でないとき（null）でも落ちないようにする
    const paymentId = editingPayment?.id;
    setEditingPayment(null);
    submitPayment("edit", paymentId, formData);
  };

  const handleRetry = (formData) => {
    if (!retry) return;
    dropFailedInput(retry);
    submitPayment(retry.kind, retry.id, formData);
  };

  // 確認ダイアログは出さずにすぐ消し、代わりに「元に戻す」を数秒間表示する
  const handleDeletePayment = () => {
    const payment = editingPayment;
    if (!payment) return;
    setEditingPayment(null);
    setDeletedPayment(payment);
    startTransition(async () => {
      applyOptimistic({ type: "delete", id: payment.id });
      // 削除に失敗したら「元に戻す」は出さない（消えていないので）
      if (!(await save(() => deletePayment(project.id, payment.id)))) setDeletedPayment(null);
    });
  };

  const handleUndoDelete = () => {
    const payment = deletedPayment;
    if (!payment) return;
    setDeletedPayment(null);
    startTransition(async () => {
      applyOptimistic({ type: "restore", payment });
      await save(() => restorePayment(project.id, payment));
    });
  };

  const handleToggleExcluded = (paymentId, excluded) => {
    startTransition(async () => {
      applyOptimistic({ type: "edit", id: paymentId, changes: { excluded } });
      await save(() => setPaymentExcluded(project.id, paymentId, excluded));
    });
  };

  // 送金額を100円単位にまるめるか（幹事だけが切り替えられる）
  const [roundTo100, applyOptimisticRound] = useOptimistic(Boolean(project.roundTo100));
  const handleToggleRound = (next) => {
    startTransition(async () => {
      applyOptimisticRound(next);
      await save(() => setRoundTo100(project.id, next));
    });
  };

  const closeEditProject = () => {
    setIsEditingProject(false);
    setEditProjectError("");
  };

  const handleEditProject = (formData) => {
    setEditProjectError("");
    startTransition(async () => {
      // 失敗したときは入力した内容が消えないよう、シートを開いたままメッセージを出す
      const result = await track(() => runServerAction(() => editProject(project.id, formData)));
      if (result.error) {
        setEditProjectError(result.error);
        return;
      }
      setIsEditingProject(false);
    });
  };

  const handleDeleteProject = async () => {
    const ok = await confirm({
      title: `「${project.title}」を削除しますか？`,
      message: `支払い記録・日程・${words.itinerary}もすべて削除され、元に戻せません。`,
      confirmLabel: "削除する",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      if (await save(() => deleteProject(project.id))) router.push(isGuest ? "/" : "/projects");
    });
  };

  const displayNames = buildDisplayNames(project.participants);
  // 退会した人を除いたメンバーの人数
  const activeMemberCount = project.participants.filter((p) => !p.retired).length;
  // 日程調整で自分がやること（行ける日の提出・仮決定・○×の回答）があれば、日程タブに印を付ける
  const scheduleTodo = myScheduleTodo(project, project.participants, currentParticipantId, isOwner);
  const { balances } = calculateSettlements(project.participants, payments, { roundTo100 });

  const myBalance = balances.get(currentParticipantId) ?? 0;
  // 支払い記録の絞り込み（支払った人で見る。複数人を選べ、だれも選ばなければ全員分）
  const [payerFilter, setPayerFilter] = useState([]);
  const togglePayerFilter = (id) =>
    setPayerFilter((current) => (current.includes(id) ? current.filter((p) => p !== id) : [...current, id]));
  const filterScrollerRef = useRef(null);
  const [filterFade, setFilterFade] = useState({ left: false, right: false });
  const updateFilterFade = useCallback(() => {
    const el = filterScrollerRef.current;
    if (!el) return;
    const next = {
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    };
    setFilterFade((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  }, []);

  useEffect(() => {
    const el = filterScrollerRef.current;
    if (!el) return;
    const rafId = window.requestAnimationFrame(updateFilterFade);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateFilterFade) : null;
    observer?.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [updateFilterFade, tab, project.participants.length, payments.length]);

  // 精算に入れない支払い（差し入れなど）を、一覧から隠すか
  const [hideExcluded, setHideExcluded] = useState(false);
  const hasExcluded = payments.some((payment) => payment.excluded);
  const visiblePayments = filterPayments(payments, { payerIds: payerFilter, hideExcluded });
  const isFiltered = payerFilter.length > 0;
  // 直せるのは、自分が記録した支払いだけ（幹事は全部）
  const canEdit = (payment) => canEditPayment(payment, { id: currentParticipantId, isOwner });
  const canEditAny = visiblePayments.some(canEdit);
  const canEditAll = visiblePayments.every(canEdit);
  // 精算レシートの合計と合うよう、精算に入れない支払いは足さない
  const totalAmount = countedPayments(visiblePayments).reduce((sum, payment) => sum + payment.amount, 0);

  const balanceLabel =
    myBalance > 0 ? "あなたが受け取る金額" : myBalance < 0 ? "あなたが支払う金額" : "あなたの精算";
  const barBalanceClass =
    myBalance > 0 ? "text-primary-light" : myBalance < 0 ? "text-pay-light" : "text-line-soft";

  return (
    <div className="flex min-h-screen flex-col">
      {/* スマホアプリと同じく、戻るは左上・プロジェクトの操作は右上に置く */}
      <header className="mx-auto flex w-full max-w-280 items-center justify-between gap-2 px-2.5 pt-2 sm:px-6 sm:pt-4">
        {/* ゲストはマイプロジェクトを使えないので、トップに戻す */}
        <Link
          href={isGuest ? "/" : "/projects"}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-[15px] font-bold text-primary transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-primary">
          <span aria-hidden="true" className="text-xl leading-none">‹</span>
          {isGuest ? "トップ" : "一覧"}
        </Link>
        {isOwner && (
          <div className="flex">
            <button
              onClick={() => {
                setEditProjectError("");
                setIsEditingProject(true);
              }}
              disabled={isPending}
              className={`${textButtonClass} hover:text-primary`}>
              編集
            </button>
            <button
              onClick={handleDeleteProject}
              disabled={isPending}
              className={`${textButtonClass} hover:text-pay`}>
              削除
            </button>
          </div>
        )}
      </header>

      <main className="mx-auto flex w-full max-w-280 flex-1 flex-col gap-6 px-5 pt-2 pb-12 sm:gap-8 sm:px-6 sm:pt-6">
        <div className="flex flex-wrap items-end justify-between gap-4 sm:gap-6">
          <div className="flex min-w-0 flex-col gap-1.5">
            {/* スマホでは小さめにして、すぐ下の中身が最初の画面に入るようにする */}
            <h1 className="min-w-0 wrap-break-word heading text-[clamp(26px,5vw,42px)] leading-tight">
              {project.title}
            </h1>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm font-normal text-ink-sub sm:text-base">
              <span>{project.destination || `${words.place}未定`}</span>
              <span>{formatTripPeriod(project)}</span>
            </div>
          </div>

          {/* PCは、どのタブからでも招待できるよう、ヘッダーにも置く（スマホは「メンバー」タブ） */}
          <div className="flex flex-wrap gap-3 max-lg:hidden">
            <button onClick={() => setIsInviting(true)} className={`${secondaryButtonClass} min-h-12 text-[15px]`}>
              <UsersIcon />
              メンバーを招待
            </button>
            <button
              onClick={() => setIsOpen(true)}
              className={`${primaryButtonClass} min-h-12 text-[15px]`}>
              <PlusIcon />
              支払いを記録
            </button>
          </div>
        </div>

        {/* PC用の切り替え（スマホは画面下のタブ） */}
        <div role="tablist" aria-label="表示の切り替え" className="grid w-fit grid-cols-4 rounded-xl bg-paper p-1 max-lg:hidden">
          {TABS.map(({ id, label, Icon }, index) => {
            const selected = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`desktop-tab-${id}`}
                aria-selected={selected}
                aria-controls={`panel-${id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className="relative inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 text-[15px] font-bold text-ink-sub transition-colors hover:text-ink aria-selected:text-primary focus-visible:outline-2 focus-visible:outline-primary">
                <Icon />
                {label}
                {id === "schedule" && scheduleTodo && (
                  <>
                    <span aria-hidden="true" className="size-2 rounded-full bg-pay" />
                    <span className="sr-only">（やることがあります）</span>
                  </>
                )}
                {selected && (
                  <span aria-hidden="true" className="absolute inset-x-3 bottom-0 border-b-[3px] border-primary" />
                )}
              </button>
            );
          })}
        </div>

        <section id="panel-schedule" role="tabpanel" aria-label="日程" className={tab === "schedule" ? "" : "hidden"}>
          {/* メンバーが自分だけのうちは、まず招待するよう案内する（行ける日を集める前に、みんなを呼ぶ） */}
          {activeMemberCount <= 1 && (
            <div className="mb-8 flex flex-col gap-3 rounded-xl border-2 border-dashed border-line-dashed px-4.5 py-4">
              <div>
                <p className="font-bold">{words.inviteFirst}</p>
                <p className="phrase mt-0.5 text-sm leading-relaxed text-ink-sub">
                  まだメンバーがあなただけです。{words.inviteFirstNote}
                </p>
              </div>
              <InviteLinkBox project={project} />
            </div>
          )}
          <ScheduleSection
            project={project}
            currentParticipantId={currentParticipantId}
            isOwner={isOwner}
            displayNames={displayNames}
            save={save}
          />
        </section>

        <section id="panel-settle" role="tabpanel" aria-label="精算" className={tab === "settle" ? "" : "hidden"}>
          <SettlementReceipt
            participants={project.participants}
            payments={payments}
            displayNames={displayNames}
            currentParticipantId={currentParticipantId}
            roundTo100={roundTo100}
            onToggleRound={isOwner ? handleToggleRound : undefined}
            onRecord={() => setIsOpen(true)}
          />
        </section>

        <section
          id="panel-payments"
          role="tabpanel"
          aria-labelledby="payments-heading"
          className={tab === "payments" ? "flex w-full max-w-2xl flex-col gap-3.5" : "hidden"}>
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="payments-heading" className="text-xl font-bold">支払い記録</h2>
            <span className="text-sm text-ink-sub">
              {isFiltered && `${visiblePayments.length}件・`}合計 {formatYen(totalAmount)}
            </span>
          </div>

          {payments.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs text-ink-muted">支払った人で絞り込み（複数選べます）</p>
              {/* 支払った人で絞り込む。複数人を選べる。「全員」で選択をすべて外す */}
              <div
                ref={filterScrollerRef}
                role="group"
                aria-label="支払った人で絞り込む"
                onScroll={updateFilterFade}
                className={`fade-scroller -mx-5 flex gap-2 overflow-x-auto px-5 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 ${
                  filterFade.left ? "has-more-left" : ""
                } ${filterFade.right ? "has-more-right" : ""}`}>
                {[{ id: null, name: "全員" }, ...project.participants.map((p) => ({ id: p.id, name: displayNames.get(p.id) }))].map(
                  (option) => (
                    <button
                      key={option.id ?? "all"}
                      type="button"
                      aria-pressed={option.id === null ? payerFilter.length === 0 : payerFilter.includes(option.id)}
                      onClick={(event) => {
                        if (option.id === null) setPayerFilter([]);
                        else togglePayerFilter(option.id);
                        event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
                      }}
                      className="inline-flex min-h-11 shrink-0 items-center rounded-full border-[1.5px] border-[#6497B3] bg-paper px-3.5 text-sm font-bold whitespace-nowrap text-ink-sub transition-colors aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white focus-visible:outline-2 focus-visible:outline-primary">
                      {option.name}
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {payments.length === 0 ? (
            <button
              onClick={() => setIsOpen(true)}
              className="flex min-h-45 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-dashed font-bold text-primary transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-primary">
              <PlusIcon size={24} />
              最初の支払いを記録
            </button>
          ) : visiblePayments.length === 0 ? (
            <div className="flex flex-col items-center gap-1 rounded-xl bg-paper px-6 py-8 text-center">
              <p className="font-bold">条件に合う支払いはありません</p>
              <button
                onClick={() => {
                  setPayerFilter([]);
                  setHideExcluded(false);
                }}
                className={`${textButtonClass} hover:text-primary`}>
                絞り込みをやめる
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-sky-ground rounded-xl bg-paper">
              {visiblePayments.map((payment) => (
                <PaymentRow
                  key={payment.id}
                  payment={payment}
                  payerName={displayNames.get(payment.payerId) ?? "不明"}
                  isUneven={!isEvenSplit(payment, project.participants)}
                  canEdit={canEdit(payment)}
                  hasCheckColumn={canEditAny}
                  onEdit={setEditingPayment}
                  onToggleExcluded={handleToggleExcluded}
                />
              ))}
            </ul>
          )}

          {payments.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <div className="phrase text-xs leading-relaxed text-ink-muted">
                {canEditAny && <p>差し入れなどは、左のチェックを付けると精算から外せます。</p>}
                {!canEditAll && <p>支払いを直せるのは、記録した人と幹事だけです。</p>}
              </div>
              {hasExcluded && (
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-ink-sub">
                  <input
                    type="checkbox"
                    checked={hideExcluded}
                    onChange={(event) => setHideExcluded(event.target.checked)}
                    className="size-4.5 accent-primary"
                  />
                  精算に入れない支払いを隠す
                </label>
              )}
            </div>
          )}
        </section>

        <MembersPanel
          className={tab === "members" ? "flex w-full max-w-2xl flex-col gap-3.5" : "hidden"}
          project={project}
          displayNames={displayNames}
          payments={payments}
          currentParticipantId={currentParticipantId}
          isOwner={isOwner}
          isGuest={isGuest}
          claimResult={claimResult}
          track={track}
        />
      </main>

      {/* スマホ用の下部。自分の収支と「記録」ボタンのバー、その下にタブ（PCでは出さない） */}
      <div className="sticky bottom-0 z-20 lg:hidden">
        <div className={`bg-ink text-white ${tab === "schedule" ? "hidden" : ""}`}>
          <div className="mx-auto flex w-full max-w-280 items-center justify-between gap-3 px-5 py-2.5 sm:px-6">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-xs font-bold text-line-soft">{balanceLabel}</span>
              {/* 「支払う金額」「受け取る金額」と書いてあるので、金額に＋−は付けない */}
              <span className={`amount text-[24px] leading-none ${barBalanceClass}`}>{formatYen(Math.abs(myBalance))}</span>
            </div>
            <button
              onClick={() => setIsOpen(true)}
              className={`${primaryButtonClass} min-h-11 shrink-0 rounded-full px-5 text-[15px]`}>
              <PlusIcon />
              支払い記録
            </button>
          </div>
        </div>
        <nav
          role="tablist"
          aria-label="表示の切り替え"
          className="grid grid-cols-4 border-t border-line-soft bg-paper pb-[env(safe-area-inset-bottom)]">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              onClick={() => selectTab(id)}
              className="relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-ink-faint transition-colors aria-selected:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
              <Icon size={22} />
              {label}
              {id === "schedule" && scheduleTodo && <TodoDot />}
            </button>
          ))}
        </nav>
      </div>

      {isOpen && (
        <PaymentFormModal
          title="支払いを記録"
          participants={project.participants}
          displayNames={displayNames}
          defaultPayerId={currentParticipantId}
          memoExample={words.memoExample}
          onSubmit={handleAddPayment}
          onCancel={() => setIsOpen(false)}
          isPending={isPending}
          submitLabel="記録する"
        />
      )}

      {editingPayment && (
        <PaymentFormModal
          title="支払いを編集"
          participants={project.participants}
          displayNames={displayNames}
          defaultValues={editingPayment}
          memoExample={words.memoExample}
          onSubmit={handleEditPayment}
          onCancel={() => setEditingPayment(null)}
          onDelete={handleDeletePayment}
          isPending={isPending}
          submitLabel="更新する"
        />
      )}

      {/* 保存できなかった入力。ほかのシートを開いているときは、閉じるまで待つ */}
      {retry && !isOpen && !editingPayment && !isEditingProject && !isInviting && (
        <PaymentFormModal
          key={retry.id}
          title={retry.kind === "add" ? "支払いを記録" : "支払いを編集"}
          participants={project.participants}
          displayNames={displayNames}
          defaultValues={retry.values}
          memoExample={words.memoExample}
          onSubmit={handleRetry}
          onCancel={() => dropFailedInput(retry)}
          isPending={isPending}
          submitLabel={retry.kind === "add" ? "記録する" : "更新する"}
          error={retry.error}
        />
      )}

      {/* 画面下のお知らせ（保存の失敗・削除の取り消し）。スマホでは下部バーとタブの上に出す */}
      {(saveError || settled || deletedPayment) && (
        <div className="fixed inset-x-4 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md flex-col gap-2 lg:bottom-8">
          {saveError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl bg-pay py-2 pr-2 pl-4.5 text-sm font-bold text-white shadow-[0_12px_28px_rgb(16_53_74/0.35)]">
              <span className="min-w-0 py-1.5">{saveError}</span>
              <button
                onClick={() => setSaveError("")}
                aria-label="閉じる"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">
                <CloseIcon />
              </button>
            </div>
          )}
          {settled && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl bg-ink py-2 pr-2 pl-4.5 text-sm font-bold text-white shadow-[0_12px_28px_rgb(16_53_74/0.35)]">
              <span className="min-w-0 py-1.5 wrap-anywhere">
                {settled.kind === "add"
                  ? `「${settled.values.memo || "支払い"}」は、さきほどの送信で記録できていました。一覧で内容を確かめてください`
                  : `「${settled.values.memo || "支払い"}」は、すでに削除されています。保存できませんでした`}
              </span>
              <button
                onClick={() => dropFailedInput(settled)}
                aria-label="閉じる"
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">
                <CloseIcon />
              </button>
            </div>
          )}
          {deletedPayment && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-xl bg-ink py-2 pr-2 pl-4.5 text-sm text-white shadow-[0_12px_28px_rgb(16_53_74/0.35)]">
              <span className="min-w-0 truncate">
                「{deletedPayment.memo || `${displayNames.get(deletedPayment.payerId)}の支払い`}」を削除しました
              </span>
              <button
                onClick={handleUndoDelete}
                className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-3.5 font-bold text-primary-light transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-primary-light">
                元に戻す
              </button>
            </div>
          )}
        </div>
      )}

      {confirmDialog}

      {isInviting && (
        <Modal
          title="メンバーを招待"
          description={words.inviteNote}
          onClose={() => setIsInviting(false)}>
          <InviteLinkBox project={project} />
        </Modal>
      )}

      {isEditingProject && (
        <Modal title="プロジェクトを編集" onClose={closeEditProject}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              handleEditProject(new FormData(event.currentTarget));
            }}
            className="flex flex-col gap-5">
            <ProjectFormFields project={project} />
            {editProjectError && (
              <p role="alert" className="rounded-lg bg-[#FCECE8] px-4 py-3 text-sm font-bold text-pay">
                {editProjectError}
              </p>
            )}
            <ModalActions
              submitLabel="更新する"
              onCancel={closeEditProject}
              disabled={isPending}
            />
          </form>
        </Modal>
      )}
    </div>
  );
}
