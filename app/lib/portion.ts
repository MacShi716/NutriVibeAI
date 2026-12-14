import { estimateNutrition } from "./nutrition";
import type { Recipe } from "./types";

/** Upper bound for one person's share of one dish. Above this the amounts are a batch, not a meal. */
export const MAX_SERVING_KCAL = 1200;
/** Share a scaled-down batch dish is brought back to, per person. */
export const TARGET_SERVING_KCAL = 650;

export const PORTION_SCALED_NOTE = "한 냄비 분량으로 적힌 재료를 1인분 기준으로 줄여 다시 계산했습니다.";

function servingsOf(recipe: Pick<Recipe, "servings">): number {
  return Number.isFinite(recipe.servings) && recipe.servings > 0 ? recipe.servings : 1;
}

/** Calories and macros for one person: the recipe total divided by its servings. */
export function perServingNutrition(recipe: Pick<Recipe, "nutrition" | "servings">): {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
} {
  const n = servingsOf(recipe);
  return {
    calories: Math.round(recipe.nutrition.calories / n),
    protein: Math.round((recipe.nutrition.protein / n) * 10) / 10,
    carbs: Math.round((recipe.nutrition.carbs / n) * 10) / 10,
    fat: Math.round((recipe.nutrition.fat / n) * 10) / 10,
  };
}

function round(value: number, unit: string): string {
  if (/^(g|kg|ml|l|克|千克|毫升|升|그램)$/i.test(unit)) {
    const step = value >= 50 ? 10 : 5;
    return String(Math.max(step, Math.round(value / step) * step));
  }
  const half = Math.round(value * 2) / 2;
  return String(Math.max(0.5, half));
}

/** Scale the leading number of an amount such as "2000g" or "4个". Text amounts stay as they are. */
export function scaleAmountBy(amount: string, factor: number): string {
  const match = amount.match(/^\s*(\d+(?:\.\d+)?)\s*([^\d\s]*)(.*)$/);
  if (!match || !Number.isFinite(factor) || factor <= 0 || factor === 1) return amount;
  const value = parseFloat(match[1]) * factor;
  return round(value, match[2]) + match[2] + match[3];
}

/**
 * Sanity check for one dish. When one person's share is above MAX_SERVING_KCAL the
 * ingredient list was written for a whole pot (2 kg of beef shank for "2 servings"),
 * so the amounts are scaled down to about TARGET_SERVING_KCAL per person and the
 * nutrition is recalculated. Calories always come from the ingredients.
 */
export function saneRecipePortion(recipe: Recipe): Recipe {
  const nutrition = estimateNutrition(recipe);
  const servings = servingsOf(recipe);
  const per = nutrition.calories / servings;
  if (per <= MAX_SERVING_KCAL) return { ...recipe, nutrition: { ...recipe.nutrition, ...nutrition } };
  const factor = (TARGET_SERVING_KCAL * servings) / nutrition.calories;
  const ingredients = recipe.ingredients.map((item) => ({ ...item, amount: scaleAmountBy(item.amount, factor) }));
  const scaled: Recipe = { ...recipe, ingredients };
  const next = estimateNutrition(scaled);
  return { ...scaled, nutrition: { ...next, note: PORTION_SCALED_NOTE } };
}
