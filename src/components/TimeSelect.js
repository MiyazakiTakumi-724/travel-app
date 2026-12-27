import { textFieldClass } from "./ui";

const pad = (number) => String(number).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, hour) => pad(hour));
const MINUTES = Array.from({ length: 60 }, (_, minute) => pad(minute));
const isQuick = (minute) => Number(minute) % 5 === 0;

// 「時」と「分」から "HH:MM" を作る。「時」がなければ時刻なし（空）、「分」がなければ0分
export const joinTime = (hour, minute) => (hour ? `${hour}:${minute || "00"}` : "");

const minuteOption = (minute) => <option key={minute} value={minute}>{minute}分</option>;
const selectClass = `${textFieldClass} w-22 px-2.5 disabled:opacity-60`;

// 時刻（"HH:MM" か空）を、時と分の2つの欄で選ぶ。
// ブラウザの時刻の欄（type="time"）は、スマホの時計の画面が機種や文字の大きさによってはみ出し、「設定」を押せないことがあるので使わない
export default function TimeSelect({ value, onChange }) {
  const [hour, minute = ""] = value.split(":");

  return (
    <div className="flex gap-1.5">
      <select aria-label="時" value={hour} onChange={(event) => onChange(joinTime(event.target.value, minute))} className={selectClass}>
        <option value="">なし</option>
        {HOURS.map((option) => (
          <option key={option} value={option}>{Number(option)}時</option>
        ))}
      </select>
      <select aria-label="分" value={minute} disabled={!hour} onChange={(event) => onChange(joinTime(hour, event.target.value))} className={selectClass}>
        {!hour && <option value="">分</option>}
        {/* よく使う5分ごとを先に並べる。電車の時刻などは、その下から1分単位で選べる */}
        {MINUTES.filter(isQuick).map(minuteOption)}
        <optgroup label="1分単位">{MINUTES.filter((option) => !isQuick(option)).map(minuteOption)}</optgroup>
      </select>
    </div>
  );
}
