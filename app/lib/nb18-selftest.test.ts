import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";
import { ko } from "../i18n/messages/ko";
import { zh } from "../i18n/messages/zh";
import { en } from "../i18n/messages/en";
import { addToIngredientField, matchInIngredientField } from "./inventory";
import { syncPantry } from "./pantry";
import { splitIngredients } from "./shopping";
import { dexEntries } from "./gamification";
import { EMPTY_CONDITIONS } from "./conditions";
import { templatesFor, tidyLibraryIngredient, toRecipe } from "./recipe-library";

process.env.NEXT_PUBLIC_RELAY_URL = "https://relay.test/api";
process.env.NEXT_PUBLIC_STATIC_HOST = "true";

type Api = typeof import("./client-api");
let api: Api;
const realFetch = globalThis.fetch;
before(async () => {
  api = await import("./client-api");
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const HAN = /[\u3400-\u9fff]/;
const HANGUL = /[\uac00-\ud7a3]/;

describe("owned-ingredients field stays in step with the pantry", () => {
  it("the shared empty form keeps buckwheat unchecked", () => {
    assert.equal(EMPTY_CONDITIONS.restrictions, "");
  });

  it("adds new names and skips synonyms of owned items", () => {
    assert.equal(addToIngredientField("牛肉, 番茄", ["西红柿", "鸡蛋", "牛肉"]), "牛肉, 番茄, 鸡蛋");
    assert.equal(addToIngredientField("", ["간장", "간장"]), "간장");
    assert.equal(matchInIngredientField("牛肉, 番茄", "西红柿"), "番茄");
    assert.equal(matchInIngredientField("牛肉, 番茄", "鸡蛋"), null);
  });

  it("items moved from the shopping list survive the home pantry sync", () => {
    const pantry = [
      { name: "牛肉", amount: "600g", purchasedOn: null, expiresOn: null },
      { name: "酱油", amount: "1瓶", purchasedOn: "2026-12-16", expiresOn: null },
    ];
    const field = addToIngredientField("牛肉", pantry.map((p) => p.name));
    const synced = syncPantry(splitIngredients(field), pantry);
    assert.deepEqual(synced.map((p) => [p.name, p.amount]), [["牛肉", "600g"], ["酱油", "1瓶"]]);
  });
});

describe("playground ingredient log follows the UI language", () => {
  it("shows Korean keys in Chinese and English and merges same names", () => {
    const zhList = dexEntries({ 소고기: 2, 토마토: 1 }, "zh");
    assert.ok(zhList.every(([n]) => !HANGUL.test(n)), JSON.stringify(zhList));
    assert.equal(zhList[0][1], 2);
    const enList = dexEntries({ 소고기: 1, 토마토: 1 }, "en");
    assert.ok(enList.every(([n]) => !HANGUL.test(n) && !HAN.test(n)), JSON.stringify(enList));
    assert.deepEqual(dexEntries({ 소고기: 3 }, "ko"), [["소고기", 3]]);
  });
});

describe("cook-done without amounts", () => {
  it("has a record-only message in every language, Korean without Chinese characters", () => {
    for (const m of [ko, zh, en]) assert.ok(m.cook.recordedOnly.length > 5);
    assert.equal(HAN.test(ko.cook.recordedOnly), false);
    assert.match(ko.cook.recordedOnly, /니다\.$/);
  });
});

describe("busy relay retry", () => {
  const COND = { ingredients: "牛肉, 青菜", servings: 2, cookMinutes: 20, preferences: "", restrictions: "", locale: "zh" };
  const meal = { slot: "lunch", title: "牛肉炒青菜", description: "x", ingredients: [{ name: "牛肉", amount: "200g" }], steps: ["炒熟。"], cookMinutes: 15, servings: 2, nutrition: { calories: 400, protein: 30, carbs: 20, fat: 15 } };
  const text = JSON.stringify({ days: [{ date: "2026-12-14", meals: [meal] }] });

  function relay(statuses: number[]) {
    let calls = 0;
    globalThis.fetch = (async () => {
      const status = statuses[Math.min(calls, statuses.length - 1)];
      calls += 1;
      const body = status === 200 ? { text, provider: "zhipu" } : { error: "busy" };
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    return () => calls;
  }

  it("retries one 502 and keeps the AI plan", async () => {
    const calls = relay([502, 200]);
    const out = await api.requestWeeklyPlan({ startDate: "2026-12-14", conditions: COND, pinned: [] });
    assert.equal(calls(), 2);
    assert.equal(out.ok, true);
    if (out.ok) assert.equal(out.plan.provider, "zhipu");
  });

  it("falls back to the library after a second busy answer", async () => {
    const calls = relay([503, 503, 503]);
    const out = await api.requestWeeklyPlan({ startDate: "2026-12-14", conditions: COND, pinned: [] });
    assert.equal(calls(), 2);
    assert.equal(out.ok, true);
    if (out.ok) assert.equal(out.plan.usedMock, true);
  });

  it("only retries statuses that mean busy, and only with time left", () => {
    assert.equal(api.isRetryableStatus(502), true);
    assert.equal(api.isRetryableStatus(400), false);
    assert.equal(api.hasTimeForRetry(0, 110_000, 10_000), true);
    assert.equal(api.hasTimeForRetry(0, 110_000, 60_000), false);
  });
});

describe("built-in English recipe ingredient names", () => {
  it("moves cookbook units and notes out of the name", () => {
    assert.deepEqual(tidyLibraryIngredient({ name: "C (4 oz) lean pork, thinly sliced", amount: "1" }), { name: "lean pork", amount: "1 cup" });
    assert.deepEqual(tidyLibraryIngredient({ name: "3½ C precooked mung beans (from 1¾ C dried beans)", amount: "to taste" }), { name: "precooked mung beans", amount: "3½ cups" });
    assert.deepEqual(tidyLibraryIngredient({ name: "C water", amount: "4" }), { name: "water", amount: "4 cups" });
    assert.deepEqual(tidyLibraryIngredient({ name: "fresh garlic, crushed (or 1 Tbsp minced)", amount: "2 cloves" }), { name: "fresh garlic", amount: "2 cloves" });
  });

  it("tidies the few messy Chinese lines and leaves no unit fragments in English recipes", () => {
    assert.deepEqual(tidyLibraryIngredient({ name: "2cm 两段葱段", amount: "适量" }), { name: "葱", amount: "适量" });
    assert.deepEqual(tidyLibraryIngredient({ name: "两片姜片，葱花", amount: "适量" }), { name: "姜、葱", amount: "适量" });
    const plain = { name: "牛腩", amount: "500g" };
    assert.equal(tidyLibraryIngredient(plain), plain);
    const cond = { ...EMPTY_CONDITIONS, ingredients: "beef", locale: "en" as const };
    templatesFor("en").forEach((t, i) => {
      for (const ing of toRecipe(t, cond, i).ingredients) {
        assert.doesNotMatch(ing.name, /^(C|Tbsp|tsp)\b|[()]|^[½¼¾⅓⅔⅛]/, ing.name);
        assert.ok(ing.name.trim().length > 0);
      }
    });
  });
});
