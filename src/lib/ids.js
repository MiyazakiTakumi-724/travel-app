// ブラウザから送られてきた ID のチェック。
// Server Action の引数には、文字列だけでなくオブジェクトも送れる。{ not: "" } のような値をそのまま Prisma の where に
// 渡すと検索条件として働き、ほかの人のデータまで当てはまってしまう（undefined は条件そのものが消える）。
// そのため、DB を検索する前に、ID の形をした文字列（英数字と - _ だけ。cuid など）かを必ず確かめる
export function isId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}
