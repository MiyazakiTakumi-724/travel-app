// 読み込み中に、あとで中身が入る場所を示す板。大きさは置く場所で決める
export default function Skeleton({ className }) {
  return <span aria-hidden="true" className={`block animate-pulse rounded-lg bg-line-soft motion-reduce:animate-none ${className}`} />;
}
