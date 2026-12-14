"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useUi } from "@/components/UiProvider";
import { format, weekdayLabel } from "@/i18n/text";
import { DAILY_EVENT } from "@/lib/daily";
import { todayKey } from "@/lib/dates";
import { storage } from "@/lib/storage";
import { barHeights, hasMacros, weekTrend, type TrendDay } from "@/lib/trend";

const H = 90;

function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}

/** Last 7 days: a calorie bar chart and, when recorded, grouped protein / carbs / fat bars. Plain SVG. */
export default function WeekTrend({ bare = false }: { bare?: boolean }) {
  const { t } = useUi();
  const [days, setDays] = useState<TrendDay[] | null>(null);

  useEffect(() => {
    const load = () => setDays(weekTrend(storage.getDailyHistory(), todayKey()));
    load();
    window.addEventListener(DAILY_EVENT, load);
    return () => window.removeEventListener(DAILY_EVENT, load);
  }, []);

  if (days === null) return null;
  const logged = days.filter((d) => d.meals > 0);
  const kcal = barHeights(days.map((d) => d.calories), H);
  const macroMax = Math.max(1, ...days.flatMap((d) => [d.protein, d.carbs, d.fat]));
  const avg = logged.length > 0 ? Math.round(logged.reduce((s, d) => s + d.calories, 0) / logged.length) : 0;
  const colW = 300 / 7;
  const Wrap = bare ? "div" : "section";

  return (
    <Wrap className={bare ? undefined : "nv-card p-5"} data-testid="week-trend">
      {bare ? (
        <h3 className="text-xs font-bold text-gray-700">{t.trend.title}</h3>
      ) : (
        <h2 className="text-sm font-bold text-gray-900">{t.trend.title}</h2>
      )}
      {logged.length === 0 ? (
        <div className="mt-2" data-testid="week-trend-empty">
          {!bare && <p className="text-sm text-gray-500">{t.trend.empty}</p>}
          <Link href="/recipes" className="nv-press mt-2 inline-block text-sm font-medium text-brand-700 underline">
            {t.trend.cta}
          </Link>
        </div>
      ) : (
        <>
          <p className="mt-1 text-xs text-gray-500">{format(t.trend.avg, { n: avg })}</p>
          <p className="mt-3 text-xs font-semibold text-gray-600">{t.trend.kcal}</p>
          <svg viewBox={`0 0 300 ${H + 30}`} className="mt-1 w-full" role="img" aria-label={t.trend.kcal} data-testid="week-trend-kcal">
            {days.map((d, i) => (
              <g key={d.date}>
                <rect x={i * colW + 8} y={H - kcal[i] + 12} width={colW - 16} height={kcal[i]} rx={3} className="fill-brand-500" opacity={d.date === todayKey() ? 1 : 0.7}>
                  <title>{d.date + " " + d.calories + " kcal"}</title>
                </rect>
                {d.calories > 0 && (
                  <text x={i * colW + colW / 2} y={H - kcal[i] + 8} textAnchor="middle" fontSize="8" className="fill-gray-500">
                    {d.calories}
                  </text>
                )}
                <text x={i * colW + colW / 2} y={H + 26} textAnchor="middle" fontSize="9" className="fill-gray-500">
                  {weekdayLabel(t, weekdayOf(d.date))}
                </text>
              </g>
            ))}
          </svg>
          {hasMacros(days) && (
            <>
              <p className="mt-3 text-xs font-semibold text-gray-600">{t.trend.macros}</p>
              <svg viewBox={`0 0 300 ${H + 20}`} className="mt-1 w-full" role="img" aria-label={t.trend.macros} data-testid="week-trend-macros">
                {days.map((d, i) =>
                  ([d.protein, d.carbs, d.fat] as const).map((v, k) => {
                    const h = Math.round((Math.max(0, v) / macroMax) * H);
                    const w = (colW - 12) / 3;
                    return (
                      <rect
                        key={d.date + k}
                        x={i * colW + 6 + k * w}
                        y={H - h + 4}
                        width={w - 1}
                        height={h}
                        rx={1.5}
                        className={k === 0 ? "fill-brand-600" : k === 1 ? "fill-amber-400" : "fill-gray-400"}
                      >
                        <title>{d.date + " " + [t.trend.protein, t.trend.carbs, t.trend.fat][k] + " " + v + "g"}</title>
                      </rect>
                    );
                  })
                )}
                {days.map((d, i) => (
                  <text key={d.date} x={i * colW + colW / 2} y={H + 18} textAnchor="middle" fontSize="9" className="fill-gray-500">
                    {weekdayLabel(t, weekdayOf(d.date))}
                  </text>
                ))}
              </svg>
              <p className="mt-1 flex gap-3 text-[11px] text-gray-500">
                <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-brand-600" />{t.trend.protein}</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-amber-400" />{t.trend.carbs}</span>
                <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-gray-400" />{t.trend.fat}</span>
              </p>
            </>
          )}
        </>
      )}
    </Wrap>
  );
}
