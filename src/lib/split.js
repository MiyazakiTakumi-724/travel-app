// 詳細割り勘の割合。「ふつう」を100とし、人ごとに変えられる
export const NORMAL_WEIGHT = 100;
export const WEIGHTS = [
  { value: 0, label: "なし" },
  { value: 50, label: "半分" },
  { value: NORMAL_WEIGHT, label: "ふつう" },
  { value: 150, label: "1.5倍" },
  { value: 200, label: "2倍" },
];

export const isWeight = (value) => WEIGHTS.some((weight) => weight.value === value);

// 割合を選んでいない人の割合。お酒代なら、お酒を飲まない人は「なし」
export const defaultWeight = (participant, { alcohol }) => (alcohol && participant.noAlcohol ? 0 : NORMAL_WEIGHT);

// 参加者それぞれの割合（参加者のID → 割合）。payment.weights で選んである人は、そちらを使う
export function chosenWeights(payment, participants) {
  return new Map(participants.map((p) => [p.id, payment.weights?.[p.id] ?? defaultWeight(p, payment)]));
}

// 負担する人が1人もいないか（全員が「なし」）
export const isNobodyPaying = (payment, participants) => [...chosenWeights(payment, participants).values()].every((weight) => weight === 0);

// 計算に使う割合。記録したあとにメンバーが抜けたり、全員がお酒を飲まない人になったりして、
// 負担する人がいなくなった支払いは、全員で同じに割る（立て替えた人だけが損をしないように）
export function weightsOf(payment, participants) {
  if (isNobodyPaying(payment, participants)) return new Map(participants.map((p) => [p.id, NORMAL_WEIGHT]));
  return chosenWeights(payment, participants);
}

// 全員が同じ割合か
export const isEvenSplit = (payment, participants) => new Set(weightsOf(payment, participants).values()).size <= 1;

// 割り方の説明「はなこ・鈴木 なし／部長 2倍」。ふつうの人は省き、全員が同じなら空にする
export function describeSplit(payment, participants, nameOf) {
  if (isEvenSplit(payment, participants)) return "";
  const weights = weightsOf(payment, participants);
  return WEIGHTS.filter(({ value }) => value !== NORMAL_WEIGHT)
    .map(({ value, label }) => ({ label, names: participants.filter((p) => weights.get(p.id) === value).map((p) => nameOf(p.id)) }))
    .filter(({ names }) => names.length > 0)
    .map(({ label, names }) => `${names.join("・")} ${label}`)
    .join("／");
}
