import type { Recipe, WeeklyPlan } from "./types";

function usableId(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value !== "undefined" && value !== "null";
}

/**
 * AI responses may omit recipe ids. Detail links and favorites look recipes
 * up by id, so give every recipe a stable, unique id once, before it is saved.
 * Existing ids are kept; missing or duplicate ones get `r-<stamp>-<i>`.
 */
export function ensureRecipeIds<T extends Partial<Pick<Recipe, "id">>>(recipes: T[], stamp: number = Date.now()): (T & { id: string })[] {
  const seen = new Set<string>();
  return recipes.map((recipe, i) => {
    let id = usableId(recipe.id) ? recipe.id.trim() : `r-${stamp}-${i}`;
    if (seen.has(id)) id = `${id}-${i}`;
    seen.add(id);
    return { ...recipe, id };
  });
}

/** Same for a weekly plan: every planned meal recipe gets a usable, unique id. */
export function ensurePlanRecipeIds(plan: WeeklyPlan, stamp: number = Date.now()): WeeklyPlan {
  let n = 0;
  const seen = new Set<string>();
  return {
    ...plan,
    days: plan.days.map((day) => ({
      ...day,
      meals: day.meals.map((meal) => {
        if (!meal.recipe) return meal;
        const i = n++;
        let id = usableId(meal.recipe.id) ? meal.recipe.id.trim() : `r-${stamp}-p${i}`;
        if (seen.has(id)) id = `${id}-p${i}`;
        seen.add(id);
        return { ...meal, recipe: { ...meal.recipe, id } };
      }),
    })),
  };
}
