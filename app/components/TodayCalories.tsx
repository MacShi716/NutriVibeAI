"use client";

import { useEffect, useState } from "react";
import { useUi } from "@/components/UiProvider";
import { format } from "@/i18n/text";
import { caloriePartsOf, formatCalorieFormula } from "@/lib/calories";
import { DAILY_EVENT } from "@/lib/daily";
import { storage } from "@/lib/storage";
import type { DailyEntry } from "@/lib/types";

/** Today's eaten calories as a running sum, from the existing portion-confirmed daily log. */
export default function TodayCalories({ bare = false }: { bare?: boolean }) {
  const { t } = useUi();
  const [entries, setEntries] = useState<DailyEntry[] | null>(null);

  useEffect(() => {
    const load = () => setEntries(storage.getDailyLog().entries);
    load();
    window.addEventListener(DAILY_EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(DAILY_EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, []);

  if (entries === null) return null;
  const Wrap = bare ? "div" : "section";
  const total = entries.reduce((sum, e) => sum + Math.round(e.calories || 0), 0);
  const formula = formatCalorieFormula(caloriePartsOf(entries.map((e) => ({ label: e.title, calories: e.calories }))));

  return (
    <Wrap className={bare ? undefined : "nv-card p-5"} data-testid="today-calories">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-bold text-gray-900">{t.today.title}</h2>
        {entries.length > 0 && <span className="text-xs text-gray-500">{format(t.today.meals, { n: entries.length })}</span>}
      </div>
      {entries.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500" data-testid="today-calories-empty">{t.today.empty}</p>
      ) : (
        <>
          <p className="nv-num mt-2 text-3xl font-bold text-brand-700" data-testid="today-calories-total">
            {format(t.common.kcal, { n: total })}
          </p>
          {formula && <p className="mt-1 text-xs text-gray-500" data-testid="today-calories-formula">{formula}</p>}
        </>
      )}
    </Wrap>
  );
}
