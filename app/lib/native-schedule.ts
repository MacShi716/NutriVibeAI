import { format } from "../i18n/text";
import type { Messages } from "../i18n/messages/types";
import type { ReminderSettings, SupplementItem } from "./types";

/** Capacitor `Weekday` / Java `Calendar.SUNDAY`. 일요일은 1, 수요일은 4. */
export const WEEKDAY_SUNDAY = 1;
export const WEEKDAY_WEDNESDAY = 4;

export const LUNCH_NOTIFICATION_ID = 1150;
export const DINNER_NOTIFICATION_ID = 1750;
export const GROCERY_SUNDAY_ID = 1801;
export const GROCERY_WEDNESDAY_ID = 1804;

export const LUNCH_HOUR = 11;
export const LUNCH_MINUTE = 50;
export const DINNER_HOUR = 17;
export const DINNER_MINUTE = 50;
export const GROCERY_HOUR = 18;
export const GROCERY_MINUTE = 0;

/** Android는 앱이 닫혀 있어도 울리도록 이 기간의 정확한 알람을 미리 건다. 앱을 열면 다시 채운다. */
export const ANDROID_HORIZON_DAYS = 21;

const SUPPLEMENT_ID_MIN = 20_000;
const SUPPLEMENT_ID_SPAN = 40_000;
const MAX_SUPPLEMENTS = 8;

export type GroceryWeekday = typeof WEEKDAY_SUNDAY | typeof WEEKDAY_WEDNESDAY;

export type NativeReminderPlan = {
  id: number;
  title: string;
  body: string;
  href?: string;
  hour: number;
  minute: number;
  /** 없으면 매일. 있으면 그 요일만. */
  weekday?: GroceryWeekday;
  /** 있으면 그 시각에 한 번만. 없으면 달력 반복(iOS). */
  at?: Date;
};

type Draft = {
  id: number;
  title: string;
  body: string;
  href?: string;
  hour: number;
  minute: number;
  weekday?: GroceryWeekday;
};

function parseHm(value: string): { hour: number; minute: number } | null {
  const match = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

export function supplementNotificationId(id: string, used: ReadonlySet<number>): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16_777_619);
  }
  let candidate = SUPPLEMENT_ID_MIN + (hash >>> 0) % SUPPLEMENT_ID_SPAN;
  while (used.has(candidate)) {
    candidate = candidate >= SUPPLEMENT_ID_MIN + SUPPLEMENT_ID_SPAN - 1 ? SUPPLEMENT_ID_MIN : candidate + 1;
  }
  return candidate;
}

const FIXED_IDS = [LUNCH_NOTIFICATION_ID, DINNER_NOTIFICATION_ID, GROCERY_SUNDAY_ID, GROCERY_WEDNESDAY_ID];

export function isManagedNotificationId(id: number): boolean {
  if (FIXED_IDS.includes(id)) return true;
  for (const base of FIXED_IDS) {
    const start = base * 100;
    if (id >= start && id < start + 100) return true;
  }
  if (id >= SUPPLEMENT_ID_MIN && id < SUPPLEMENT_ID_MIN + SUPPLEMENT_ID_SPAN) return true;
  const supplementOnceMin = SUPPLEMENT_ID_MIN * 100;
  const supplementOnceMax = (SUPPLEMENT_ID_MIN + SUPPLEMENT_ID_SPAN) * 100;
  return id >= supplementOnceMin && id < supplementOnceMax;
}

function reminderDrafts(settings: ReminderSettings, supplements: SupplementItem[], messages: Messages): Draft[] {
  if (!settings.notify) return [];
  const drafts: Draft[] = [];
  if (settings.veggieLunch) {
    drafts.push({
      id: LUNCH_NOTIFICATION_ID,
      title: messages.reminders.lunchTitle,
      body: messages.reminders.lunchBody,
      hour: LUNCH_HOUR,
      minute: LUNCH_MINUTE,
    });
  }
  if (settings.veggieDinner) {
    drafts.push({
      id: DINNER_NOTIFICATION_ID,
      title: messages.reminders.dinnerTitle,
      body: messages.reminders.dinnerBody,
      hour: DINNER_HOUR,
      minute: DINNER_MINUTE,
    });
  }
  if (settings.grocery) {
    drafts.push({
      id: GROCERY_SUNDAY_ID,
      title: messages.reminders.groceryTitle,
      body: messages.reminders.groceryBody,
      href: "/shopping-list/",
      hour: GROCERY_HOUR,
      minute: GROCERY_MINUTE,
      weekday: WEEKDAY_SUNDAY,
    });
    drafts.push({
      id: GROCERY_WEDNESDAY_ID,
      title: messages.reminders.groceryTitle,
      body: messages.reminders.groceryBody,
      href: "/shopping-list/",
      hour: GROCERY_HOUR,
      minute: GROCERY_MINUTE,
      weekday: WEEKDAY_WEDNESDAY,
    });
  }

  const used = new Set(drafts.map((draft) => draft.id));
  let scheduled = 0;
  for (const item of supplements) {
    if (scheduled >= MAX_SUPPLEMENTS) break;
    if (!item.reminderTime) continue;
    const clock = parseHm(item.reminderTime);
    if (!clock) continue;
    const dose = item.doseLabel ? ` (${item.doseLabel})` : "";
    drafts.push({
      id: supplementNotificationId(item.id, used),
      title: messages.reminders.supplementTitle,
      body: format(messages.reminders.supplementNativeBody, { name: item.name, dose }),
      href: "/supplements/",
      hour: clock.hour,
      minute: clock.minute,
    });
    used.add(drafts[drafts.length - 1].id);
    scheduled += 1;
  }
  return drafts;
}

function localDate(now: Date, dayOffset: number, hour: number, minute: number): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, hour, minute, 0, 0);
}

/** JavaScript `Date.getDay()` (일요일 0)을 Capacitor 요일(일요일 1)로 맞춘다. */
export function capacitorWeekday(date: Date): number {
  return date.getDay() + 1;
}

function androidOccurrences(draft: Draft, now: Date): NativeReminderPlan[] {
  const plans: NativeReminderPlan[] = [];
  for (let offset = 0; offset < ANDROID_HORIZON_DAYS; offset += 1) {
    const at = localDate(now, offset, draft.hour, draft.minute);
    if (at.getTime() <= now.getTime()) continue;
    if (draft.weekday !== undefined && capacitorWeekday(at) !== draft.weekday) continue;
    plans.push({
      id: draft.id * 100 + plans.length,
      title: draft.title,
      body: draft.body,
      href: draft.href,
      hour: draft.hour,
      minute: draft.minute,
      weekday: draft.weekday,
      at,
    });
  }
  return plans;
}

export function planNativeReminders(
  settings: ReminderSettings,
  supplements: SupplementItem[],
  messages: Messages,
  now: Date,
  platform: "android" | "ios"
): NativeReminderPlan[] {
  const drafts = reminderDrafts(settings, supplements, messages);
  if (platform === "ios") {
    return drafts.map((draft) => ({
      id: draft.id,
      title: draft.title,
      body: draft.body,
      href: draft.href,
      hour: draft.hour,
      minute: draft.minute,
      weekday: draft.weekday,
    }));
  }
  return drafts.flatMap((draft) => androidOccurrences(draft, now));
}
