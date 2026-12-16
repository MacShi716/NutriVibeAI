import { canonicalIngredient, sameIngredient, splitIngredientNames } from "./ingredient-names";
import type { PantryItem, Recipe } from "./types";
import type { ShoppingItem } from "./shopping";

/** A parsed quantity in a base unit: grams, millilitres or pieces. */
export type Qty = { value: number; unit: "g" | "ml" | "pcs" };

const UNIT: [RegExp, Qty["unit"], number][] = [
  [/^(kg|千克|公斤|킬로그램|킬로)$/i, "g", 1000],
  [/^(g|克|그램|grams?)$/i, "g", 1],
  [/^(l|升|리터|liters?|litres?)$/i, "ml", 1000],
  [/^(ml|毫升|밀리리터|밀리)$/i, "ml", 1],
  [/^(个|颗|只|枚|根|块|개|알|마리|pcs?|pieces?|ea)?$/i, "pcs", 1],
];

/** "200g", "1.5 kg", "2个", "3" -> base quantity. Text such as "适量" or "1큰술" returns null. */
export function parseQty(amount: string | null | undefined): Qty | null {
  if (!amount) return null;
  const m = amount.trim().match(/^(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?\s*([^\d\s]*)$/);
  if (!m) return null;
  let value = parseFloat(m[1]);
  if (m[2]) value = value / parseFloat(m[2]);
  for (const [re, unit, factor] of UNIT) {
    if (re.test(m[3])) return { value: value * factor, unit };
  }
  return null;
}

function trim(n: number): string {
  return String(Math.round(n * 10) / 10);
}

export function formatQty(q: Qty, locale: "ko" | "zh" | "en" = "ko"): string {
  if (q.unit === "g") return q.value >= 1000 ? trim(q.value / 1000) + "kg" : trim(q.value) + "g";
  if (q.unit === "ml") return q.value >= 1000 ? trim(q.value / 1000) + "L" : trim(q.value) + "ml";
  return trim(q.value) + (locale === "zh" ? "个" : locale === "en" ? " pcs" : "개");
}

export type DeductStatus = "deduct" | "usedUp" | "noAmount" | "unitMismatch";

export type DeductRow = {
  pantryName: string;
  ingredient: string;
  before: string | null;
  after: string | null;
  status: DeductStatus;
};

/**
 * What cooking this dish for "people" would take out of the pantry. Each ingredient's
 * per-person amount (recipe amount / recipe servings) times people. Ingredients that are
 * not in the pantry are skipped; pantry items without a recorded amount are listed but
 * left unchanged, so nothing is guessed.
 */
export function planCookDeduction(
  recipe: Pick<Recipe, "ingredients" | "servings">,
  people: number,
  pantry: PantryItem[],
  locale: "ko" | "zh" | "en" = "ko"
): DeductRow[] {
  const servings = recipe.servings > 0 ? recipe.servings : 1;
  const factor = people > 0 ? people / servings : 0;
  const rows: DeductRow[] = [];
  const seen = new Set<string>();
  for (const ing of recipe.ingredients) {
    for (const name of splitIngredientNames(ing.name)) {
      const item = pantry.find((p) => sameIngredient(p.name, name));
      if (!item || seen.has(item.name)) continue;
      seen.add(item.name);
      const have = parseQty(item.amount ?? null);
      const need = parseQty(ing.amount);
      if (!have) {
        rows.push({ pantryName: item.name, ingredient: name, before: item.amount ?? null, after: item.amount ?? null, status: "noAmount" });
        continue;
      }
      if (!need || need.unit !== have.unit) {
        rows.push({ pantryName: item.name, ingredient: name, before: item.amount ?? null, after: item.amount ?? null, status: "unitMismatch" });
        continue;
      }
      const left = have.value - need.value * factor;
      if (left <= 0.0001) {
        rows.push({ pantryName: item.name, ingredient: name, before: item.amount ?? null, after: null, status: "usedUp" });
      } else {
        rows.push({ pantryName: item.name, ingredient: name, before: item.amount ?? null, after: formatQty({ value: left, unit: have.unit }, locale), status: "deduct" });
      }
    }
  }
  return rows;
}

/** Apply a planned deduction. Used-up items leave the pantry. */
export function applyDeduction(pantry: PantryItem[], rows: DeductRow[]): PantryItem[] {
  const out: PantryItem[] = [];
  for (const item of pantry) {
    const row = rows.find((r) => r.pantryName === item.name);
    if (!row || row.status === "noAmount" || row.status === "unitMismatch") out.push(item);
    else if (row.status === "deduct") out.push({ ...item, amount: row.after });
  }
  return out;
}

/** Drop used-up names from the comma-separated owned-ingredients field. */
export function removeFromIngredientField(field: string, names: string[]): string {
  return field
    .split(/[,，、\n]/)
    .map((s) => s.trim())
    .filter((s) => s && !names.some((n) => sameIngredient(n, s)))
    .join(", ");
}

/**
 * Append names to the comma-separated owned-ingredients field, skipping names already there
 * (same canonical item, e.g. "西红柿" next to "番茄"). The pantry follows this field, so items
 * that enter the pantry from elsewhere (shopping list, photo) must be added here too.
 */
export function addToIngredientField(field: string, names: string[]): string {
  const out = field
    .split(/[,，、\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const key = canonicalIngredient(name);
    if (out.some((have) => have === name || (key && canonicalIngredient(have) === key))) continue;
    out.push(name);
  }
  return out.join(", ");
}

/** The existing field entry that is the same item as name, if any. */
export function matchInIngredientField(field: string, name: string): string | null {
  const key = canonicalIngredient(name);
  const hit = field
    .split(/[,，、\n]/)
    .map((s) => s.trim())
    .find((have) => have && (have === name.trim() || (key && canonicalIngredient(have) === key)));
  return hit ?? null;
}

/** Add bought shopping items to the pantry: same item adds up when units match, otherwise a new row. */
export function addBoughtToPantry(pantry: PantryItem[], bought: ShoppingItem[], today: string, locale: "ko" | "zh" | "en" = "ko"): PantryItem[] {
  const out = pantry.map((p) => ({ ...p }));
  for (const item of bought) {
    const amount = item.amount && !/\+/.test(item.amount) ? item.amount.trim() : item.amount.split("+").map((s) => s.trim()).filter(Boolean)[0] ?? "";
    const total = item.amount
      .split("+")
      .map((s) => parseQty(s.trim()))
      .reduce<Qty | null | undefined>((acc, q) => (acc === undefined ? q : acc && q && acc.unit === q.unit ? { value: acc.value + q.value, unit: acc.unit } : null), undefined);
    // A single amount keeps the original wording (e.g. "1根", "1대"); only sums are re-formatted.
    const single = !!item.amount && !/\+/.test(item.amount);
    const existing = out.find((p) => sameIngredient(p.name, item.name));
    if (existing) {
      const have = parseQty(existing.amount ?? null);
      if (have && total && have.unit === total.unit) existing.amount = formatQty({ value: have.value + total.value, unit: have.unit }, locale);
      else if (!existing.amount) existing.amount = single ? amount || null : total ? formatQty(total, locale) : amount || null;
      existing.purchasedOn = today;
      continue;
    }
    out.push({ name: item.name, amount: single ? amount || null : total ? formatQty(total, locale) : amount || null, purchasedOn: today, expiresOn: null });
  }
  return out;
}

export function pantryNames(pantry: PantryItem[]): string[] {
  return pantry.map((p) => p.name);
}
