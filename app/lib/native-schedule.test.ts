import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ko } from "../i18n/messages/ko";
import { en } from "../i18n/messages/en";
import {
  ANDROID_HORIZON_DAYS,
  DINNER_NOTIFICATION_ID,
  GROCERY_WEDNESDAY_ID,
  GROCERY_SUNDAY_ID,
  LUNCH_NOTIFICATION_ID,
  WEEKDAY_SUNDAY,
  WEEKDAY_WEDNESDAY,
  capacitorWeekday,
  isManagedNotificationId,
  planNativeReminders,
  supplementNotificationId,
} from "./native-schedule";
import { isGroceryDay } from "./reminders";
import type { ReminderSettings, SupplementItem } from "./types";

function settings(overrides: Partial<ReminderSettings> = {}): ReminderSettings {
  return {
    veggieLunch: false,
    veggieDinner: false,
    grocery: false,
    notify: false,
    updatedAt: "",
    ...overrides,
  };
}

function supplement(overrides: Partial<SupplementItem> = {}): SupplementItem {
  return {
    id: "s1",
    name: "vitamin",
    doseLabel: "1",
    dailyCount: 1,
    reminderTime: "09:00",
    updatedAt: "",
    ...overrides,
  };
}

const wednesdayMorning = new Date(2026, 11, 2, 10, 0, 0, 0);

describe("native reminder plan", () => {
  it("stays empty when notifications are off, including the website default", () => {
    assert.deepEqual(planNativeReminders(settings(), [], ko, wednesdayMorning, "ios"), []);
    assert.deepEqual(
      planNativeReminders(
        settings({ veggieLunch: true, veggieDinner: true, grocery: true }),
        [supplement()],
        ko,
        wednesdayMorning,
        "android"
      ),
      []
    );
  });

  it("schedules 11:50, 17:50, and Wednesday/Sunday 18:00 in the active language", () => {
    const plan = planNativeReminders(
      settings({ notify: true, veggieLunch: true, veggieDinner: true, grocery: true }),
      [],
      ko,
      wednesdayMorning,
      "ios"
    );
    assert.deepEqual(
      plan.map((item) => ({ id: item.id, hour: item.hour, minute: item.minute, weekday: item.weekday ?? null })),
      [
        { id: LUNCH_NOTIFICATION_ID, hour: 11, minute: 50, weekday: null },
        { id: DINNER_NOTIFICATION_ID, hour: 17, minute: 50, weekday: null },
        { id: GROCERY_SUNDAY_ID, hour: 18, minute: 0, weekday: WEEKDAY_SUNDAY },
        { id: GROCERY_WEDNESDAY_ID, hour: 18, minute: 0, weekday: WEEKDAY_WEDNESDAY },
      ]
    );
    assert.equal(plan[0].title, ko.reminders.lunchTitle);
    assert.equal(plan[2].href, "/shopping-list/");
    assert.equal(plan.every((item) => item.at === undefined), true);

    const english = planNativeReminders(
      settings({ notify: true, veggieLunch: true }),
      [],
      en,
      wednesdayMorning,
      "ios"
    );
    assert.equal(english[0].title, en.reminders.lunchTitle);
  });

  it("uses the same weekdays as the website grocery days", () => {
    const sunday = new Date(2026, 11, 6, 12, 0, 0, 0);
    const wednesday = new Date(2026, 11, 2, 12, 0, 0, 0);
    const tuesday = new Date(2026, 11, 1, 12, 0, 0, 0);
    assert.equal(sunday.getDay(), 0);
    assert.equal(wednesday.getDay(), 3);
    assert.equal(capacitorWeekday(sunday), WEEKDAY_SUNDAY);
    assert.equal(capacitorWeekday(wednesday), WEEKDAY_WEDNESDAY);
    assert.equal(isGroceryDay(sunday), true);
    assert.equal(isGroceryDay(wednesday), true);
    assert.equal(isGroceryDay(tuesday), false);
  });

  it("pre-schedules future Android alarms inside the horizon and skips times that already passed", () => {
    const enabled = settings({ notify: true, veggieLunch: true, veggieDinner: true, grocery: true });
    const upcoming = planNativeReminders(enabled, [], ko, wednesdayMorning, "android");
    const lunch = upcoming.filter((item) => item.title === ko.reminders.lunchTitle);
    const grocery = upcoming.filter((item) => item.id >= GROCERY_SUNDAY_ID * 100 && item.id < GROCERY_WEDNESDAY_ID * 100 + 100);
    assert.equal(lunch.length, ANDROID_HORIZON_DAYS);
    assert.equal(lunch[0].at?.getHours(), 11);
    assert.equal(lunch[0].at?.getMinutes(), 50);
    assert.equal(lunch[0].at && lunch[0].at.getTime() > wednesdayMorning.getTime(), true);
    assert.equal(grocery.some((item) => item.weekday === WEEKDAY_WEDNESDAY && item.at?.getDate() === 2), true);
    assert.equal(grocery.some((item) => item.weekday === WEEKDAY_SUNDAY && item.at?.getDate() === 6), true);

    const afterDinner = new Date(2026, 11, 2, 18, 30, 0, 0);
    const later = planNativeReminders(enabled, [], ko, afterDinner, "android");
    assert.equal(
      later.some((item) => item.at && item.at.getDate() === 2),
      false
    );
    const nextLunch = later.find((item) => item.title === ko.reminders.lunchTitle);
    assert.equal(nextLunch?.at?.getDate(), 3);
    assert.equal(nextLunch?.at?.getHours(), 11);
  });

  it("includes a supplement only as a repeating local time, without a taken count", () => {
    const plan = planNativeReminders(settings({ notify: true }), [supplement(), supplement({ id: "s2", reminderTime: "bad" })], ko, wednesdayMorning, "ios");
    assert.equal(plan.length, 1);
    assert.equal(plan[0].hour, 9);
    assert.equal(plan[0].minute, 0);
    assert.equal(plan[0].href, "/supplements/");
    assert.equal(plan[0].body.includes("1/1"), false);
    assert.equal(plan[0].body.includes("vitamin"), true);
    const again = supplementNotificationId("s1", new Set());
    assert.equal(plan[0].id, again);
    assert.equal(isManagedNotificationId(plan[0].id), true);
    assert.equal(isManagedNotificationId(LUNCH_NOTIFICATION_ID * 100 + 3), true);
    assert.equal(isManagedNotificationId(42), false);
  });
});
