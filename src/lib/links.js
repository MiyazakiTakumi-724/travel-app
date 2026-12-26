// 人に送るリンク（招待リンク・ゲストの専用リンク）を作る。
// LINE の中のブラウザと、いつものブラウザ（Safari・Chrome）は Cookie が別なので、両方で開くと別の人として扱われてしまう。
// この印を付けると、LINE でリンクを押したときに、いつものブラウザで開く（LINE の公式の決まり。ほかのアプリでは何も起きない）
const OPEN_IN_BROWSER = "openExternalBrowser=1";

// origin（https://〜）が分からないとき（サーバーで描画するとき）は空にする
export const inviteUrl = (origin, inviteToken) => (origin ? `${origin}/invite/${inviteToken}?${OPEN_IN_BROWSER}` : "");

export const personalUrl = (origin, code) => (origin ? `${origin}/g/${code}?${OPEN_IN_BROWSER}` : "");
