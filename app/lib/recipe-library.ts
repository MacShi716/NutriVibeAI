import type { Locale } from "../i18n/locale";
import { parseLocale } from "../i18n/locale";
import enSource from "../data/recipes/en.json";
import zhSource from "../data/recipes/zh.json";
import { translateToKorean } from "./alias";
import { cleanIngredientName } from "./ingredient-names";
import { mockRecipes } from "./mock";
import { estimateNutrition } from "./nutrition";
import { saneRecipePortion } from "./portion";
import { splitIngredients } from "./shopping";
import type { Recipe, UserConditions } from "./types";

export type LibraryIngredient = { name: string; amount: string };

export type LibraryRecipe = {
  id: string;
  matches: string[];
  main: string;
  category?: "meal" | "side" | "snack" | "dessert";
  title: string;
  description: string;
  ingredients: LibraryIngredient[];
  steps: string[];
  cookMinutes: number;
};

export const ZH_RECIPES = zhSource as LibraryRecipe[];
export const EN_RECIPES = enSource as LibraryRecipe[];

export function localeOf(value: { locale?: string | null } | string | null | undefined): Locale {
  if (typeof value === "string" || value == null) return parseLocale(value);
  return parseLocale(value.locale);
}

export function templatesFor(locale: Locale): LibraryRecipe[] {
  switch (locale) {
    case "zh":
      return ZH_RECIPES;
    case "en":
      return EN_RECIPES;
    default:
      return [];
  }
}

function normalize(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

/** Compare names after mapping them onto the Korean alias table used by mock.ts. */
function includes(a: string, b: string): boolean {
  const na = normalize(translateToKorean(a));
  const nb = normalize(translateToKorean(b));
  return na.includes(nb) || nb.includes(na);
}

function scaleAmount(amount: string, servings: number, base = 2): string {
  if (!Number.isFinite(servings) || servings <= 0 || servings === base) return amount;
  const factor = servings / base;
  return amount.replace(/^(\d+(?:\.\d+)?)(?!\/)/, (raw) => {
    const next = parseFloat(raw) * factor;
    return Number.isInteger(next) ? String(next) : String(Math.round(next * 10) / 10);
  });
}

const LEAD_QTY = /^(\d+(?:[./]\d+)?\s*[½¼¾⅓⅔⅛]?|[½¼¾⅓⅔⅛])\s*/;
const EN_UNIT = /^(C|cups?|Tbsp|tbsp|tablespoons?|tsp|teaspoons?|lbs?|oz|ounces?)\b\.?\s*/;
const PREP_WORD = /^(chopped|sliced|diced|crushed|minced|sifted|packed|mashed|shredded|grated|cooked|canned|frozen|drained)\s+/i;

function unitWord(raw: string): string {
  if (/^c$|^cups?$/i.test(raw)) return "cup";
  if (/^tbsp$|^tablespoons?$/i.test(raw)) return "tbsp";
  if (/^tsp$|^teaspoons?$/i.test(raw)) return "tsp";
  if (/^lbs?$/i.test(raw)) return "lb";
  return "oz";
}

/**
 * Built-in English recipes come from public cookbooks whose ingredient lines kept units and notes
 * in the name ("C (4 oz) lean pork, thinly sliced"). Show a plain item name and move the unit
 * into the amount, so the recipe card and the shopping list read cleanly. Matching still uses
 * the template data as it is.
 */
export function tidyLibraryIngredient(item: LibraryIngredient): LibraryIngredient {
  // Only the English cookbook lines need this; Chinese and Korean names are left as they are.
  if (/[\u3400-\u9fff\uac00-\ud7a3]/.test(item.name)) {
    // A few Chinese lines kept cut sizes or two items in one name ("2cm 两段葱段", "两片姜片，葱花").
    if (!/\d|两|各|[，,]/.test(item.name)) return item;
    const parts = Array.from(new Set(item.name.split(/[，,、]/).map(cleanIngredientName).filter(Boolean)));
    return parts.length > 0 ? { name: parts.join("、"), amount: item.amount } : item;
  }
  const original = item.name.replace(/\s+/g, " ").trim();
  let name = original;
  let amount = (item.amount ?? "").trim();
  const q = name.match(LEAD_QTY);
  const afterQty = q ? name.slice(q[0].length) : name;
  const u = afterQty.match(EN_UNIT);
  if (u) {
    const unit = unitWord(u[1]);
    name = afterQty.slice(u[0].length);
    if (q) amount = q[1].replace(/\s+/g, "") + " " + unit;
    else if (/^\d+(?:[./]\d+)?$/.test(amount)) amount = amount + " " + unit;
    if (unit === "cup" && /^\d+[½¼¾⅓⅔⅛]?\s/.test(amount) && (parseFloat(amount) > 1 || /^\d+[½¼¾⅓⅔⅛]/.test(amount))) {
      amount = amount.replace(/ cup$/, " cups");
    }
  } else if (q && afterQty.trim()) {
    // "½ cantaloupe": a bare count in the name becomes the amount when none was given.
    name = afterQty;
    if (!amount || /^to taste$/i.test(amount)) amount = q[1].replace(/\s+/g, "");
  }
  let prev = "";
  while (prev !== name) {
    prev = name;
    name = name.replace(/\s*[([][^)\]]*[)\]]/g, "").trim();
  }
  name = name.replace(/[()[\]]/g, "").split(",")[0].trim();
  while (PREP_WORD.test(name)) name = name.replace(PREP_WORD, "");
  name = name.trim().replace(/[.;:]+$/, "");
  if (!name) return item;
  return name === original && amount === item.amount ? item : { name, amount };
}

export function toRecipe(template: LibraryRecipe, c: UserConditions, index: number): Recipe {
  const servings = c.servings > 0 ? c.servings : 2;
  const limit = c.cookMinutes > 0 ? c.cookMinutes : 20;
  const base: Recipe = {
    id: `${template.id}-${Date.now()}-${index}`,
    title: template.title,
    description: template.description,
    ingredients: template.ingredients.map(tidyLibraryIngredient).map((item) => ({
      name: item.name,
      amount: scaleAmount(item.amount, servings),
    })),
    steps: [...template.steps],
    cookMinutes: Math.min(template.cookMinutes, limit),
    servings,
    nutrition: { calories: 0, protein: 0, carbs: 0, fat: 0 },
  };
  return saneRecipePortion({ ...base, nutrition: estimateNutrition(base) });
}

/**
 * Same selection order as mock.ts: cover owned ingredients, then fill up to 3.
 * Template names are compared after translateToKorean, so 土豆/potato/감자 all hit.
 * mock.ts itself is left unchanged.
 */
export function pickFromTemplates(
  templates: LibraryRecipe[],
  c: UserConditions
): { recipes: Recipe[]; uncovered: string[] } {
  const ownedRaw = splitIngredients(c.ingredients);
  const owned = ownedRaw.map(translateToKorean);
  const restricted = splitIngredients(c.restrictions).map(translateToKorean);
  const usable = owned.filter((x) => !restricted.some((r) => includes(x, r) || includes(r, x)));
  const usableRaw = ownedRaw.filter((_, i) => usable.includes(owned[i]));

  const scored = templates.map((tmpl) => {
    const names = [tmpl.main, ...tmpl.matches, ...tmpl.ingredients.map((ing) => ing.name)];
    const hits = names.filter((n) => usable.some((u) => includes(u, n))).length;
    const primary = tmpl.matches.filter((kw) => usable.some((u) => includes(u, kw))).length;
    const mainIdx = usable.findIndex((u) => includes(u, tmpl.main));
    const mainRank = mainIdx >= 0 ? mainIdx : Number.MAX_SAFE_INTEGER;
    const categoryRank = tmpl.category === "dessert" || tmpl.category === "snack" ? 1 : 0;
    return { tmpl, hits, primary, mainRank, categoryRank, total: tmpl.ingredients.length };
  });

  scored.sort((a, b) => {
    if (b.hits !== a.hits) return b.hits - a.hits;
    if (b.primary !== a.primary) return b.primary - a.primary;
    if (a.mainRank !== b.mainRank) return a.mainRank - b.mainRank;
    if (a.categoryRank !== b.categoryRank) return a.categoryRank - b.categoryRank;
    return a.total - b.total;
  });

  const pool = scored.filter((s) => s.hits > 0);
  const picked: LibraryRecipe[] = [];
  const covered = new Set<string>();
  for (const u of usable) {
    if (picked.length >= 3) break;
    if (covered.has(u)) continue;
    const idx = pool.findIndex((s) => {
      const names = [s.tmpl.main, ...s.tmpl.matches, ...s.tmpl.ingredients.map((i) => i.name)];
      return names.some((n) => includes(n, u));
    });
    if (idx < 0) continue;
    const t = pool[idx].tmpl;
    picked.push(t);
    pool.splice(idx, 1);
    const names = [t.main, ...t.matches, ...t.ingredients.map((i) => i.name)];
    for (const uu of usable) {
      if (names.some((n) => includes(uu, n))) covered.add(uu);
    }
  }

  while (picked.length < 3 && pool.length > 0) {
    picked.push(pool.shift()!.tmpl);
  }

  const coveredFinal = new Set<string>();
  for (const t of picked) {
    const names = [t.main, ...t.matches, ...t.ingredients.map((i) => i.name)];
    for (let i = 0; i < usable.length; i++) {
      if (names.some((n) => includes(usable[i], n))) coveredFinal.add(usableRaw[i] ?? usable[i]);
    }
  }
  const uncovered = usableRaw.filter((u, i) => !coveredFinal.has(u) && !coveredFinal.has(usable[i]));
  const recipes = picked.map((tmpl, i) => toRecipe(tmpl, c, i));
  return { recipes, uncovered };
}

export function libraryRecipes(c: UserConditions): { recipes: Recipe[]; uncovered: string[] } {
  const locale = localeOf(c);
  if (locale === "ko") return mockRecipes(c);
  return pickFromTemplates(templatesFor(locale), c);
}

export function randomLibraryPreview(
  locale: Locale,
  servings = 2
): { title: string; desc: string; cookMinutes: number; ingredients: string[] } | null {
  if (locale === "ko") return null;
  const templates = templatesFor(locale);
  if (templates.length === 0) return null;
  const picked = templates[Math.floor(Math.random() * templates.length)];
  return {
    title: picked.title,
    desc: picked.description,
    cookMinutes: picked.cookMinutes,
    ingredients: picked.ingredients.map(tidyLibraryIngredient).map((item) => `${item.name} ${scaleAmount(item.amount, servings)}`),
  };
}
