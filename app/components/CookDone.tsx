"use client";

import { useState } from "react";
import { useUi } from "@/components/UiProvider";
import { format } from "@/i18n/text";
import { trackEvent } from "@/lib/gamification";
import { applyDeduction, planCookDeduction, removeFromIngredientField, type DeductRow } from "@/lib/inventory";
import { PANTRY_EVENT } from "@/lib/pantry";
import { storage } from "@/lib/storage";
import type { PantryItem, Recipe } from "@/lib/types";

/** Snapshot taken before a deduction so it can be undone. */
type Undo = { pantry: PantryItem[]; ingredients: string | null; count: number };

/**
 * "I cooked this": preview what one dish takes out of the pantry (per-serving amount
 * times servings), apply it on confirm, and offer undo. Pantry and the owned-ingredient
 * field stay in localStorage only.
 */
export default function CookDone({
  recipe,
  open,
  onOpen,
  onClose,
  onChanged,
}: {
  recipe: Recipe;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { t, locale } = useUi();
  const [people, setPeople] = useState(recipe.servings > 0 ? recipe.servings : 1);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [note, setNote] = useState("");
  const rows: DeductRow[] = open ? planCookDeduction(recipe, people, storage.getPantry(), locale) : [];
  const effective = rows.filter((r) => r.status === "deduct" || r.status === "usedUp");

  function changed() {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(PANTRY_EVENT));
    onChanged?.();
  }

  function apply() {
    const pantry = storage.getPantry();
    const conditions = storage.getConditions();
    setUndo({ pantry, ingredients: conditions ? conditions.ingredients : null, count: effective.length });
    storage.savePantry(applyDeduction(pantry, rows));
    const used = rows.filter((r) => r.status === "usedUp").map((r) => r.pantryName);
    if (conditions && used.length > 0) {
      storage.saveConditions({ ...conditions, ingredients: removeFromIngredientField(conditions.ingredients, used) });
    }
    setNote(effective.length > 0 ? format(t.cook.deducted, { n: effective.length }) : t.cook.recordedOnly);
    onClose();
    changed();
    trackEvent({ type: "cook", recipeId: recipe.id || recipe.title });
  }

  function revert() {
    if (!undo) return;
    storage.savePantry(undo.pantry);
    const conditions = storage.getConditions();
    if (conditions && undo.ingredients !== null) storage.saveConditions({ ...conditions, ingredients: undo.ingredients });
    setUndo(null);
    setNote(t.cook.undone);
    changed();
  }

  function statusText(row: DeductRow): string {
    switch (row.status) {
      case "deduct":
        return row.after ?? "";
      case "usedUp":
        return t.cook.usedUp;
      case "noAmount":
        return t.cook.noAmount;
      case "unitMismatch":
        return t.cook.unitMismatch;
      default: {
        const never: never = row.status;
        return never;
      }
    }
  }

  return (
    <div className="mt-4" data-testid="cook-done">
      <button
        type="button"
        onClick={onOpen}
        data-testid="cook-done-open"
        className="nv-btn-secondary w-full rounded-lg border border-brand-600 bg-white px-4 py-3 text-sm font-bold text-brand-700 hover:bg-brand-50"
      >
        ✓ {t.cook.done}
      </button>
      {note && (
        <p className="mt-2 flex items-center gap-2 text-sm text-brand-700" role="status" data-testid="cook-done-note">
          {note}
          {undo && (
            <button type="button" onClick={revert} data-testid="cook-done-undo" className="nv-press font-semibold underline">
              {t.cook.undo}
            </button>
          )}
        </p>
      )}
      {open && (
        <div
          className="nv-overlay fixed inset-0 z-40 flex items-end justify-center bg-black/30 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cook-done-title"
        >
          <div className="nv-card nv-card--compact max-h-full w-full max-w-md overflow-y-auto p-5" data-testid="cook-done-preview">
            <h2 id="cook-done-title" className="text-base font-bold text-gray-900">
              {t.cook.title}
            </h2>
            <p className="mt-1 text-sm text-gray-600">{t.cook.lead}</p>
            <label className="mt-3 flex items-center gap-2 text-sm text-gray-700">
              {t.cook.people}
              <input
                type="number"
                min={1}
                max={20}
                value={people}
                onChange={(e) => setPeople(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                className="w-20 rounded-md border border-gray-300 bg-white px-2 py-1 text-sm"
                data-testid="cook-done-people"
              />
            </label>
            {rows.length === 0 ? (
              <p className="nv-inset mt-3 px-3 py-3 text-sm text-gray-600">{t.cook.none}</p>
            ) : (
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500">
                    <th className="py-1 font-semibold">{t.cook.colItem}</th>
                    <th className="py-1 font-semibold">{t.cook.colBefore}</th>
                    <th className="py-1 font-semibold">{t.cook.colAfter}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.pantryName} className="border-t border-gray-100" data-testid="cook-done-row">
                      <td className="py-1.5">{row.pantryName}</td>
                      <td className="py-1.5 text-gray-500">{row.before ?? "-"}</td>
                      <td className={`py-1.5 ${row.status === "usedUp" ? "font-semibold text-amber-700" : row.status === "deduct" ? "font-semibold text-gray-800" : "text-xs text-gray-400"}`}>
                        {statusText(row)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="nv-btn-secondary flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
              >
                {t.cook.cancel}
              </button>
              <button
                type="button"
                onClick={apply}
                data-testid="cook-done-confirm"
                className="nv-btn flex-1 rounded-lg bg-brand-600 px-3 py-2 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {t.cook.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
