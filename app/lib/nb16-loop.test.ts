import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addBoughtToPantry, applyDeduction, parseQty, planCookDeduction, removeFromIngredientField } from "./inventory";
import { formatClock, parseStepDuration, speechLang } from "./kitchen";
import { barHeights, hasMacros, recordDay, weekTrend } from "./trend";
import { calcOwnedUsage } from "./shopping";
import { ko } from "../i18n/messages/ko";
import { zh } from "../i18n/messages/zh";
import { en } from "../i18n/messages/en";
import type { DailyEntry, PantryItem } from "./types";

const HAN = /[\u3400-\u9fff]/;

const pantry: PantryItem[] = [
  { name: "牛肉", amount: "500g", purchasedOn: null, expiresOn: null },
  { name: "鸡蛋", amount: "2个", purchasedOn: null, expiresOn: null },
  { name: "番茄", amount: null, purchasedOn: null, expiresOn: null },
  { name: "洋葱", amount: "1kg", purchasedOn: null, expiresOn: null },
];
const recipe = {
  servings: 2,
  ingredients: [
    { name: "소고기", amount: "300g" },
    { name: "鸡蛋", amount: "4个" },
    { name: "西红柿", amount: "2个" },
    { name: "洋葱", amount: "1큰술" },
    { name: "盐", amount: "适量" },
  ],
};

describe("cook -> pantry deduction (NB-16)", () => {
  it("parses amounts into base units", () => {
    assert.deepEqual(parseQty("1.5kg"), { value: 1500, unit: "g" });
    assert.deepEqual(parseQty("2个"), { value: 2, unit: "pcs" });
    assert.deepEqual(parseQty("200 ml"), { value: 200, unit: "ml" });
    assert.equal(parseQty("适量"), null);
    assert.equal(parseQty("1큰술"), null);
  });

  it("previews per-serving amounts times the servings cooked, across languages", () => {
    const one = planCookDeduction(recipe, 1, pantry, "zh");
    const beef = one.find((r) => r.pantryName === "牛肉");
    assert.equal(beef?.status, "deduct");
    assert.equal(beef?.after, "350g");
    assert.equal(one.find((r) => r.pantryName === "鸡蛋")?.status, "usedUp");
    assert.equal(one.find((r) => r.pantryName === "番茄")?.status, "noAmount");
    assert.equal(one.find((r) => r.pantryName === "洋葱")?.status, "unitMismatch");
    const two = planCookDeduction(recipe, 2, pantry, "zh");
    assert.equal(two.find((r) => r.pantryName === "牛肉")?.after, "200g");
  });

  it("applies the deduction, drops used-up items, and leaves undo data intact", () => {
    const rows = planCookDeduction(recipe, 1, pantry, "zh");
    const before = JSON.stringify(pantry);
    const next = applyDeduction(pantry, rows);
    assert.equal(next.find((p) => p.name === "牛肉")?.amount, "350g");
    assert.equal(next.some((p) => p.name === "鸡蛋"), false);
    assert.equal(next.find((p) => p.name === "番茄")?.amount, null);
    assert.equal(JSON.stringify(pantry), before, "original snapshot unchanged for undo");
    assert.equal(removeFromIngredientField("牛肉, 鸡蛋, 番茄", ["鸡蛋"]), "牛肉, 番茄");
  });

  it("moves bought shopping items into the pantry, adding up matching units", () => {
    const next = addBoughtToPantry(pantry, [
      { name: "牛肉", amount: "200g + 100g", checked: true },
      { name: "葱", amount: "1根", checked: true },
      { name: "酱油", amount: "适量", checked: true },
    ], "2026-12-14");
    assert.equal(next.find((p) => p.name === "牛肉")?.amount, "800g");
    assert.equal(next.find((p) => p.name === "牛肉")?.purchasedOn, "2026-12-14");
    assert.equal(next.find((p) => p.name === "葱")?.amount, "1根");
    assert.equal(next.find((p) => p.name === "酱油")?.amount, "适量");
  });

  it("keeps the original unit wording and formats sums in the UI language", () => {
    const zhNext = addBoughtToPantry([{ name: "鸡蛋", amount: "2个", purchasedOn: null, expiresOn: null }], [
      { name: "鸡蛋", amount: "3个", checked: true },
      { name: "葱", amount: "1根", checked: true },
    ], "2026-12-14", "zh");
    assert.equal(zhNext.find((p) => p.name === "鸡蛋")?.amount, "5个");
    assert.equal(zhNext.find((p) => p.name === "葱")?.amount, "1根");
    const koNext = addBoughtToPantry([], [{ name: "대파", amount: "1대", checked: true }], "2026-12-14", "ko");
    assert.equal(koNext[0].amount, "1대");
    assert.ok(!HAN.test(koNext[0].amount ?? ""));
  });

  it("usage rises when the pantry holds the ingredients", () => {
    const ing = [{ name: "葱", amount: "1根" }, { name: "牛肉", amount: "200g" }];
    assert.equal(calcOwnedUsage(ing, "").pct, 0);
    assert.equal(calcOwnedUsage(ing, ["", "葱", "牛肉"]).pct, 100);
  });
});

describe("kitchen mode helpers (NB-16)", () => {
  it("reads step times in three languages", () => {
    assert.equal(parseStepDuration("煮10分钟"), 600);
    assert.equal(parseStepDuration("荞麦面下冷水煮熟，8-10分钟后捞出"), 600);
    assert.equal(parseStepDuration("小火炖半小时"), 1800);
    assert.equal(parseStepDuration("焖三分钟"), 180);
    assert.equal(parseStepDuration("10분 동안 끓입니다"), 600);
    assert.equal(parseStepDuration("1시간 30분 졸입니다"), 5400);
    assert.equal(parseStepDuration("Simmer for 10 min"), 600);
    assert.equal(parseStepDuration("Bake 25 minutes"), 1500);
    assert.equal(parseStepDuration("Rest 30 seconds"), 30);
    assert.equal(parseStepDuration("切成2cm小块"), null);
    assert.equal(parseStepDuration("양파를 썹니다"), null);
  });

  it("formats the clock and picks the speech language", () => {
    assert.equal(formatClock(600), "10:00");
    assert.equal(formatClock(65), "01:05");
    assert.equal(speechLang("zh"), "zh-CN");
    assert.equal(speechLang("ko"), "ko-KR");
    assert.equal(speechLang("en"), "en-US");
  });
});

describe("week trend (NB-16)", () => {
  const entry = (calories: number, protein = 0): DailyEntry => ({ id: String(calories), title: "x", calories, protein, carbs: 0, fat: 0, loggedAt: "" });

  it("keeps per-day totals for 14 days and builds 7 days oldest first", () => {
    let h = recordDay({}, "2026-11-20", [entry(100)]);
    h = recordDay(h, "2026-12-12", [entry(500, 20), entry(300, 10)]);
    h = recordDay(h, "2026-12-14", [entry(650, 30)]);
    assert.equal(h["2026-11-20"], undefined, "older than 14 days is dropped");
    const week = weekTrend(h, "2026-12-14");
    assert.equal(week.length, 7);
    assert.equal(week[0].date, "2026-12-08");
    assert.equal(week[4].calories, 800);
    assert.equal(week[4].protein, 30);
    assert.equal(week[6].calories, 650);
    assert.equal(week[5].meals, 0);
    assert.ok(hasMacros(week));
    assert.deepEqual(barHeights([0, 400, 800], 90), [0, 45, 90]);
    assert.deepEqual(barHeights([0, 0], 90), [0, 0]);
  });
});

describe("new copy in three languages (NB-16)", () => {
  it("has the same keys and no Chinese characters in Korean", () => {
    for (const group of ["cook", "kitchen", "pantryAdd", "today", "trend"] as const) {
      assert.deepEqual(Object.keys(zh[group]).sort(), Object.keys(ko[group]).sort());
      assert.deepEqual(Object.keys(en[group]).sort(), Object.keys(ko[group]).sort());
      for (const text of Object.values(ko[group])) assert.equal(HAN.test(text), false, text);
    }
  });
});
