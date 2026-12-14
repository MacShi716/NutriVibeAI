"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useUi } from "@/components/UiProvider";
import { mentionsBuckwheat } from "@/lib/buckwheat";
import { DININGCODE_HOME, DININGCODE_SUGGESTIONS, diningCodeSearchUrl, firstDiningKeyword } from "@/lib/diningcode";

type Dish = { title: string; ingredients?: { name: string }[] | null };

/**
 * Link out to DiningCode's public search. When a current dish is known, the search word is
 * made from it (Korean title, or its main ingredients in Korean). Buckwheat dishes are never
 * suggested.
 */
export default function DiningCodeCard({ compact, dishes }: { compact?: boolean; dishes?: (Dish | null | undefined)[] }) {
  const { t } = useUi();
  const dishKeyword = useMemo(() => firstDiningKeyword(dishes ?? []), [dishes]);
  const [query, setQuery] = useState(dishKeyword);
  const [searchQuery, setSearchQuery] = useState(dishKeyword);
  const typed = useRef(false);
  useEffect(() => {
    // A dish that arrives after mount fills the box, unless the user already typed something.
    if (typed.current) return;
    setQuery(dishKeyword);
    setSearchQuery(dishKeyword);
  }, [dishKeyword]);
  const url = diningCodeSearchUrl(searchQuery || query);
  const warn = mentionsBuckwheat(query) || mentionsBuckwheat(searchQuery);
  const labels: Record<(typeof DININGCODE_SUGGESTIONS)[number], string> = {
    한식: t.dining.suggestKorean,
    점심: t.dining.suggestLunch,
    분식: t.dining.suggestSnack,
    백반: t.dining.suggestSet,
  };

  return (
    <section
      className={compact ? "nv-card nv-card--compact p-4" : "nv-card nv-card-hover p-5"}
      data-testid="diningcode-entry"
    >
      <h2 className="text-sm font-bold text-gray-900">{t.dining.title}</h2>
      <p className="mt-1 text-xs leading-relaxed text-gray-500">{t.dining.body}</p>
      <label className="mt-3 block text-xs text-gray-500" htmlFor="diningcode-query">
        {t.dining.queryLabel}
        <input
          id="diningcode-query"
          value={query}
          onChange={(e) => {
            typed.current = true;
            setQuery(e.target.value);
            setSearchQuery(e.target.value);
          }}
          placeholder={t.dining.placeholder}
          className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-800 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
      </label>
      {warn && (
        <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-700" data-testid="diningcode-buckwheat">
          {t.dining.buckwheatWarn}
        </p>
      )}
      <div className="nv-stagger mt-2 flex flex-wrap gap-2">
        {dishKeyword && (
          <button
            type="button"
            data-testid="diningcode-dish"
            onClick={() => {
              typed.current = false;
              setQuery(dishKeyword);
              setSearchQuery(dishKeyword);
            }}
            className="nv-chip px-3 py-1 text-xs font-semibold text-brand-700"
          >
            {t.dining.dishLabel}: {dishKeyword}
          </button>
        )}
        {DININGCODE_SUGGESTIONS.map((word) => (
          <button
            key={word}
            type="button"
            onClick={() => {
              typed.current = true;
              setQuery(labels[word]);
              setSearchQuery(word);
            }}
            className="nv-chip px-3 py-1 text-xs text-gray-600"
          >
            {labels[word]}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          data-testid="diningcode-search"
          className="nv-btn inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white hover:bg-brand-700"
        >
          {query.trim() ? t.dining.search : t.dining.home}
        </a>
        <a
          href={DININGCODE_HOME}
          target="_blank"
          rel="noreferrer"
          className="nv-btn-secondary inline-flex min-h-11 items-center rounded-lg border border-gray-300 px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50"
        >
          {t.dining.nearby}
        </a>
      </div>
    </section>
  );
}
