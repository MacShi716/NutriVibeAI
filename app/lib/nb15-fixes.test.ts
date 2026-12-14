import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWeeklyPlan, swapWeeklyMeal } from "./mealplan";
import { finalizeRecipes, restrictedHits } from "./gemini";
import { addShoppingItem, buildShoppingList, calcOwnedUsage, categorizeItem, normalizeShoppingItems, removeShoppingItem } from "./shopping";
import { cleanIngredientName, localizeIngredientNames } from "./ingredient-names";
import { perServingNutrition, saneRecipePortion, MAX_SERVING_KCAL } from "./portion";
import { ZH_RECIPES } from "./recipe-library";
import { localizeMessage } from "../i18n/text";
import { zh } from "../i18n/messages/zh";
import { en } from "../i18n/messages/en";
import { RESTRICTION_PRESETS } from "./restrictions";
import type { Recipe, UserConditions } from "./types";

const HANGUL = /[\uac00-\ud7a3]/;
const BUCKWHEAT = /荞麦|메밀|냉면|막국수|소바|soba|buckwheat|冷面/i;

function cond(partial: Partial<UserConditions>): UserConditions {
  return { ingredients: "", preferences: "", restrictions: "", servings: 2, cookMinutes: 30, ...partial };
}

function titles(plan: Awaited<ReturnType<typeof createWeeklyPlan>>): string[] {
  return plan.days.flatMap((d) => d.meals.map((m) => m.recipe?.title ?? "")).filter(Boolean);
}

function recipe(partial: Partial<Recipe>): Recipe {
  return {
    id: "x",
    title: "测试",
    description: "",
    ingredients: [],
    steps: ["a"],
    cookMinutes: 20,
    servings: 2,
    nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0 },
    ...partial,
  };
}

describe("weekly plan (NB-15)", () => {
  for (const locale of ["zh", "ko", "en"] as const) {
    it(`has no repeated dish in one week (${locale})`, async () => {
      const ingredients = locale === "zh" ? "牛肉, 番茄, 西兰花, 胡萝卜, 洋葱" : locale === "ko" ? "소고기, 토마토, 브로콜리, 당근, 양파" : "beef, tomato, broccoli, carrot, onion";
      const plan = await createWeeklyPlan({ conditions: cond({ ingredients, locale }), expiringIngredients: [], startDate: "2026-12-14", pinned: [], allowRemote: false });
      const list = titles(plan);
      assert.equal(list.length, 21);
      assert.equal(new Set(list).size, list.length, list.join(" / "));
    });
  }

  it("leaves out buckwheat dishes when 메밀 is checked, in library fill and AI text", async () => {
    const aiText = JSON.stringify({
      days: [{ date: "2026-12-14", meals: [
        { slot: "breakfast", title: "冷面", description: "", ingredients: [{ name: "面", amount: "200g" }, { name: "黄瓜", amount: "1根" }], steps: ["煮"], cookMinutes: 10, servings: 2, nutrition: {} },
        { slot: "lunch", title: "番茄炒牛肉", description: "", ingredients: [{ name: "牛肉", amount: "200g" }, { name: "番茄", amount: "2个" }], steps: ["炒"], cookMinutes: 10, servings: 2, nutrition: {} },
      ] }],
    });
    const plan = await createWeeklyPlan({
      conditions: cond({ ingredients: "荞麦面, 黄瓜, 胡萝卜, 牛肉", restrictions: "메밀", locale: "zh" }),
      expiringIngredients: [], startDate: "2026-12-14", pinned: [], allowRemote: false, aiText,
    });
    const meals = plan.days.flatMap((d) => d.meals.map((m) => m.recipe)).filter((r): r is Recipe => r !== null);
    for (const r of meals) {
      assert.equal(BUCKWHEAT.test(r.title + r.ingredients.map((i) => i.name).join()), false, r.title);
    }
    assert.ok(meals.some((r) => r.title === "番茄炒牛肉"));
  });

  it("treats 냉면, 메밀국수, soba as buckwheat but keeps the preset unchecked by default", () => {
    assert.ok(RESTRICTION_PRESETS.includes("메밀"));
    assert.equal(cond({}).restrictions, "");
    for (const title of ["물냉면", "메밀국수", "Cold soba salad", "酱拌荞麦面"]) {
      assert.ok(restrictedHits({ title, ingredients: [{ name: "면", amount: "1" }] }, "메밀").length > 0, title);
    }
    assert.equal(restrictedHits({ title: "번테기", ingredients: [{ name: "감자", amount: "1개" }] }, "메밀").length, 0);
  });

  it("swap never returns the current dish when the remote call fails", async () => {
    const c = cond({ ingredients: "牛肉, 番茄, 西兰花, 胡萝卜, 洋葱", locale: "zh" });
    const plan = await createWeeklyPlan({ conditions: c, expiringIngredients: [], startDate: "2026-12-14", pinned: [], allowRemote: false });
    const all = titles(plan);
    const first = all[0];
    const out = await swapWeeklyMeal({ conditions: c, expiringIngredients: [], slot: "breakfast", avoidTitles: all, allowRemote: false });
    assert.ok(out.recipe);
    assert.notEqual(out.recipe!.title, first);
    assert.equal(all.includes(out.recipe!.title), false);
  });
});

describe("calories per serving (NB-15)", () => {
  it("scales a whole-pot recipe such as 酱牛肉 to a sane per-person share", () => {
    const pot = ZH_RECIPES.find((r) => r.title === "酱牛肉");
    assert.ok(pot);
    const finalized = finalizeRecipes([recipe({ title: pot!.title, ingredients: pot!.ingredients, servings: 2 })], cond({ locale: "zh" }));
    const per = perServingNutrition(finalized.recipes[0]).calories;
    assert.ok(per > 200 && per <= MAX_SERVING_KCAL, String(per));
  });

  it("counts buckwheat noodles instead of reporting 28 kcal", () => {
    const r = saneRecipePortion(recipe({ ingredients: [{ name: "荞麦面", amount: "100g" }, { name: "黄瓜", amount: "0.5根" }] }));
    assert.ok(r.nutrition.calories >= 300, String(r.nutrition.calories));
  });

  it("uses per-person calories for the goal percentage", () => {
    const r = finalizeRecipes([recipe({ ingredients: [{ name: "牛肉", amount: "400g" }], servings: 2 })], cond({ goalCalories: 2000 }));
    assert.equal(r.recipes[0].nutrition.goalPct, Math.round((500 / 2000) * 100));
  });
});

describe("shopping list (NB-15)", () => {
  const owned = "계란, 토마토, 당근, 양파, 브로ccoli, 牛肉";
  const ings = [
    { name: "西红柿", amount: "3个" },
    { name: "牛腩", amount: "500g" },
    { name: "2cm 两段葱段", amount: "适量" },
    { name: "两片姜片，葱花", amount: "适量" },
    { name: "鸡蛋", amount: "2个" },
    { name: "西兰花", amount: "1颗" },
    { name: "牛奶", amount: "200ml" },
    { name: "生抽", amount: "15ml" },
    { name: "大米", amount: "100g" },
    { name: "活虾", amount: "250g" },
  ];

  it("deducts what is on hand across languages and reports real usage", () => {
    const names = buildShoppingList(ings, owned).map((i) => i.name);
    for (const gone of ["西红柿", "牛腩", "鸡蛋", "西兰花"]) assert.equal(names.includes(gone), false, gone);
    assert.ok(calcOwnedUsage(ings, owned).pct > 0);
  });

  it("strips amounts and cuts from names", () => {
    assert.equal(cleanIngredientName("2cm 两段葱段"), "葱");
    assert.equal(cleanIngredientName("姜各"), "姜");
    assert.equal(cleanIngredientName("다진 마늘"), "마늘");
    assert.equal(cleanIngredientName("八角"), "八角");
    assert.equal(cleanIngredientName("两片姜片"), "姜");
    assert.equal(buildShoppingList([{ name: "清水", amount: "500ml" }, { name: "香叶", amount: "1片" }], "").map((i) => i.name).join(), "香叶");
    assert.equal(categorizeItem("香叶").key, "sauce");
    assert.equal(categorizeItem("八角").key, "sauce");
    const names = buildShoppingList(ings, owned).map((i) => i.name);
    assert.ok(names.includes("葱") && names.includes("姜"));
    assert.equal(names.some((n) => /\d|段|片/.test(n)), false, names.join());
  });

  it("puts items in real groups instead of 其他", () => {
    assert.equal(categorizeItem("葱").key, "veggie");
    assert.equal(categorizeItem("牛奶").key, "dairy");
    assert.equal(categorizeItem("生抽").key, "sauce");
    assert.equal(categorizeItem("大米").key, "grain");
    assert.equal(categorizeItem("活虾").key, "seafood");
    assert.equal(categorizeItem("牛腩").key, "meat");
    assert.equal(categorizeItem("양파").key, "veggie");
    assert.equal(categorizeItem("chicken breast").key, "meat");
  });

  it("adds and removes manual items and cleans old saved lists", () => {
    const added = addShoppingItem([], "纸巾", "1包");
    assert.deepEqual(added.map((i) => [i.name, i.amount, i.manual]), [["纸巾", "1包", true]]);
    assert.equal(removeShoppingItem(added, "纸巾").length, 0);
    const old = normalizeShoppingItems([{ name: "2cm 两段葱段", amount: "适量", checked: false }, { name: "葱", amount: "1根", checked: false }]);
    assert.deepEqual(old.map((i) => [i.name, i.amount]), [["葱", "1根"]]);
  });
});

describe("photo names and notes in the UI language (NB-15)", () => {
  it("returns Chinese and English names and repairs 브로ccoli", () => {
    assert.deepEqual(localizeIngredientNames(["브로ccoli", "토마토", "계란"], "zh"), ["西兰花", "番茄", "鸡蛋"]);
    assert.deepEqual(localizeIngredientNames(["브로ccoli", "당근"], "en"), ["broccoli", "carrot"]);
    assert.deepEqual(localizeIngredientNames(["브로ccoli", "西兰花"], "ko"), ["브로콜리"]);
    assert.deepEqual(localizeIngredientNames(["Aubergine", "carrots", "黄瓜", "ブロccoli"], "ko"), ["가지", "당근", "오이", "브로콜리"]);
    assert.deepEqual(localizeIngredientNames(["ブロccoli"], "zh"), ["西兰花"]);
  });

  it("translates the nutrition notes on the detail page", () => {
    for (const note of [
      "내부 영양 참고 데이터(nutrition-data.json) 기반 추정치이며 참고용입니다.",
      "AI 생성 참고 수치이며, 실제 영양 정보는 내부 데이터 기준으로 재계산됩니다.",
      "한 냄비 분량으로 적힌 재료를 1인분 기준으로 줄여 다시 계산했습니다.",
    ]) {
      assert.equal(HANGUL.test(localizeMessage(note, zh)), false);
      assert.equal(HANGUL.test(localizeMessage(note, en)), false);
    }
  });
});
