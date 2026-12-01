import { App } from "@capacitor/app";
import { Capacitor, type PermissionState } from "@capacitor/core";
import { LocalNotifications, Weekday, type LocalNotificationSchema } from "@capacitor/local-notifications";
import type { Messages } from "../i18n/messages/types";
import {
  WEEKDAY_SUNDAY,
  WEEKDAY_WEDNESDAY,
  isManagedNotificationId,
  planNativeReminders,
  type GroceryWeekday,
} from "./native-schedule";
import { storage } from "./storage";

const CHANNEL_ID = "nutrivibe-reminders";
const ALLOWED_HREFS = new Set(["/shopping-list/", "/supplements/"]);

export function isNativeApp(): boolean {
  return typeof window !== "undefined" && Capacitor.isNativePlatform();
}

export async function readNativeNotifyPermission(): Promise<"granted" | "denied" | "prompt" | "unsupported"> {
  if (!isNativeApp()) return "unsupported";
  try {
    const status = await LocalNotifications.checkPermissions();
    return normalizePermission(status.display);
  } catch {
    return "unsupported";
  }
}

export async function askNativeNotifyPermission(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const status = await LocalNotifications.requestPermissions();
    if (status.display !== "granted") return false;
  } catch {
    return false;
  }
  if (Capacitor.getPlatform() === "android") {
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      if (exact.exact_alarm !== "granted") {
        await LocalNotifications.changeExactNotificationSetting();
      }
    } catch {
      // 정확한 알람 설정 화면이 없어도 알림 예약은 계속한다.
    }
  }
  return true;
}

function normalizePermission(state: PermissionState): "granted" | "denied" | "prompt" {
  if (state === "granted") return "granted";
  if (state === "denied") return "denied";
  return "prompt";
}

function weekdayValue(day: GroceryWeekday): Weekday {
  switch (day) {
    case WEEKDAY_SUNDAY:
      return Weekday.Sunday;
    case WEEKDAY_WEDNESDAY:
      return Weekday.Wednesday;
    default: {
      const unknown: never = day;
      return unknown;
    }
  }
}

function toSchema(messages: Messages, exact: boolean): LocalNotificationSchema[] {
  const platform = Capacitor.getPlatform();
  if (platform !== "android" && platform !== "ios") return [];
  const settings = storage.getReminderSettings();
  const plans = planNativeReminders(settings, storage.getSupplements(), messages, new Date(), platform);
  return plans.map((plan) => ({
    id: plan.id,
    title: plan.title,
    body: plan.body,
    channelId: CHANNEL_ID,
    extra: plan.href ? { href: plan.href } : undefined,
    isExactNotification: exact,
    schedule: plan.at
      ? { at: plan.at, allowWhileIdle: true }
      : {
          allowWhileIdle: true,
          on: {
            hour: plan.hour,
            minute: plan.minute,
            second: 0,
            ...(plan.weekday !== undefined ? { weekday: weekdayValue(plan.weekday) } : {}),
          },
        },
  }));
}

async function exactAlarmsGranted(): Promise<boolean> {
  if (Capacitor.getPlatform() !== "android") return true;
  try {
    const status = await LocalNotifications.checkExactNotificationSetting();
    return status.exact_alarm === "granted";
  } catch {
    return false;
  }
}

let syncing = false;
let queued = false;

export async function syncNativeReminders(messages: Messages): Promise<void> {
  if (!isNativeApp()) return;
  if (syncing) {
    queued = true;
    return;
  }
  syncing = true;
  try {
    do {
      queued = false;
      await applyNativeReminders(messages);
    } while (queued);
  } catch {
    // 알림 플러그인 실패가 화면을 막지 않게 한다. 본문이나 영양제 이름은 남기지 않는다.
  } finally {
    syncing = false;
  }
}

async function applyNativeReminders(messages: Messages): Promise<void> {
  const permission = await LocalNotifications.checkPermissions();
  const settings = storage.getReminderSettings();
  const granted = permission.display === "granted" && settings.notify;
  if (granted && Capacitor.getPlatform() === "android") {
    try {
      await LocalNotifications.createChannel({
        id: CHANNEL_ID,
        name: messages.reminders.channelName,
        description: messages.reminders.channelDescription,
        importance: 4,
        visibility: 0,
        vibration: true,
      });
    } catch {
      // 채널이 없어도 예약 자체는 시도한다.
    }
  }

  const pending = await LocalNotifications.getPending();
  const cancel = pending.notifications
    .map((item) => item.id)
    .filter((id) => isManagedNotificationId(id))
    .map((id) => ({ id }));
  if (cancel.length > 0) {
    await LocalNotifications.cancel({ notifications: cancel });
  }
  if (!granted) return;

  const notifications = toSchema(messages, await exactAlarmsGranted());
  if (notifications.length === 0) return;
  await LocalNotifications.schedule({ notifications });
}

export function openReminderHref(href: unknown): void {
  if (typeof href !== "string" || !ALLOWED_HREFS.has(href)) return;
  window.location.assign(href);
}

export async function bindNativeShell(onSync: () => void): Promise<Array<() => Promise<void>>> {
  const notification = await LocalNotifications.addListener("localNotificationActionPerformed", (event) => {
    const extra: unknown = event.notification.extra;
    const href =
      extra && typeof extra === "object" && "href" in extra ? (extra as { href?: unknown }).href : undefined;
    openReminderHref(href);
  });
  const state = await App.addListener("appStateChange", ({ isActive }) => {
    if (isActive) onSync();
  });
  const back = await App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack) {
      window.history.back();
      return;
    }
    void App.exitApp();
  });
  return [() => notification.remove(), () => state.remove(), () => back.remove()];
}
