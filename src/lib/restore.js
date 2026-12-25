// 削除したものを「元に戻す」ときに、ブラウザから送られてくる値のチェック（そのまま信じない）

// 作成日時。なければ undefined（今の日時になる）。おかしな日時や、未来の日時（並び順を操作できてしまう）は null
export function parseRestoredDate(value) {
  if (value === undefined || value === null) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() > Date.now() + 60_000) return null;
  return date;
}
