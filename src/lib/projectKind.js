// プロジェクトの種類。「その他」は、バーベキューや飲み会など、1日だけの集まりに使う
export const PROJECT_KINDS = [
  { id: "trip", label: "旅行", hint: "日帰りや、泊まりの旅行に。" },
  { id: "other", label: "その他", hint: "バーベキューや食事会など、1日だけの集まりに。" },
];

export const isProjectKind = (kind) => PROJECT_KINDS.some((k) => k.id === kind);

// 1日だけの集まりか（日数や「〇日目」を出さない）
export const isOneDay = (project) => project?.kind === "other";

const WORDS = {
  trip: {
    titleExample: "例：沖縄旅行",
    place: "目的地",
    placeExample: "例：那覇",
    startDate: "出発日",
    itinerary: "旅行の予定",
    itineraryNote: "集合時間や行きたい場所など、メンバーみんなで書き込めます。",
    memoExample: "例：夕食、レンタカー",
    // 日程調整を始めるのに、幹事が入れるもの
    scheduleInputs: "旅行の日数と行ける日を聞く期間",
    inviteFirst: "まずは友達を招待しましょう",
    inviteFirstNote: "招待リンクを送ると、友達が参加して行ける日を出せるようになります。",
    inviteNote: "招待リンクを送ると、友達がGoogleでログインするか、ゲストとしてメンバーになれます。",
    inviteTitle: (title) => `「${title}」に参加しよう`,
    inviteMessage: (title) => `旅行清算アプリの「${title}」に参加してください`,
  },
  // 友達どうしとは限らないので、かしこまった場でも使える言い方にする
  other: {
    titleExample: "例：バーベキュー",
    place: "場所",
    placeExample: "例：中央公園",
    startDate: "日にち",
    itinerary: "当日の予定",
    itineraryNote: "集合時間や持ち物など、メンバーみんなで書き込めます。",
    memoExample: "例：食材、炭",
    scheduleInputs: "行ける日を聞く期間",
    inviteFirst: "まずは参加する人を招待しましょう",
    inviteFirstNote: "招待リンクを送ると、ほかの人も参加できるようになります。",
    inviteNote: "招待リンクを受け取った人は、Googleでログインするか、ゲストとしてメンバーになれます。",
    inviteTitle: (title) => `「${title}」へのご招待`,
    inviteMessage: (title) => `「${title}」へのご招待です。リンクから参加できます（旅行清算アプリ）`,
  },
};

// 種類に合わせた画面の言葉。知らない種類のときは、旅行の言葉を使う
export const wordsOf = (project) => WORDS[project?.kind] ?? WORDS.trip;
