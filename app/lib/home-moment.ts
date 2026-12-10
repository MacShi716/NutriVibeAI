/**
 * Time-based home card. Uses only the device's local clock and one
 * localStorage key the user controls. No profile or health data is read.
 *
 * - Wednesday and Sunday: shopping-list day (all day).
 * - 05:00-10:29: breakfast suggestion.
 * - 11:00-12:59 and 17:00-19:29: "eat vegetables first" reminder before meals.
 */
import { todayKey } from "./dates";

export type HomeMoment = "shopping" | "breakfast" | "vegFirst";

export const HOME_MOMENT_KEY = "nv-home-moment";

export type HomeMomentPrefs = { off: boolean; hiddenOn: string | null };

const SHOPPING_DAYS = new Set([0, 3]);

function minutesOf(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

export function momentAt(d: Date): HomeMoment | null {
  if (SHOPPING_DAYS.has(d.getDay())) return "shopping";
  const m = minutesOf(d);
  if (m >= 5 * 60 && m < 10 * 60 + 30) return "breakfast";
  if ((m >= 11 * 60 && m < 13 * 60) || (m >= 17 * 60 && m < 19 * 60 + 30)) return "vegFirst";
  return null;
}

export function parsePrefs(raw: string | null): HomeMomentPrefs {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<HomeMomentPrefs>) : null;
    return {
      off: v?.off === true,
      hiddenOn: typeof v?.hiddenOn === "string" ? v.hiddenOn : null,
    };
  } catch {
    return { off: false, hiddenOn: null };
  }
}

/** The card to show now, or null when the user turned it off or hid it today. */
export function visibleMoment(d: Date, prefs: HomeMomentPrefs): HomeMoment | null {
  if (prefs.off) return null;
  if (prefs.hiddenOn === todayKey(d)) return null;
  return momentAt(d);
}
