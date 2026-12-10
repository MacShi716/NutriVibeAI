"use client";

import { format } from "@/i18n/text";
import { useUi } from "../UiProvider";

type Props = {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Reference for the calorie ring, e.g. the goal or the largest recipe in the list. */
  calorieRef: number;
  delay?: number;
  /** No main ingredient could be estimated: show "—" instead of a misleading 0. */
  unavailable?: boolean;
};

const R = 16;
const C = 2 * Math.PI * R;

function Ring({ pct, color, label, value, delay, empty = false }: { pct: number; color: string; label: string; value: string; delay: number; empty?: boolean }) {
  const p = empty ? 0 : Math.max(0.04, Math.min(1, pct));
  return (
    <span className="nv-ring" title={`${label} ${value}`}>
      <svg viewBox="0 0 40 40" className="nv-ring__svg" aria-hidden="true" style={{ animationDelay: `${delay}ms` }}>
        <circle cx="20" cy="20" r={R} className="nv-ring__track" />
        <circle
          cx="20"
          cy="20"
          r={R}
          className="nv-ring__value"
          style={
            {
              stroke: color,
              strokeDasharray: `${C}`,
              "--ring-off": `${C * (1 - p)}`,
              "--ring-full": `${C}`,
              animationDelay: `${delay}ms`,
            } as React.CSSProperties
          }
        />
      </svg>
      <span className="nv-ring__value-text">{value}</span>
      <span className="nv-ring__label">{label}</span>
    </span>
  );
}

/** Animated SVG rings: calories against a reference, and each macro's share of energy. */
export default function NutritionRings({ calories, protein, carbs, fat, calorieRef, delay = 0, unavailable = false }: Props) {
  const { t } = useUi();
  const energy = protein * 4 + carbs * 4 + fat * 9 || 1;
  if (unavailable) {
    return (
      <span className="nv-rings" role="img" aria-label={`${t.three.ringsAria}: ${t.common.calorieUnavailable}`}>
        <Ring pct={0} empty color="#f08a3c" label={t.three.kcal} value="—" delay={delay} />
        <Ring pct={0} empty color="#2f9e6e" label={t.three.protein} value="—" delay={delay + 120} />
        <Ring pct={0} empty color="#e2b33c" label={t.three.carbs} value="—" delay={delay + 240} />
        <Ring pct={0} empty color="#d9574a" label={t.three.fat} value="—" delay={delay + 360} />
      </span>
    );
  }
  return (
    <span className="nv-rings" role="img" aria-label={`${t.three.ringsAria}: ${calories} kcal`}>
      <Ring pct={calorieRef > 0 ? calories / calorieRef : 0.5} color="#f08a3c" label={t.three.kcal} value={`${calories}`} delay={delay} />
      <Ring pct={(protein * 4) / energy} color="#2f9e6e" label={t.three.protein} value={format("{n}g", { n: protein })} delay={delay + 120} />
      <Ring pct={(carbs * 4) / energy} color="#e2b33c" label={t.three.carbs} value={format("{n}g", { n: carbs })} delay={delay + 240} />
      <Ring pct={(fat * 9) / energy} color="#d9574a" label={t.three.fat} value={format("{n}g", { n: fat })} delay={delay + 360} />
    </span>
  );
}
