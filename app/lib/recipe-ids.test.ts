import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ensurePlanRecipeIds, ensureRecipeIds } from "./recipe-ids";
import type { Recipe, WeeklyPlan } from "./types";

function recipe(id: unknown, title = "t"): Recipe {
  return {
    id: id as string,
    title,
    description: "",
    ingredients: [{ name: "달걀", amount: "2개" }],
    steps: ["볶는다."],
    cookMinutes: 10,
    servings: 1,
    nutrition: { calories: 100, protein: 5, carbs: 5, fat: 5 },
  };
}

describe("recipe ids", () => {
  it("gives AI recipes without ids a usable unique id", () => {
    const out = ensureRecipeIds([recipe(undefined), recipe(""), recipe("undefined"), recipe("keep")], 42);
    assert.deepEqual(
      out.map((r) => r.id),
      ["r-42-0", "r-42-1", "r-42-2", "keep"]
    );
    for (const r of out) assert.ok(!`/recipes/view?id=${encodeURIComponent(r.id)}`.includes("undefined"));
  });

  it("makes duplicate ids unique so detail lookup finds the right recipe", () => {
    const out = ensureRecipeIds([recipe("a", "first"), recipe("a", "second")], 1);
    assert.notEqual(out[0].id, out[1].id);
    assert.equal(out.find((r) => r.id === out[1].id)?.title, "second");
  });

  it("fills ids in a remote weekly plan", () => {
    const plan: WeeklyPlan = {
      startDate: "2026-12-07",
      days: [
        {
          date: "2026-12-07",
          meals: [
            { slot: "breakfast", recipe: recipe(undefined), pinned: false },
            { slot: "lunch", recipe: null, pinned: false },
            { slot: "dinner", recipe: recipe(undefined), pinned: false },
          ],
        },
      ],
      conditions: { ingredients: "", preferences: "", restrictions: "", servings: 1, cookMinutes: 20 },
      warnings: [],
      usedMock: false,
      generatedAt: "2026-12-07T00:00:00Z",
    };
    const ids = ensurePlanRecipeIds(plan, 7).days[0].meals.map((m) => m.recipe?.id ?? null);
    assert.deepEqual(ids, ["r-7-p0", null, "r-7-p1"]);
  });
});
