import { isEvenSplit, weightsOf } from "./split";

// 同じニックネームの参加者がいても見分けられるよう、2人目以降に番号を付けた表示名を作る
export function buildDisplayNames(participants) {
  const seen = new Map();
  const names = new Map();
  for (const participant of participants) {
    const count = (seen.get(participant.name) ?? 0) + 1;
    seen.set(participant.name, count);
    names.set(participant.id, count === 1 ? participant.name : `${participant.name}（${count}）`);
  }
  return names;
}

// 精算に入れる支払いだけにする（差し入れなど、「精算に入れない」にした支払いを外す）
export const countedPayments = (payments) => payments.filter((payment) => !payment.excluded);

const totalOf = (payments) => payments.reduce((sum, payment) => sum + payment.amount, 0);

const gcd = (a, b) => (b === 0n ? a : gcd(b, a % b));

// それぞれの正確な負担額を、分母をそろえた分数で求める（分子の並びと、共通の分母）。
// 支払いごとに1円未満を丸めると、件数が増えるほどずれが積み重なるので、最後まで丸めずに足す。
// 小数では誤差が出るため、けた数に上限のない整数（BigInt）で計算する
function exactShares(participants, payments) {
  let numerators = participants.map(() => 0n);
  let denominator = 1n;
  for (const payment of payments) {
    const weights = [...weightsOf(payment, participants).values()].map(BigInt);
    const all = weights.reduce((sum, weight) => sum + weight, 0n);
    const next = (denominator / gcd(denominator, all)) * all;
    numerators = numerators.map((n, index) => n * (next / denominator) + BigInt(payment.amount) * weights[index] * (next / all));
    denominator = next;
  }
  return { numerators, denominator };
}

// それぞれの負担額を1円単位で決める。割り切れない端数（人数 − 1 円まで）は、多く払った人から順に1円ずつ負担する。
// 立て替えた人が数円少なく受け取る形になるので、表示する金額と送金の合計がぴったり合う。
// 割合を変えた支払いがあるときは、負担額がちょうどの円にならない人だけで端数を持つ（負担が「なし」の人には付けない）
function splitShares(participants, allPayments) {
  const payments = countedPayments(allPayments);
  const total = totalOf(payments);
  const { numerators, denominator } = exactShares(participants, payments);
  const shares = new Map(participants.map((p, index) => [p.id, Number(numerators[index] / denominator)]));
  let remainder = total - [...shares.values()].reduce((sum, share) => sum + share, 0);

  const paid = new Map(participants.map((p) => [p.id, 0]));
  for (const payment of payments) {
    if (paid.has(payment.payerId)) paid.set(payment.payerId, paid.get(payment.payerId) + payment.amount);
  }

  const extraIds = [];
  // 多く払った順（同じ額なら参加した順）に、端数を1円ずつ割り当てる
  const byPaid = participants.map((p, index) => ({ id: p.id, index })).sort((a, b) => paid.get(b.id) - paid.get(a.id) || a.index - b.index);
  for (const { id, index } of byPaid) {
    if (remainder === 0) break;
    if (numerators[index] % denominator === 0n) continue;
    shares.set(id, shares.get(id) + 1);
    extraIds.push(id);
    remainder--;
  }
  // 100円単位にまるめた差額を持つ人。退会した人には知らせようがないので、残っている人の中で決める
  const topPayer = byPaid.find(({ index }) => !participants[index].retired) ?? byPaid[0];
  return { total, paid, shares, extraIds, topPayerId: topPayer?.id };
}

const ROUND_UNIT = 100;

// 収支を100円単位にまるめる。払う人は100円未満を切り捨て、受け取る人は切り上げ、その差額は、いちばん多く払った人が
// まとめて持つ（1円の端数と同じ考え方。ほかの人はだれも損をせず、差額は多くても 99円 ×（人数 − 1））。
// rounding は、差額を持つ人とその額。まるめても変わらなければ null
function roundBalances(balances, topPayerId) {
  const rounded = new Map();
  let othersTotal = 0;
  for (const [id, balance] of balances) {
    if (id === topPayerId) continue;
    // 払う人（マイナス）は0に近づき、受け取る人は増える。0 のとき -0 にならないよう 0 を足す
    const value = Math.ceil(balance / ROUND_UNIT) * ROUND_UNIT + 0;
    rounded.set(id, value);
    othersTotal += value;
  }
  const amount = balances.get(topPayerId) + othersTotal;
  return {
    // 参加者の並びは変えない
    balances: new Map([...balances.keys()].map((id) => [id, id === topPayerId ? 0 - othersTotal : rounded.get(id)])),
    rounding: amount === 0 ? null : { id: topPayerId, amount },
  };
}

// 支払いを参加者で割り勘し、誰が誰にいくら払えば精算できるかを計算する
// balances は参加者IDごとの収支（プラス=最終的に受け取る、マイナス=最終的に支払う）。すべて1円単位の整数
// 名前をキーにすると同じニックネームの参加者が1人にまとまってしまうので、必ずIDで集計する。
// roundTo100 なら、収支と送金を100円単位にまるめる（rounding は、その差額を持つ人と額）
export function calculateSettlements(participants, payments, { roundTo100 = false } = {}) {
  if (participants.length === 0) return { transfers: [], balances: new Map(), rounding: null };

  const { paid, shares, topPayerId } = splitShares(participants, payments);
  const exact = new Map(participants.map((p) => [p.id, paid.get(p.id) - shares.get(p.id)]));
  const { balances, rounding } = roundTo100 ? roundBalances(exact, topPayerId) : { balances: exact, rounding: null };

  const creditors = [];
  const debtors = [];
  for (const [id, balance] of balances) {
    if (balance > 0) creditors.push({ id, amount: balance });
    else if (balance < 0) debtors.push({ id, amount: -balance });
  }
  creditors.sort((a, b) => b.amount - a.amount);
  debtors.sort((a, b) => b.amount - a.amount);

  // 払う額が大きい人から、受け取る額が大きい人へ順に送る
  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amount = Math.min(debtor.amount, creditor.amount);
    transfers.push({ from: debtor.id, to: creditor.id, amount });

    debtor.amount -= amount;
    creditor.amount -= amount;
    if (debtor.amount === 0) i++;
    if (creditor.amount === 0) j++;
  }

  return { transfers, balances, rounding };
}

// 精算タブのレシートに出す内訳（支払いの合計・1人あたり・メンバーごとの収支・送金）をまとめて計算する。
// share は、みんなで同じに割る支払い（evenTotal）の1人あたり、unevenPayments は人ごとに割合を変えた支払い。
// remainder は割り切れなかった端数、extraIds は端数を1円ずつ負担する人。
// excludedCount・excludedTotal は、精算に入れない支払いの件数と金額。
// roundTo100 なら収支と送金だけを100円単位にし、rounding に差額を持つ人と額を入れる（負担額は1円単位のまま）
export function summarizeSettlement(participants, payments, options) {
  const counted = countedPayments(payments);
  const excluded = payments.filter((payment) => payment.excluded);
  const excludedCount = excluded.length;
  const excludedTotal = totalOf(excluded);
  if (participants.length === 0) {
    return {
      count: counted.length,
      total: 0,
      excludedCount,
      excludedTotal,
      evenTotal: 0,
      share: 0,
      unevenPayments: [],
      remainder: 0,
      extraIds: [],
      rounding: null,
      rows: [],
      transfers: [],
    };
  }
  const unevenPayments = counted.filter((payment) => !isEvenSplit(payment, participants));
  const evenTotal = totalOf(counted) - totalOf(unevenPayments);
  const { total, paid, shares, extraIds } = splitShares(participants, payments);
  const { transfers, balances, rounding } = calculateSettlements(participants, payments, options);

  return {
    count: counted.length,
    total,
    excludedCount,
    excludedTotal,
    evenTotal,
    share: Math.floor(evenTotal / participants.length),
    unevenPayments,
    remainder: extraIds.length,
    extraIds,
    rounding,
    rows: participants.map((participant) => ({
      id: participant.id,
      paid: paid.get(participant.id),
      share: shares.get(participant.id),
      balance: balances.get(participant.id),
    })),
    transfers,
  };
}
