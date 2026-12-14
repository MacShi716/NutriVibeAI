import type { Locale } from "../i18n/locale";

const ZH_NUM: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

function zhNumber(raw: string): number {
  if (/^\d+(\.\d+)?$/.test(raw)) return parseFloat(raw);
  if (raw === "十") return 10;
  if (raw.length === 2 && raw[0] === "十") return 10 + (ZH_NUM[raw[1]] ?? 0);
  if (raw.length === 2 && raw[1] === "十") return (ZH_NUM[raw[0]] ?? 0) * 10;
  if (raw.length === 3 && raw[1] === "十") return (ZH_NUM[raw[0]] ?? 0) * 10 + (ZH_NUM[raw[2]] ?? 0);
  return ZH_NUM[raw] ?? NaN;
}

const NUM = "(\\d+(?:\\.\\d+)?|[一二两三四五六七八九十]{1,3})";
const RANGE = NUM + "(?:\\s*(?:-|~|～|到|至|–)\\s*" + NUM + ")?";

/**
 * The cooking time a step mentions, in seconds: "煮10分钟", "8-10分钟" (takes 10),
 * "半小时", "10분", "1시간", "30초", "10 min", "1 hour". Returns null when there is none.
 */
export function parseStepDuration(text: string): number | null {
  const t = text.toLowerCase();
  if (/半(个)?小时/.test(t)) return 30 * 60;
  if (/반\s*시간/.test(t)) return 30 * 60;
  const units: [RegExp, number][] = [
    [new RegExp(RANGE + "\\s*(?:个)?(?:小时|钟头|시간|hours?|hrs?)", "u"), 3600],
    [new RegExp(RANGE + "\\s*(?:分钟|分|분|minutes?|mins?)", "u"), 60],
    [new RegExp(RANGE + "\\s*(?:秒钟|秒|초|seconds?|secs?)", "u"), 1],
  ];
  let total = 0;
  for (const [re, mult] of units) {
    const m = t.match(re);
    if (!m) continue;
    const a = zhNumber(m[1]);
    const b = m[2] ? zhNumber(m[2]) : NaN;
    const value = Number.isFinite(b) ? Math.max(a, b) : a;
    if (Number.isFinite(value) && value > 0) total += value * mult;
  }
  if (total <= 0 || total > 6 * 3600) return null;
  return Math.round(total);
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
}

export function speechLang(locale: Locale): string {
  return locale === "zh" ? "zh-CN" : locale === "en" ? "en-US" : "ko-KR";
}
