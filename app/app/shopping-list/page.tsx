"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useUi } from "@/components/UiProvider";
import { categoryLabel, format, localizeMessage } from "@/i18n/text";
import { ko } from "@/i18n/messages/ko";
import { trackEvent } from "@/lib/gamification";
import DiningCodeCard from "@/components/DiningCodeCard";
import { ingredientExpiryMark } from "@/lib/pantry";
import {
  addShoppingItem,
  buildShoppingList,
  groupShoppingItems,
  mergeShoppingItems,
  normalizeShoppingItems,
  removeShoppingItem,
  withoutOwned,
  type ShoppingItem,
} from "@/lib/shopping";
import { storage } from "@/lib/storage";
import { addBoughtToPantry, addToIngredientField } from "@/lib/inventory";
import { EMPTY_CONDITIONS } from "@/lib/conditions";
import { PANTRY_EVENT } from "@/lib/pantry";
import { todayKey } from "@/lib/dates";
import type { PantryItem } from "@/lib/types";
import Basket3D from "@/components/three/Basket3D";
import { flyToBasket } from "@/components/three/basket";

export default function ShoppingListPage() {
  const { t, locale } = useUi();
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [pantry, setPantry] = useState<PantryItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mergedFav, setMergedFav] = useState(false);
  const [error, setError] = useState("");
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [movedNote, setMovedNote] = useState("");

  /** What is already on hand: the home ingredient field plus the pantry. */
  function ownedNow(): string[] {
    const result = storage.getLastResult();
    return [
      storage.getConditions()?.ingredients ?? "",
      result?.conditions.ingredients ?? "",
      ...storage.getPantry().map((item) => item.name),
    ];
  }

  useEffect(() => {
    const result = storage.getLastResult();
    const saved = storage.getShopping();
    const owned = ownedNow();
    if (saved.items.length > 0) {
      const cleaned = withoutOwned(normalizeShoppingItems(saved.items), owned);
      setItems(cleaned);
      if (JSON.stringify(cleaned) !== JSON.stringify(saved.items)) storage.saveShopping(cleaned);
    } else if (result && result.recipes.length > 0) {
      const lists = result.recipes.map((r) => buildShoppingList(r.ingredients, owned));
      setItems(mergeShoppingItems(lists));
    }
    setPantry(storage.getPantry());
    setLoaded(true);
  }, []);

  function addManual(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) {
      setError(ko.errors.ingredientNeedName);
      return;
    }
    const next = addShoppingItem(items, newName, newAmount);
    setItems(next);
    storage.saveShopping(next);
    setNewName("");
    setNewAmount("");
    setError("");
  }

  function removeItem(name: string) {
    const next = removeShoppingItem(items, name);
    setItems(next);
    storage.saveShopping(next);
  }

  function addFavoritesToShopping() {
    const favs = storage.getFavorites();
    if (favs.length === 0) {
      setError(ko.errors.noFavorites);
      return;
    }
    const favItems = mergeShoppingItems(favs.map((r) => buildShoppingList(r.ingredients, ownedNow())));
    const next = mergeShoppingItems([items, favItems]);
    setItems(next);
    storage.saveShopping(next);
    setMergedFav(true);
    setError("");
    setTimeout(() => setMergedFav(false), 2000);
  }

  const checkedCount = useMemo(() => items.filter((i) => i.checked).length, [items]);
  const groups = useMemo(() => groupShoppingItems(items), [items]);

  function toggle(name: string) {
    const prev = items.find((i) => i.name === name);
    const next = items.map((i) => (i.name === name ? { ...i, checked: !i.checked } : i));
    setItems(next);
    storage.saveShopping(next);
    if (prev && !prev.checked) trackEvent({ type: "shoppingCheck" });
  }

  /** Checked ("bought") items go into the pantry and leave the list. */
  function moveBoughtToPantry() {
    const bought = items.filter((i) => i.checked);
    if (bought.length === 0) return;
    const nextPantry = addBoughtToPantry(storage.getPantry(), bought, todayKey(), locale);
    storage.savePantry(nextPantry);
    // The home pantry editor keeps only names in the owned-ingredients field, so add them there
    // too; otherwise the moved items disappear the next time the home page opens.
    const conditions = storage.getConditions() ?? EMPTY_CONDITIONS;
    storage.saveConditions({
      ...conditions,
      ingredients: addToIngredientField(conditions.ingredients, nextPantry.map((p) => p.name)),
    });
    window.dispatchEvent(new Event(PANTRY_EVENT));
    const next = items.filter((i) => !i.checked);
    setItems(next);
    storage.saveShopping(next);
    setPantry(nextPantry);
    setMovedNote(format(t.pantryAdd.added, { n: bought.length }));
    trackEvent({ type: "pantryMove", count: bought.length });
  }

  function saveAll() {
    storage.saveShopping(items);
  }

  async function copyText() {
    const text = groups
      .map((g) => {
        const head = `[${categoryLabel(t, g.key, g.label)}]`;
        const lines = g.items.map((i) => `☐ ${i.name} ${i.amount}`);
        return [head, ...lines].join("\n");
      })
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 클립보드 권한 없음 등 — 무시
    }
  }

  if (!loaded) return null;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold text-gray-900">{t.shopping.title}</h1>
        <Link href="/recipes" className="text-sm text-brand-600 hover:underline">
          {t.common.backToRecipes}
        </Link>
      </div>

      {error && <p className="nv-error mb-3">{localizeMessage(error, t)}</p>}
      {movedNote && (
        <p className="mb-3 text-sm text-brand-700" role="status" data-testid="shopping-moved-note">
          {movedNote}
        </p>
      )}

      <form onSubmit={addManual} className="nv-card mb-4 flex flex-wrap items-center gap-2 p-3" data-testid="shopping-add">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={t.shopping.addName}
          aria-label={t.shopping.addName}
          maxLength={40}
          className="min-w-0 flex-[2] rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
        <input
          value={newAmount}
          onChange={(e) => setNewAmount(e.target.value)}
          placeholder={t.shopping.addAmount}
          aria-label={t.shopping.addAmount}
          maxLength={20}
          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
        <button type="submit" className="nv-btn rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700">
          {t.shopping.addButton}
        </button>
      </form>

      {items.length === 0 ? (
        <div className="nv-card nv-empty p-10">
          <p className="text-gray-600">{t.shopping.empty}</p>
          <div className="mt-4 flex flex-col items-center gap-2">
            <Link
              href="/meal-plan"
              data-testid="shopping-merge-weekly"
              className="nv-btn inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-bold text-white hover:bg-brand-700"
            >
              {t.shopping.mergeWeekly}
            </Link>
            <Link href="/" className="nv-press text-sm font-medium text-brand-700 underline">
              {t.common.enterConditions}
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="nv-shop-head mb-3">
            <p className="text-sm text-gray-600">
              {format(t.shopping.progress, { checked: checkedCount, total: items.length })}
            </p>
            <Basket3D count={checkedCount} total={items.length} />
          </div>
          {checkedCount > 0 && (
            <button
              type="button"
              onClick={moveBoughtToPantry}
              data-testid="shopping-to-pantry"
              className="nv-btn mb-3 w-full rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-700"
            >
              {format(t.pantryAdd.button, { n: checkedCount })}
            </button>
          )}

          <div className="space-y-4">
            {groups.map((g) => (
              <div key={g.key} className="nv-card p-4">
                <h2 className="mb-2 text-sm font-bold text-gray-700">{categoryLabel(t, g.key, g.label)}</h2>
                <ul className="nv-stagger space-y-1">
                  {g.items.map((item) => {
                    const expiryMark = ingredientExpiryMark(item.name, pantry);
                    return (
                      <li key={item.name} className={item.checked ? "nv-shop-item is-checked" : "nv-shop-item"}>
                        <label className="nv-row flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5">
                          <input
                            type="checkbox"
                            checked={item.checked}
                            onChange={(e) => {
                              if (!item.checked) flyToBasket(e.currentTarget, item.name);
                              toggle(item.name);
                            }}
                            className="h-4 w-4 accent-brand-600"
                          />
                          <span className={`flex-1 text-sm ${item.checked ? "text-gray-400 line-through" : "text-gray-800"}`}>
                            {item.name}
                          </span>
                          {expiryMark === "expired" && (
                            <span className="text-[11px] font-semibold text-red-600">{t.expiry.expiredLong}</span>
                          )}
                          {expiryMark === "soon" && (
                            <span className="text-[11px] font-semibold text-amber-700">{t.expiry.soon}</span>
                          )}
                          <span className="text-xs text-gray-500">{item.amount}</span>
                          <button
                            type="button"
                            data-testid="shopping-remove"
                            aria-label={format(t.shopping.removeItem, { name: item.name })}
                            title={format(t.shopping.removeItem, { name: item.name })}
                            onClick={(e) => {
                              e.preventDefault();
                              removeItem(item.name);
                            }}
                            className="nv-press rounded px-1.5 text-sm leading-none text-gray-400 hover:text-red-600"
                          >
                            ×
                          </button>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          <div className="mt-4 flex gap-3">
            <button
              onClick={saveAll}
              className="nv-btn flex-1 rounded-lg bg-brand-600 px-4 py-3 text-sm font-bold text-white hover:bg-brand-700"
            >
              {t.shopping.save}
            </button>
            <button
              onClick={copyText}
              className="nv-btn-secondary flex-1 rounded-lg border border-brand-600 px-4 py-3 text-sm font-bold text-brand-700 hover:bg-brand-50"
            >
              {copied ? t.shopping.copied : t.shopping.copy}
            </button>
          </div>
          <div className="mt-3">
            <button
              onClick={addFavoritesToShopping}
              className="nv-btn-secondary w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-600 transition hover:border-brand-400 hover:text-brand-700"
            >
              {mergedFav ? t.shopping.merged : t.shopping.mergeFav}
            </button>
            <p className="mt-1.5 text-xs text-gray-400">{t.shopping.mergeNote}</p>
          </div>
        </>
      )}
      <div className="mt-6 space-y-3">
        <p className="text-xs text-gray-500">
          {t.shopping.reminderLead}{" "}
          <Link href="/supplements" className="font-medium text-brand-700 underline">
            {t.shopping.reminderLink}
          </Link>{" "}
          {t.shopping.reminderTail}
        </p>
        <DiningCodeCard compact />
      </div>
    </div>
  );
}
