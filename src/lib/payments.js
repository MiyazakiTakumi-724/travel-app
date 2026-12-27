// 楽観的更新で、サーバーの応答を待たずに支払い一覧へ変更を反映する
export function applyPaymentChange(payments, change) {
  switch (change.type) {
    case "add":
      return [...payments, ...change.payments];
    case "restore":
      // 作成日時の順に並べ直して、元の位置に戻す
      return [...payments, change.payment].sort(
        (a, b) => new Date(a.createdAt ?? 0) - new Date(b.createdAt ?? 0)
      );
    case "edit":
      return payments.map((payment) =>
        payment.id === change.id ? { ...payment, ...change.changes } : payment
      );
    case "delete":
      return payments.filter((payment) => payment.id !== change.id);
    default:
      return payments;
  }
}

// 新しい支払いのID。送る前に画面側で決めておき、送り直したときに同じ支払いだと分かるようにする（二重の記録を防ぐ）
export function createPaymentId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// 保存できなかった入力を、入力し直してもらうもの（retry）と、もうその必要がないもの（settled）に分けて、1つずつ返す。
// 必要がないのは、返事だけが途切れて実は記録できていた支払いと、ほかの人がもう削除していた支払いの編集
export function sortFailedInputs(failedInputs, payments) {
  const savedIds = new Set(payments.map((payment) => payment.id));
  const isSettled = ({ kind, id }) => savedIds.has(id) === (kind === "add");
  return { retry: failedInputs.find((input) => !isSettled(input)), settled: failedInputs.find(isSettled) };
}

// 支払いを直せるか（編集・削除・「精算に入れない」の切り替え）。記録した人と幹事だけ。画面とサーバーの両方で使う
export function canEditPayment(payment, { id, isOwner }) {
  return Boolean(isOwner) || (Boolean(payment.createdById) && payment.createdById === id);
}

// 支払い記録の絞り込み。payerIds に入っている人の支払いだけにする（空なら全員分）。
// hideExcluded なら、精算に入れない支払いも隠す
export function filterPayments(payments, { payerIds = [], hideExcluded = false } = {}) {
  return payments.filter(
    (payment) => (payerIds.length === 0 || payerIds.includes(payment.payerId)) && !(hideExcluded && payment.excluded)
  );
}
