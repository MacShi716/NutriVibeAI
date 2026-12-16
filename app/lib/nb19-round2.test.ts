import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ko } from "../i18n/messages/ko";
import { zh } from "../i18n/messages/zh";
import { en } from "../i18n/messages/en";
import {
  normalizeConditions,
  normalizeDailyEntries,
  normalizeLastResult,
  normalizePantry,
  normalizeRecipes,
  normalizeShopping,
  normalizeWeeklyPlan,
} from "./stored-shape";

describe("old or hand-edited saves load without crashing", () => {
  it("fills missing condition fields and keeps buckwheat unchecked", () => {
    const c = normalizeConditions({ ingredients: "두부", servings: 2, cookMinutes: 20 });
    assert.ok(c);
    assert.equal(c!.preferences, "");
    assert.equal(c!.restrictions, "");
    assert.equal(c!.prioritizeExpiring, false);
    assert.equal(normalizeConditions("x"), null);
    assert.equal(normalizeConditions({ servings: "abc" })!.servings, 2);
  });

  it("repairs an old last result with half-filled recipes", () => {
    const r = normalizeLastResult({ recipes: [{ title: "옛 레시피", ingredients: [{ name: "두부" }, "간장"], steps: ["끓입니다", 3] }, { foo: 1 }] });
    assert.ok(r);
    assert.equal(r!.recipes.length, 1);
    assert.deepEqual(r!.recipes[0].ingredients, [{ name: "두부", amount: "" }, { name: "간장", amount: "" }]);
    assert.deepEqual(r!.recipes[0].steps, ["끓입니다", "3"]);
    assert.equal(r!.recipes[0].nutrition.calories, 0);
    assert.equal(r!.conditions.ingredients, "");
    assert.equal(normalizeLastResult({ recipes: "nope" }), null);
  });

  it("keeps only usable weekly plan meals", () => {
    const p = normalizeWeeklyPlan({ startDate: "2026-11-02", days: [{ date: "2026-11-02", meals: [{ slot: "lunch" }, { slot: "snack" }] }, { date: "bad" }] });
    assert.ok(p);
    assert.equal(p!.days.length, 1);
    assert.deepEqual(p!.days[0].meals, [{ slot: "lunch", recipe: null, pinned: false }]);
    assert.equal(normalizeWeeklyPlan({ days: [] }), null);
  });

  it("reads the old array shopping list and pantry rows without amounts", () => {
    assert.deepEqual(normalizeShopping([{ name: "간장", amount: "1병", checked: false }]).items, [{ name: "간장", amount: "1병", checked: false }]);
    assert.deepEqual(normalizeShopping({ items: null }).items, []);
    assert.deepEqual(normalizePantry([{ name: "두부" }, "달걀", { amount: "1" }]), [
      { name: "두부", amount: null, purchasedOn: null, expiresOn: null },
      { name: "달걀", amount: null, purchasedOn: null, expiresOn: null },
    ]);
  });

  it("drops broken favorites and fixes log entries", () => {
    assert.deepEqual(normalizeRecipes("not json"), []);
    const e = normalizeDailyEntries([{ title: "x" }, 5]);
    assert.equal(e.length, 1);
    assert.equal(e[0].calories, 0);
    assert.ok(e[0].id);
  });
});

describe("empty ingredient message", () => {
  it("exists in every language, Korean formal and without Chinese characters", () => {
    for (const m of [ko, zh, en]) assert.ok(m.errors.needIngredients.length > 5);
    assert.equal(/[\u3400-\u9fff]/.test(ko.errors.needIngredients), false);
    assert.match(ko.errors.needIngredients, /주세요\.$/);
  });
});
