import type { GenerateResult } from "./types";

/**
 * Short-lived cache for real AI recipe results, kept per browser tab (sessionStorage).
 * The same conditions asked again within a few minutes (back button, re-submitting the form)
 * answer instantly instead of waiting for the AI again. Demo/library results are never cached,
 * so a temporary relay failure is not remembered.
 */
export const RECIPE_CACHE_KEY = "nv-recipe-cache-v1";
export const RECIPE_CACHE_TTL_MS = 10 * 60 * 1000;
export const RECIPE_CACHE_MAX = 5;

export type CacheStore = Pick<Storage, "getItem" | "setItem">;

type Entry = { key: string; at: number; result: GenerateResult };

function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(record)
        .filter((k) => record[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + stable(record[k]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value) ?? "null";
}

/** Same conditions (including the UI language) give the same key. */
export function recipeCacheKey(body: unknown): string {
  return stable(body);
}

function load(store: CacheStore, now: number): Entry[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(RECIPE_CACHE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is Entry =>
        typeof e === "object" &&
        e !== null &&
        typeof (e as Entry).key === "string" &&
        typeof (e as Entry).at === "number" &&
        now - (e as Entry).at < RECIPE_CACHE_TTL_MS &&
        now >= (e as Entry).at &&
        typeof (e as Entry).result === "object"
    );
  } catch {
    return [];
  }
}

export function readRecipeCache(store: CacheStore | null, key: string, now = Date.now()): GenerateResult | null {
  if (!store) return null;
  const hit = load(store, now).find((e) => e.key === key);
  return hit && Array.isArray(hit.result.recipes) && hit.result.recipes.length > 0 ? hit.result : null;
}

export function writeRecipeCache(
  store: CacheStore | null,
  key: string,
  result: GenerateResult,
  now = Date.now()
): void {
  if (!store || result.usedMock || result.provider !== "zhipu" || result.recipes.length === 0) return;
  const rest = load(store, now).filter((e) => e.key !== key);
  const next = [...rest, { key, at: now, result }].slice(-RECIPE_CACHE_MAX);
  try {
    store.setItem(RECIPE_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the cache is optional.
  }
}

export function tabCacheStore(): CacheStore | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}
