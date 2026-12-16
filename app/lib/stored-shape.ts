import { EMPTY_CONDITIONS } from "./conditions";
import type { DailyLog, GenerateResult, MealSlot, PantryItem, Recipe, UserConditions, WeeklyPlan } from "./types";

/**
 * localStorage may hold data saved by older versions (missing fields, old shapes) or edited by hand.
 * These helpers turn whatever is there into the current shape, or null when nothing usable is left,
 * so a page never crashes on an old save.
 */

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : fallback;
}
function num(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}
function optNum(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
const LOCALES = ["ko", "zh", "en"] as const;
function locale(v: unknown): "ko" | "zh" | "en" | undefined {
  return (LOCALES as readonly unknown[]).includes(v) ? (v as "ko" | "zh" | "en") : undefined;
}

export function normalizeConditions(raw: unknown): UserConditions | null {
  if (!isObj(raw)) return null;
  const out: UserConditions = {
    ...EMPTY_CONDITIONS,
    ingredients: str(raw.ingredients),
    preferences: str(raw.preferences),
    restrictions: str(raw.restrictions),
    servings: num(raw.servings, EMPTY_CONDITIONS.servings) || EMPTY_CONDITIONS.servings,
    cookMinutes: num(raw.cookMinutes, EMPTY_CONDITIONS.cookMinutes) || EMPTY_CONDITIONS.cookMinutes,
    goalCalories: optNum(raw.goalCalories),
    goalProtein: optNum(raw.goalProtein),
    prioritizeExpiring: raw.prioritizeExpiring === true,
  };
  const loc = locale(raw.locale);
  if (loc) out.locale = loc;
  return out;
}

export function normalizeRecipe(raw: unknown): Recipe | null {
  if (!isObj(raw)) return null;
  const title = str(raw.title).trim();
  if (!title) return null;
  const ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : [])
    .map((item) =>
      typeof item === "string" ? { name: item, amount: "" } : isObj(item) ? { name: str(item.name), amount: str(item.amount) } : null
    )
    .filter((item): item is { name: string; amount: string } => !!item && item.name.trim() !== "");
  const steps = (Array.isArray(raw.steps) ? raw.steps : []).map((s) => str(s)).filter((s) => s.trim() !== "");
  const n = isObj(raw.nutrition) ? raw.nutrition : {};
  const nutrition: Recipe["nutrition"] = {
    calories: num(n.calories),
    protein: num(n.protein),
    carbs: num(n.carbs),
    fat: num(n.fat),
  };
  if (typeof n.note === "string") nutrition.note = n.note;
  if (n.goalPct === null || typeof n.goalPct === "number") nutrition.goalPct = n.goalPct as number | null;
  return {
    id: str(raw.id),
    title,
    description: str(raw.description),
    ingredients,
    steps,
    cookMinutes: num(raw.cookMinutes, 20) || 20,
    servings: num(raw.servings, 2) > 0 ? num(raw.servings, 2) : 2,
    nutrition,
  };
}

export function normalizeRecipes(raw: unknown): Recipe[] {
  return (Array.isArray(raw) ? raw : []).map(normalizeRecipe).filter((r): r is Recipe => r !== null);
}

export function normalizeLastResult(raw: unknown): GenerateResult | null {
  if (!isObj(raw) || !Array.isArray(raw.recipes)) return null;
  const out: GenerateResult = {
    conditions: normalizeConditions(raw.conditions) ?? { ...EMPTY_CONDITIONS },
    recipes: normalizeRecipes(raw.recipes),
    warnings: (Array.isArray(raw.warnings) ? raw.warnings : []).map((w) => str(w)).filter(Boolean),
    usedMock: raw.usedMock === true,
    generatedAt: str(raw.generatedAt, new Date(0).toISOString()),
  };
  if (raw.provider === "zhipu" || raw.provider === "mock") out.provider = raw.provider;
  const loc = locale(raw.locale);
  if (loc) out.locale = loc;
  return out;
}

const SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner"];

export function normalizeWeeklyPlan(raw: unknown): WeeklyPlan | null {
  if (!isObj(raw) || !Array.isArray(raw.days)) return null;
  const days = raw.days
    .filter(isObj)
    .map((day) => ({
      date: str(day.date),
      meals: (Array.isArray(day.meals) ? day.meals : [])
        .filter(isObj)
        .filter((m) => SLOTS.includes(m.slot as MealSlot))
        .map((m) => ({ slot: m.slot as MealSlot, recipe: normalizeRecipe(m.recipe), pinned: m.pinned === true })),
    }))
    .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day.date));
  if (days.length === 0) return null;
  const plan: WeeklyPlan = {
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(str(raw.startDate)) ? str(raw.startDate) : days[0].date,
    days,
    conditions: normalizeConditions(raw.conditions) ?? { ...EMPTY_CONDITIONS },
    warnings: (Array.isArray(raw.warnings) ? raw.warnings : []).map((w) => str(w)).filter(Boolean),
    usedMock: raw.usedMock === true,
    generatedAt: str(raw.generatedAt, new Date(0).toISOString()),
  };
  if (raw.provider === "zhipu" || raw.provider === "mock") plan.provider = raw.provider;
  const loc = locale(raw.locale);
  if (loc) plan.locale = loc;
  return plan;
}

export function normalizePantry(raw: unknown): PantryItem[] {
  return (Array.isArray(raw) ? raw : [])
    .map((item) => (typeof item === "string" ? { name: item } : item))
    .filter(isObj)
    .map((item) => ({
      name: str(item.name).trim(),
      amount: typeof item.amount === "string" && item.amount.trim() ? item.amount : null,
      purchasedOn: typeof item.purchasedOn === "string" ? item.purchasedOn : null,
      expiresOn: typeof item.expiresOn === "string" ? item.expiresOn : null,
    }))
    .filter((item) => item.name !== "");
}

export type StoredShopping = { items: { name: string; amount: string; checked: boolean }[]; updatedAt: string | null };

export function normalizeShopping(raw: unknown): StoredShopping {
  const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.items) ? raw.items : [];
  const items = list
    .filter(isObj)
    .map((item) => {
      const row: { name: string; amount: string; checked: boolean; manual?: boolean } = {
        name: str(item.name).trim(),
        amount: str(item.amount),
        checked: item.checked === true,
      };
      if (item.manual === true) row.manual = true;
      return row;
    })
    .filter((item) => item.name !== "");
  return { items, updatedAt: isObj(raw) && typeof raw.updatedAt === "string" ? raw.updatedAt : null };
}

export function normalizeDailyEntries(raw: unknown): DailyLog["entries"] {
  return (Array.isArray(raw) ? raw : []).filter(isObj).map((e, i) => {
    const entry: DailyLog["entries"][number] = {
      id: str(e.id) || `entry-${i}`,
      title: str(e.title),
      calories: num(e.calories),
      protein: num(e.protein),
      carbs: num(e.carbs),
      fat: num(e.fat),
      loggedAt: str(e.loggedAt),
    };
    const s = optNum(e.servingsLogged);
    if (s !== null && s > 0) entry.servingsLogged = s;
    return entry;
  });
}
