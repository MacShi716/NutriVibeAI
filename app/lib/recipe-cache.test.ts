import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RECIPE_CACHE_MAX,
  RECIPE_CACHE_TTL_MS,
  readRecipeCache,
  recipeCacheKey,
  writeRecipeCache,
  type CacheStore,
} from "./recipe-cache";
import type { GenerateResult } from "./types";

function memoryStore(): CacheStore & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

function result(provider: "zhipu" | "mock", n = 1): GenerateResult {
  return {
    conditions: { ingredients: "牛肉, 青菜", servings: 2, cookMinutes: 20, preferences: "", restrictions: "", locale: "zh" },
    recipes: Array.from({ length: n }, (_, i) => ({
      id: "r" + i,
      title: "牛肉炒青菜" + i,
      description: "家常菜",
      ingredients: [{ name: "牛肉", amount: "200g" }],
      steps: ["炒熟"],
      cookMinutes: 15,
      servings: 2,
      nutrition: { calories: 300, protein: 20, carbs: 10, fat: 10 },
    })),
    warnings: [],
    usedMock: provider === "mock",
    provider,
    generatedAt: "2026-12-12T00:00:00.000Z",
    locale: "zh",
  };
}

describe("recipe cache", () => {
  it("key ignores property order but not values or language", () => {
    const a = recipeCacheKey({ ingredients: "牛肉", servings: 2, locale: "zh" });
    assert.equal(a, recipeCacheKey({ locale: "zh", servings: 2, ingredients: "牛肉" }));
    assert.notEqual(a, recipeCacheKey({ ingredients: "牛肉", servings: 3, locale: "zh" }));
    assert.notEqual(a, recipeCacheKey({ ingredients: "牛肉", servings: 2, locale: "ko" }));
    assert.notEqual(
      recipeCacheKey({ ingredients: "a", expiringIngredients: ["a"] }),
      recipeCacheKey({ ingredients: "a", expiringIngredients: [] })
    );
  });

  it("returns a stored AI result and expires it after the TTL", () => {
    const store = memoryStore();
    writeRecipeCache(store, "k", result("zhipu"), 1_000);
    assert.equal(readRecipeCache(store, "k", 1_000 + RECIPE_CACHE_TTL_MS - 1)?.provider, "zhipu");
    assert.equal(readRecipeCache(store, "k", 1_000 + RECIPE_CACHE_TTL_MS), null);
    assert.equal(readRecipeCache(store, "other", 2_000), null);
  });

  it("never caches demo/library or empty results", () => {
    const store = memoryStore();
    writeRecipeCache(store, "k", result("mock"), 1_000);
    writeRecipeCache(store, "k", result("zhipu", 0), 1_000);
    assert.equal(readRecipeCache(store, "k", 1_001), null);
    assert.deepEqual(store.data, {});
  });

  it("keeps only the newest entries and replaces the same key", () => {
    const store = memoryStore();
    for (let i = 0; i < RECIPE_CACHE_MAX + 2; i++) writeRecipeCache(store, "k" + i, result("zhipu"), 1_000 + i);
    assert.equal(readRecipeCache(store, "k0", 2_000), null);
    assert.ok(readRecipeCache(store, "k" + (RECIPE_CACHE_MAX + 1), 2_000));
    writeRecipeCache(store, "k6", result("zhipu", 2), 3_000);
    assert.equal(readRecipeCache(store, "k6", 3_001)?.recipes.length, 2);
  });

  it("survives a missing store, corrupt data and a full store", () => {
    assert.equal(readRecipeCache(null, "k"), null);
    writeRecipeCache(null, "k", result("zhipu"));
    const bad: CacheStore = { getItem: () => "{not json", setItem: () => undefined };
    assert.equal(readRecipeCache(bad, "k"), null);
    const full: CacheStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    assert.doesNotThrow(() => writeRecipeCache(full, "k", result("zhipu")));
  });
});
