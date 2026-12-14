import { addDays } from "./dates";
import type { DailyEntry } from "./types";

export type DayTotals = { calories: number; protein: number; carbs: number; fat: number; meals: number };
export type DailyHistory = Record<string, DayTotals>;

export const HISTORY_DAYS = 14;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function totalsOf(entries: DailyEntry[]): DayTotals {
  return entries.reduce<DayTotals>(
    (acc, e) => ({
      calories: acc.calories + (e.calories || 0),
      protein: round1(acc.protein + (e.protein || 0)),
      carbs: round1(acc.carbs + (e.carbs || 0)),
      fat: round1(acc.fat + (e.fat || 0)),
      meals: acc.meals + 1,
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, meals: 0 }
  );
}

/** Store one day's totals and keep only the last HISTORY_DAYS days. */
export function recordDay(history: DailyHistory, date: string, entries: DailyEntry[]): DailyHistory {
  const next: DailyHistory = { ...history };
  if (entries.length > 0) next[date] = totalsOf(entries);
  else delete next[date];
  const cutoff = addDays(date, -(HISTORY_DAYS - 1));
  for (const key of Object.keys(next)) if (key < cutoff) delete next[key];
  return next;
}

export type TrendDay = DayTotals & { date: string };

/** The 7 days ending today, oldest first; days without records are zeros. */
export function weekTrend(history: DailyHistory, today: string): TrendDay[] {
  const out: TrendDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i);
    const day = history[date] ?? { calories: 0, protein: 0, carbs: 0, fat: 0, meals: 0 };
    out.push({ date, ...day });
  }
  return out;
}

export function hasMacros(days: TrendDay[]): boolean {
  return days.some((d) => d.protein > 0 || d.carbs > 0 || d.fat > 0);
}

/** Bar heights for an SVG chart, 0..max, never NaN. */
export function barHeights(values: number[], max: number): number[] {
  const top = Math.max(1, ...values);
  return values.map((v) => Math.round((Math.max(0, v) / top) * max));
}
