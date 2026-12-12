import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alignResultLanguage, hasHangul, hasKoreanText, isWrongLanguageForUi } from "./recipe-language";
import type { GenerateResult, Recipe } from "./types";

function recipe(id: string, title: string, description: string, names: string[]): Recipe {
  return {
    id,
    title,
    description,
    ingredients: names.map((name) => ({ name, amount: "100g" })),
    steps: [description],
    cookMinutes: 15,
    servings: 2,
    nutrition: { calories: 300, protein: 20, carbs: 6, fat: 10 },
  };
}

function result(locale: "ko" | "zh" | "en", recipes: Recipe[]): GenerateResult {
  return {
    conditions: { ingredients: "鸡蛋, 豆腐, 西红柿", servings: 2, cookMinutes: 20, preferences: "", restrictions: "", locale },
    recipes,
    warnings: [],
    usedMock: false,
    provider: "zhipu",
    generatedAt: "2026-12-10T00:00:00.000Z",
    locale,
  };
}

describe("recipe language alignment", () => {
  it("detects Korean text", () => {
    assert.equal(hasKoreanText([recipe("a", "계란 품빵", "간단하고 맛있는", ["계란"])]), true);
    assert.equal(hasKoreanText([recipe("b", "西红柿炒鸡蛋", "家常菜", ["鸡蛋"])]), false);
  });

  it("replaces Korean relay recipes with zh library picks when the UI is zh", () => {
    const input = result("zh", [recipe("r-1", "계란 품빵", "간단하고 맛있는 계란 품빵", ["계란", "豆腐"])]);
    const out = alignResultLanguage(input, "zh");
    assert.notEqual(out, input);
    assert.ok(out.recipes.length > 0);
    assert.equal(hasKoreanText(out.recipes), false);
    assert.equal(out.usedMock, true);
  });

  it("gives stable ids across repeated alignment so detail links keep working", () => {
    const input = result("zh", [recipe("r-1", "계란 토마토 덮밥", "간단하고 영양가 있는", ["계란"])]);
    const a = alignResultLanguage(input, "zh").recipes.map((r) => r.id);
    const b = alignResultLanguage(input, "zh").recipes.map((r) => r.id);
    assert.deepEqual(a, b);
    assert.ok(a.every((id) => id && id !== "undefined"));
  });

  it("leaves Korean UI results and already-Chinese results untouched", () => {
    const ko = result("ko", [recipe("r-1", "계란 품빵", "간단하고 맛있는", ["계란"])]);
    assert.equal(alignResultLanguage(ko, "ko"), ko);
    const zh = result("zh", [recipe("r-2", "西红柿炒鸡蛋", "家常菜", ["鸡蛋"])]);
    assert.equal(alignResultLanguage(zh, "zh"), zh);
  });
});

describe("wrong-language guard for plans and swaps", () => {
  it("flags Hangul on zh/en screens only", () => {
    assert.equal(hasHangul("牛肉炒青菜"), false);
    assert.equal(hasHangul("소고기볶음"), true);
    assert.equal(isWrongLanguageForUi("소고기볶음", "zh"), true);
    assert.equal(isWrongLanguageForUi("소고기볶음", "en"), true);
    assert.equal(isWrongLanguageForUi("소고기볶음", "ko"), false);
    assert.equal(isWrongLanguageForUi("牛肉炒青菜", "zh"), false);
    assert.equal(isWrongLanguageForUi("Beef stir-fry", "en"), false);
    assert.equal(isWrongLanguageForUi('{"days":[{"meals":[{"title":"鸡蛋汤 (달걀)"}]}]}', "zh"), true);
  });
});
