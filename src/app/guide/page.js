import Link from "next/link";
import { auth } from "@/auth";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { formatYen } from "@/lib/format";

export const metadata = {
  title: "使い方 | 旅行清算アプリ",
};

// 精算のしかたの説明に使う計算例（トップページ・README と同じ、沖縄旅行を4人で76,000円）
const SHARE = 19000;
// この例の送金（払う額が大きい人から、受け取る額が大きい人へ）
const transfersExample = [
  ["じろう", "あきら", 19000],
  ["はなこ", "あきら", 2000],
  ["はなこ", "ゆうき", 11000],
];
const example = [
  ["あきら", 40000],
  ["ゆうき", 30000],
  ["はなこ", 6000],
  ["じろう", 0],
];

// 画面のボタンや項目の名前。カギ括弧と濃い文字色で示す
// 短い名前は途中で改行しない（「編 / 集」のように切れないように）。長い名前は、はみ出さないよう折り返してよい
function UI({ children }) {
  const short = String(children).length <= 12;
  return <span className={`text-ink ${short ? "whitespace-nowrap" : ""}`}>「{children}」</span>;
}

// とくに大事なこと。見出しの太字と紛れないよう、赤いアンダーラインで示す
function Em({ children }) {
  return <span className="text-ink underline decoration-pay/70 decoration-2 underline-offset-[5px]">{children}</span>;
}

// 画面が広い環境（PC）でだけ出す補足（狭い画面では少し簡単にして、ページを短くする）。
// プロジェクト画面が PC 表示に切り替わる幅（lg）に合わせる
function Pc({ children }) {
  return <span className="max-lg:hidden">{children}</span>;
}

// ステップの中の小見出し
function Sub({ children }) {
  return <h3 className="mt-4 mb-1 text-[15px] font-bold text-ink md:mt-5 md:text-base">{children}</h3>;
}

// 覚えておくと便利なこと
function Tip({ children }) {
  return (
    <p className="mt-3 rounded-lg bg-sky-ground px-3.5 py-2.5 text-sm leading-relaxed">
      <b className="mr-1.5 text-primary">ポイント</b>
      {children}
    </p>
  );
}

// 気をつけること
function Caution({ children }) {
  return (
    <p className="mt-3 rounded-lg bg-[#FCECE8] px-3.5 py-2.5 text-sm leading-relaxed">
      <b className="mr-1.5 text-pay">注意</b>
      {children}
    </p>
  );
}

const steps = [
  {
    id: "login",
    title: "はじめる（Googleかゲスト）",
    body: (
      <>
        <p>
          複数の旅行を一覧で管理したり端末を変えて使うならGoogle、アカウントなしで1つの旅行だけ手軽に使うならゲストが向いています。
        </p>

        <Sub>Googleで始める</Sub>
        <p>
          トップページの<UI>Googleでログイン</UI>を押します。はじめてのときは、メンバーに表示するニックネーム（10文字まで）を決めます。参加しているプロジェクトは、マイプロジェクトからいつでも開けます。
        </p>

        <Sub>ゲストで始める（アカウントなし）</Sub>
        <p>
          トップページの<UI>ゲストでプロジェクトを作成</UI>から作るか、招待リンクを開いて<UI>ゲストとして参加</UI>を押します。ニックネームだけで使えます。
        </p>
        <ul className="mt-2 list-disc pl-5">
          <li>
            参加・作成すると<Em>復帰用コード</Em>（例：<span className="whitespace-nowrap">K7QM3-XRP4N</span>）と<Em>専用リンク</Em>が出ます。別の端末から戻るときに使うので、必ず控えておきます（専用リンクをLINEのKeepメモや自分のメモに送っておくと、あとから開くときに便利です）。
          </li>
          <li>
            同じブラウザなら、次からはトップページの<UI>このブラウザで参加中のプロジェクト</UI>からコードなしで開けます。
          </li>
        </ul>
        <Caution>復帰用コードと専用リンクを知っている人は、あなたとして操作できます。人には教えないでください。</Caution>

        <Sub>ゲストであとから戻る・Googleへ引き継ぐ</Sub>
        <ul className="mt-1 list-disc pl-5">
          <li>
            別のスマホやブラウザでは、トップページの<UI>復帰用コードで戻る</UI>にコードを入れるか、専用リンクを開きます。
          </li>
          <li>
            「メンバー」の画面の<UI>復帰用コードを見る</UI>でいつでも確かめられ、なくしたときは<UI>コードを発行し直す</UI>で作り直せます<Pc>（本人か幹事。幹事が発行し直したコードは、その幹事にも見えます）</Pc>。
          </li>
          <li>
            「メンバー」の画面の<UI>Googleでログインして引き継ぐ</UI>で、ゲストのときの記録をそのままGoogleアカウントに移せます。
          </li>
          <li>
            共用のパソコンなどで使ったときは、<UI>このブラウザからログアウト</UI>で、ゲストとしてのログイン状態を消せます。
          </li>
        </ul>

        <Sub>ログアウト・アカウントの削除</Sub>
        <p>
          Googleのログアウトは、マイプロジェクトの画面の<UI>ログアウト</UI>から行います（スマホは画面のいちばん下、PCは右上）。このブラウザでのゲストとしてのログイン状態も、一緒に消えます。
        </p>
        <p className="mt-2">
          Googleでログインしている人は、マイプロジェクトの画面のいちばん下の<UI>アカウントを削除</UI>から、いつでも削除できます。<Pc>支払いの記録があるプロジェクトでは、ほかのメンバーの精算が変わらないよう、ニックネームと記録だけが「退会済み」として残ります。</Pc>
        </p>
      </>
    ),
  },
  {
    id: "create",
    title: "プロジェクトを作る",
    body: (
      <>
        <p>
          マイプロジェクトの<UI>新しいプロジェクトを作成</UI>（ゲストのときはトップページの<UI>ゲストでプロジェクトを作成</UI>）から、種類を選び、タイトル（必須）と目的地を入れ、日程の決め方を選びます。
        </p>
        <ul className="mt-2 list-disc pl-5">
          <li>
            これから決める：旅行の日数（例：2泊3日）と、行ける日を聞く期間（例：11/1〜11/30。3か月まで）を入れます。<Pc>メンバーの行ける日を集めて決めます（ステップ4）。</Pc>
          </li>
          <li>
            決まっている：開始日と終了日を入れます。開始日を入れてから<UI>旅行の日数</UI>を選ぶと、終了日が自動で入ります（1か月まで）。
          </li>
        </ul>

        <Sub>旅行以外で使う（その他）</Sub>
        <p>
          バーベキューや食事会など、1日だけの集まりでは、種類で<UI>その他</UI>を選びます。日程は1日だけになり、画面の言葉も「目的地」が「場所」、「旅行の予定」が「当日の予定」のように変わります。種類は、あとから<UI>編集</UI>で変えられます。
        </p>

        <Sub>幹事について</Sub>
        <p>
          プロジェクトを作った人は<Em>幹事</Em>になります。次のことは、幹事だけができます。
        </p>
        <ul className="mt-2 list-disc pl-5">
          <li>プロジェクトの編集（右上の<UI>編集</UI>）・削除</li>
          <li>日程の仮決定・取り消し・決め直し</li>
          <li>ほかの人が記録した支払いの編集・削除、「精算に入れない」の切り替え</li>
          <li>送金額を100円単位にまるめる</li>
          <li>メンバーを外す、ゲストの復帰用コードを発行し直す、招待リンクを作り直す</li>
        </ul>
        <p className="mt-2">
          「メンバー」の画面でほかのメンバーをタップし、<UI>幹事にする</UI>を押すと、幹事を何人でも増やせます。自分は<UI>幹事をやめる</UI>でやめられます（ほかに幹事がいるときだけ）。
        </p>
        <Tip>幹事が1人だけだと、その人が使えなくなったときに困ります。2人以上にしておくと安心です。</Tip>
      </>
    ),
  },
  {
    id: "invite",
    title: "友達を招待する",
    body: (
      <>
        <p>
          「メンバー」の画面に招待リンクが出ています（PCは右上の<UI>メンバーを招待</UI>からも開けます）。横のボタンで、スマホなら<UI>送る</UI>（共有メニューからLINEなどで送る）、PCなら<UI>コピー</UI>を押します。コピーがうまくいかないときは、リンクの文字を長押しや選択で写せます。
        </p>
        <p className="mt-2">
          リンクを開いた友達は、Googleでログインするか、ゲストとして参加すると、メンバーになります（すでにGoogleでログインしている人は、内容を確認して<UI>参加する</UI>を押すだけです）。<Pc>招待リンクはメンバーなら誰でも送れます。LINE などで送ると、旅行の名前・目的地・日程がプレビューに出ます。招待画面にも、目的地・日程・幹事・参加人数が出るので、似た旅行と見分けられます。</Pc>
        </p>
        <p className="mt-2">
          スマホの LINE で招待リンクを押すと、LINE の中ではなく、いつものブラウザ（SafariやChrome）で開きます。<Pc>LINE の中のブラウザといつものブラウザは別のものとして扱われ、両方で参加すると別の人になってしまうためです。</Pc>
        </p>
        <p className="mt-2">
          同じ名前のメンバーがすでにいるときは、前に参加した本人かどうかを聞きます。本人なら復帰用コードを入れると、同じメンバーとして続けられます。
        </p>
        <Tip>
          招待リンクが知らない人に広まってしまったときは、幹事が<UI>招待リンクを作り直す</UI>を押すと、前のリンクは使えなくなります（参加済みのメンバーはそのままです）。
        </Tip>

        <Sub>メンバーを外す・自分で抜ける</Sub>
        <ul className="mt-1 list-disc pl-5">
          <li>
            幹事は、メンバーをタップして<UI>メンバーから外す</UI>で外せます。
          </li>
          <li>
            自分で抜けるときは、「メンバー」の画面のいちばん下の<UI>このプロジェクトを抜ける</UI>を押します。
          </li>
        </ul>
        <Caution>
          支払いの記録がある人は、精算の金額が変わらないよう、外すことも抜けることもできません。また、幹事が自分だけのときは抜けられないので、先にほかのメンバーを幹事にしてください。
        </Caution>
      </>
    ),
  },
  {
    id: "schedule",
    title: "日程を決める",
    body: (
      <>
        <p>
          日程をこれから決めるプロジェクトは、「日程」の画面から始まります。<Pc>画面の上に、今どの段階かが出ます。</Pc>
        </p>
        <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5">
          <li>
            行ける日を提出：カレンダーで行ける日をタップして選び、<UI>行ける日を提出する</UI>を押します。
            <UI>全部</UI>
            <UI>土日祝だけ</UI>
            <UI>全部外す</UI>でまとめて選ぶこともできます。提出したあとも、仮決定されるまでは<UI>修正する</UI>で直せます。<Em>押すと未提出に戻る</Em>ので、直したらもう一度<UI>行ける日を提出する</UI>を押してください。
          </li>
          <li>
            幹事が仮決定：全員の提出が終わると、幹事はみんなの行ける日の表を見て出発日（「その他」では日にち）を選び、<UI>この日程で仮決定する</UI>を押します。
          </li>
          <li>
            ○×で回答：メンバーは、仮決定の日程に<UI>○ 行ける</UI>か<UI>× 行けない</UI>で答えます。
          </li>
          <li>
            確定：全員が ○ と答えると、自動で日程が確定します。× の人がいたら、幹事が<UI>仮決定を取り消して選び直す</UI>で選び直します。メンバーが幹事1人だけのときは、仮決定した時点で確定します。
          </li>
        </ol>
        <ul className="mt-3 list-disc pl-5">
          <li>
            みんなの行ける日の表は、○ が行ける日です。一番下の<Em>行ける人数は、提出した人だけで数えます</Em>（まだ提出していない人は薄く表示されます）。
          </li>
          <li>
            行ける日の提出や ○× の回答など、自分がやることがあるときは、「日程」のタブに赤い点が付きます。
          </li>
          <li>
            日程が確定したあとでも、幹事は<UI>日程を決め直す</UI>で、仮決定からやり直せます（みんなの行ける日はそのまま）。
          </li>
        </ul>

        <Sub>旅行の予定を書き込む</Sub>
        <p>
          日程が決まると、「日程」の画面に日ごとの旅行の予定が出ます。<UI>予定を追加</UI>から、集合時間や行きたい場所をメンバーみんなで書き込めます。
        </p>
        <ul className="mt-2 list-disc pl-5">
          <li>時刻はなくてもかまいません。入れた時刻は、「時」を「なし」にすると消えます。</li>
          <li>
            書いた予定はタップすると直したり消したりできます。消した直後は、画面の下の<UI>元に戻す</UI>で取り消せます。
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "record",
    title: "支払いを記録する",
    body: (
      <>
        <p>
          <UI>支払い記録</UI>のボタン（スマホは画面の下、PCは右上の<UI>支払いを記録</UI>）から、金額と内容を入れます。支払った人は、最初は自分になっています。ほかの人が払った分を記録するときは、下の<UI>詳細割り勘</UI>を開いて選びます。
        </p>
        <ul className="mt-2 list-disc pl-5">
          <li>
            記録はメンバーなら誰でもでき、全員が見られます。<Em>直したり消したりできるのは、その支払いを記録した人と幹事だけです。</Em>行をタップすると、編集の画面が開きます。
          </li>
          <li>電波が悪くて保存できなかったときは、入力した内容のまま画面が開き直るので、もう一度<UI>記録する</UI>を押します。同じ支払いが二重に記録されることはありません。</li>
          <li>
            消した直後は、画面の下の<UI>元に戻す</UI>で取り消せます。
          </li>
          <li>
            「支払い」の画面の上で名前を押すと、その人が払った分だけを見られます。<Em>続けて押すと何人でも選べ</Em>、<UI>全員</UI>で元に戻ります。
          </li>
        </ul>

        <Sub>人によって負担を変える（詳細割り勘）</Sub>
        <p>
          何もしなければ、全員で同じ金額に割ります。変えたいときは、支払いを入れる画面の<UI>詳細割り勘</UI>を開き、人ごとに「なし・半分・ふつう・1.5倍・2倍」から選びます。
        </p>
        <ul className="mt-2 list-disc pl-5">
          <li>途中から来た人は「半分」、多めに出す人は「2倍」のように使えます。</li>
          <li>
            お酒の支払いでは、同じ欄の<UI>お酒代</UI>にチェックを付けると、<Em>お酒を飲まない人が自動で「なし」になります</Em>。お酒を飲まない人は、「メンバー」の画面で名前をタップして、<UI>「お酒を飲まない」にする</UI>を押しておきます（自分の分は自分で、ほかの人の分は幹事が設定できます）。
          </li>
        </ul>
        <Caution>
          「お酒を飲まない」を変えると、記録済みの「お酒代」の支払いも計算し直されます。
        </Caution>

        <Sub>差し入れなどを精算から外す</Sub>
        <p>
          一覧の左のチェックを付けると、その支払いは記録に残したまま、精算の計算から外れます（チェックは、直せる支払いにだけ出ます）。チェックを外すと元に戻ります。<UI>精算に入れない支払いを隠す</UI>で、一覧から隠すこともできます。
        </p>
        <Caution>
          現金の差し入れ（「1万円出すよ」など）は、チェックで外してもほかの人の負担は減りません。負担を減らすときは、食材費などの支払いから差し入れの分を引いた金額で記録します。
        </Caution>
        <Tip>スマホでは、「支払い」「精算」「メンバー」の画面の下に、自分の精算額と<UI>支払い記録</UI>のボタンが出ているので、払ったその場ですぐ記録できます。</Tip>
      </>
    ),
  },
  {
    id: "settle",
    title: "精算する",
    body: (
      <>
        <p>
          「精算」の画面を開くと、精算レシートのいちばん上に、あなたが受け取る金額（または支払う金額）と、誰から誰にいくら送るかが「はなこ → あなた」のように矢印で出ます。その下の「あなたが払った額」と「あなたの負担額」の差が、その金額です。
        </p>
        <p>
          レシートの下の<UI>全員の送金</UI>を開くと、メンバー全員の送金を一覧で見られます（幹事の画面では、最初から開いています）。<UI>計算の内訳</UI>を開くと、支払いの合計・1人あたり・割り方を変えた支払い・メンバーごとの金額を確かめられます。
        </p>
        <div className="mt-4 rounded-lg border border-line-soft bg-paper px-3.5 py-4 sm:px-4.5">
          <p className="font-bold text-ink">計算のしかた</p>
          <p className="text-sm text-ink-muted">例：沖縄旅行を4人で、合計 ¥76,000 使った場合</p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-[13px] sm:text-sm">
              <thead>
                <tr className="text-ink-muted">
                  <th className="py-2 pr-1 text-left font-bold">人</th>
                  <th className="px-1 py-2 text-right font-bold sm:px-2">払った額</th>
                  <th className="px-1 py-2 text-right font-bold sm:px-2">負担額</th>
                  <th className="py-2 pl-1 text-right font-bold">収支</th>
                </tr>
              </thead>
              <tbody className="amount">
                {example.map(([name, paid]) => {
                  const balance = paid - SHARE;
                  return (
                    <tr key={name} className="border-t border-line-soft">
                      <td className="py-2 pr-1 font-sans font-normal">{name}</td>
                      <td className="px-1 py-2 text-right sm:px-2">{formatYen(paid)}</td>
                      <td className="px-1 py-2 text-right sm:px-2">{formatYen(SHARE)}</td>
                      <td className={`py-2 pl-1 text-right ${balance > 0 ? "text-primary" : "text-pay"}`}>
                        {balance > 0 ? "+" : "−"}
                        {formatYen(Math.abs(balance))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3">
            合計を人数で割った負担額と、実際に払った額の差が収支です。払う額が大きい人から、受け取る額が大きい人へ順に送金するので、この例では送金は次の3回で済みます。
          </p>
          <ul className="mt-2 flex flex-col gap-1 rounded-lg bg-sky-ground/60 px-3.5 py-2.5 text-sm">
            {transfersExample.map(([from, to, amount]) => (
              <li key={`${from}-${to}`} className="flex justify-between gap-3">
                <span>
                  {from} <span className="text-pay">→</span> {to}
                </span>
                <span className="amount text-ink">{formatYen(amount)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2">
            <Em>割り切れないときの端数（数円）は、多く払った人が1円ずつ負担します。</Em>そのぶん受け取る金額が少し減りますが、表示される金額と送金の合計はぴったり合います。
          </p>
        </div>

        <Sub>100円単位にまるめる</Sub>
        <p>
          小銭のやりとりをなくしたいときは、幹事が「精算」の画面の<UI>100円単位にまるめる</UI>をオンにすると、全員の送金額が100円単位になります。払う人は100円未満を切り捨て、受け取る人は切り上げます。
        </p>
        <Caution>
          差額は、<Em>いちばん多く払った人（退会した人を除く）がまとめて持ちます</Em>（ほかの人1人につき、多くても99円）。だれがいくら持つかは、精算レシートに出ます。送金を始めたあとで切り替えると金額が変わるので、先に決めておきます。
        </Caution>
      </>
    ),
  },
];

export default async function GuidePage() {
  const session = await auth();
  const backHref = session ? "/projects" : "/";

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader logoHref={backHref}>
        <Link
          href={backHref}
          className="inline-flex min-h-11 items-center text-sm font-normal text-ink-muted transition-colors hover:text-primary">
          ← 戻る
        </Link>
      </SiteHeader>

      <main className="mx-auto grid w-full max-w-280 flex-1 gap-12 px-5 pt-6 pb-20 sm:px-6 sm:pt-10 md:grid-cols-[200px_1fr]">
        <nav aria-label="目次" className="hidden md:block">
          <ol className="sticky top-6 flex flex-col text-sm">
            {steps.map((step, index) => (
              <li key={step.id}>
                <a
                  href={`#${step.id}`}
                  className="phrase block border-l-3 border-line-soft px-3 py-2 text-ink-sub transition-colors hover:border-primary hover:text-primary">
                  {index + 1}. {step.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="min-w-0 max-w-170">
          <h1 className="heading text-[clamp(30px,4vw,38px)] leading-tight">使い方</h1>
          <p className="mt-2 leading-[1.8] text-ink-sub">旅行の準備から精算まで、6つのステップで使えます。</p>
          <p className="mt-2 text-[14px] leading-[1.75] text-ink-sub max-md:[font-feature-settings:'palt'] md:text-base md:leading-[1.8]">
            <span className="lg:hidden">プロジェクトの画面は、下のタブで「日程」「支払い」「精算」「メンバー」を切り替えます。</span>
            <Pc>
              プロジェクトの画面は「日程」「支払い」「精算」「メンバー」の4つに分かれています。スマホでは画面の下のタブ、PCでは上の切り替えで移ります（PCでは、メンバーは「支払い」の画面の右側に出ます）。
            </Pc>
          </p>

          <ol className="mt-4">
            {steps.map((step, index) => (
              // スマホでは番号と見出しを横に並べ、本文は画面の幅いっぱいに使う。PCでは番号の列を左に取る
              <li key={step.id} id={step.id} className="mt-8 grid scroll-mt-6 md:mt-10 grid-cols-[36px_1fr] gap-x-3 md:grid-cols-[44px_1fr] md:gap-x-4.5">
                <span
                  aria-hidden="true"
                  className={`grid size-9 place-items-center rounded-full amount text-lg text-white md:size-11 md:text-xl ${
                    index === steps.length - 1 ? "bg-pay" : "bg-primary"
                  }`}>
                  {index + 1}
                </span>
                <h2 className="self-center heading text-xl text-ink">{step.title}</h2>
                <div className="col-span-2 mt-1 min-w-0 text-[14px] leading-[1.75] text-ink-sub max-md:[font-feature-settings:'palt'] md:col-span-1 md:col-start-2 md:mt-1.5 md:text-[15px] md:leading-[1.85]">
                  {step.body}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
