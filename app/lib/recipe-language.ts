import type { Locale } from "@/i18n/locale";
import { recipesFromLibrary } from "./gemini";
import type { GenerateResult, Recipe } from "./types";

const HANGUL = /[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]/;

function recipeText(r: Recipe): string {
  return [
    r.title ?? "",
    r.description ?? "",
    ...(r.ingredients ?? []).map((i) => `${i.name} ${i.amount}`),
    ...(r.steps ?? []),
  ].join("\n");
}

/** True when the text contains Hangul. */
export function hasHangul(text: string): boolean {
  return HANGUL.test(text);
}

/**
 * The relay writes weekly plans and swapped dishes in the UI language. A relay that still
 * answers in Korean (older deployment) must not put Korean on a zh/en screen: the caller
 * then uses the built-in library for that locale instead.
 */
export function isWrongLanguageForUi(text: string, locale: Locale): boolean {
  return locale !== "ko" && HANGUL.test(text);
}

/** True when any recipe text is written in Korean (Hangul). */
export function hasKoreanText(recipes: readonly Recipe[]): boolean {
  return recipes.some((r) => HANGUL.test(recipeText(r)));
}

/**
 * The Zhipu relay prompt is Korean-only and ignores the UI locale, so zh/en
 * users can get Korean AI recipes (e.g. 「계란 품빵」). Relay config is off
 * limits, and the client has no reliable translator. When the UI is zh/en and
 * the returned recipes contain Korean, swap in that locale's built-in library
 * picks for the same conditions (same restriction filtering as the normal
 * library fallback) and mark the result as a library result.
 */
export function alignResultLanguage(result: GenerateResult, locale: Locale): GenerateResult {
  if (locale === "ko") return result;
  if (!Array.isArray(result.recipes) || !hasKoreanText(result.recipes)) return result;
  const conditions = { ...result.conditions, locale };
  const library = recipesFromLibrary(conditions);
  if (library.recipes.length === 0) return result;
  // Deterministic ids: the list page and the detail page both align on read, so
  // a library pick must keep the same id across reads for /recipes/view?id= to open.
  const stamp = Date.parse(result.generatedAt) || 0;
  const recipes = library.recipes.map((r, i) => ({
    ...r,
    id: r.id.replace(/-\d+-(\d+)$/, `-${stamp}-$1`) || `lib-${stamp}-${i}`,
  }));
  return {
    ...result,
    conditions,
    recipes,
    warnings: [...library.warnings],
    usedMock: true,
    provider: "mock",
    locale,
  };
}
