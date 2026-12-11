"use client";

import { useEffect, useState } from "react";
import { useUi } from "@/components/UiProvider";
import { expiryState, PANTRY_EVENT, syncPantry, type ExpiryState } from "@/lib/pantry";
import { storage } from "@/lib/storage";
import type { PantryItem } from "@/lib/types";

function expiryText(state: ExpiryState, labels: { ok: string; soon: string; expired: string }): string {
  switch (state) {
    case "none":
      return "";
    case "ok":
      return labels.ok;
    case "soon":
      return labels.soon;
    case "expired":
      return labels.expired;
    default: {
      const never: never = state;
      return never;
    }
  }
}

function shortAmount(amount: string | null | undefined): string {
  const text = (amount ?? "").trim();
  return text.length > 10 ? `${text.slice(0, 9)}…` : text;
}

/**
 * Pantry details are progressive: a compact chip per ingredient (with a small
 * badge when an amount or use-by date is set). Tapping a chip opens that
 * ingredient's amount / purchase date / use-by date; "expand all" opens every one.
 */
export default function PantryEditor({
  names,
  prioritize,
  onPrioritize,
}: {
  names: string[];
  prioritize: boolean;
  onPrioritize: (value: boolean) => void;
}) {
  const { t } = useUi();
  const [items, setItems] = useState<PantryItem[]>([]);
  const [open, setOpen] = useState<string[]>([]);
  const namesKey = names.join("\n");

  useEffect(() => {
    const parsed = namesKey ? namesKey.split("\n") : [];
    const next = syncPantry(parsed, storage.getPantry());
    storage.savePantry(next);
    setItems(next);
    setOpen((prev) => prev.filter((name) => next.some((item) => item.name === name)));
    window.dispatchEvent(new Event(PANTRY_EVENT));
  }, [namesKey]);

  function update(index: number, field: "amount" | "purchasedOn" | "expiresOn", value: string) {
    const next = items.map((item, i) => (i === index ? { ...item, [field]: value || null } : item));
    setItems(next);
    storage.savePantry(next);
    window.dispatchEvent(new Event(PANTRY_EVENT));
  }

  function toggle(name: string) {
    setOpen((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }

  if (names.length === 0) {
    return <p className="mt-2 text-xs text-gray-400">{t.pantry.empty}</p>;
  }

  const allOpen = items.length > 0 && items.every((item) => open.includes(item.name));
  const fieldCls =
    "mt-1 w-full rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 min-h-11 sm:min-h-0";

  return (
    <div className="nv-pantry mt-3" data-testid="pantry-editor">
      <div className="nv-pantry__bar">
        <p className="nv-pantry__title">
          {t.pantry.detailsTitle}
          <span className="nv-pantry__hint">{t.pantry.detailsHint}</span>
        </p>
        <button
          type="button"
          className="nv-pantry__toggle"
          data-testid="pantry-toggle-all"
          aria-pressed={allOpen}
          onClick={() => setOpen(allOpen ? [] : items.map((item) => item.name))}
        >
          {allOpen ? t.pantry.collapseAll : t.pantry.expandAll}
        </button>
      </div>
      <ul className="nv-pantry__chips">
        {items.map((item) => {
          const state = expiryState(item.expiresOn);
          const badge = expiryText(state, t.expiry);
          const amount = shortAmount(item.amount);
          const isOpen = open.includes(item.name);
          return (
            <li key={item.name}>
              <button
                type="button"
                className={`nv-pantry__chip${isOpen ? " is-open" : ""}`}
                data-testid="pantry-chip"
                aria-expanded={isOpen}
                onClick={() => toggle(item.name)}
              >
                <span className="nv-pantry__name">{item.name}</span>
                {amount && <span className="nv-pantry__badge">{amount}</span>}
                {badge && (
                  <span
                    className={`nv-pantry__badge ${
                      state === "expired" ? "is-expired" : state === "soon" ? "is-soon" : ""
                    }`}
                  >
                    {badge}
                  </span>
                )}
                <span className="nv-pantry__caret" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {items.map((item, index) =>
        open.includes(item.name) ? (
          <div key={item.name} className="nv-inset nv-pantry__panel" data-testid="pantry-panel">
            <p className="nv-pantry__panel-name">{item.name}</p>
            <div className="nv-pantry__fields">
              <label className="nv-pantry__amount text-[11px] text-gray-500">
                {t.pantry.amount}
                <input
                  type="text"
                  value={item.amount ?? ""}
                  onChange={(e) => update(index, "amount", e.target.value)}
                  placeholder={t.pantry.amountPlaceholder}
                  className={fieldCls}
                />
              </label>
              <label className="text-[11px] text-gray-500">
                {t.pantry.purchased}
                <input
                  type="date"
                  value={item.purchasedOn ?? ""}
                  onChange={(e) => update(index, "purchasedOn", e.target.value)}
                  className={fieldCls}
                />
              </label>
              <label className="text-[11px] text-gray-500">
                {t.pantry.expires}
                <input
                  type="date"
                  value={item.expiresOn ?? ""}
                  onChange={(e) => update(index, "expiresOn", e.target.value)}
                  className={fieldCls}
                />
              </label>
            </div>
          </div>
        ) : null
      )}
      <label className="nv-pantry__prio">
        <input
          type="checkbox"
          className="h-4 w-4 accent-brand-600"
          checked={prioritize}
          onChange={(e) => onPrioritize(e.target.checked)}
        />
        <span>{t.pantry.prioritize}</span>
      </label>
    </div>
  );
}
