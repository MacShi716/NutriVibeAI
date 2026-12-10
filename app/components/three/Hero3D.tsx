"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ingredientPieces } from "@/lib/recipe-3d";
import { keepPlaced } from "@/lib/three/plate-slots";
import { useUi } from "../UiProvider";
import { useThreeSupport } from "./useThreeSupport";

const PLATE_KEY = "nv-hero-plate";

function readPlaced(): string[] {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(PLATE_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const Stage3D = dynamic(() => import("./Stage3D"), { ssr: false });

/**
 * Home hero: the ingredients typed below circle a plate in 3D. Tapping one
 * flies it onto the plate, where it stays; tapping it again takes it off.
 * Adding an ingredient drops a new token in. It is
 * decorative and never edits the form. Without WebGL or with reduced motion
 * it renders nothing, and the page looks exactly as before.
 */
export default function Hero3D({ names }: { names: string[] }) {
  const { t } = useUi();
  const support = useThreeSupport();
  const [failed, setFailed] = useState(false);
  // Fetch three.js only after the page is idle, so it never competes with first paint.
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(() => setIdle(true), { timeout: 800 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(() => setIdle(true), 400);
    return () => window.clearTimeout(id);
  }, []);
  const sample = names.length === 0;
  const list = useMemo(() => {
    const source = sample ? t.three.heroSampleItems.split(",") : names;
    return source.map((n) => n.trim()).filter(Boolean).slice(0, 10);
  }, [names, sample, t.three.heroSampleItems]);
  // What is on the plate stays there until tapped again. Kept for this tab
  // session, so a re-render, theme switch or remount does not empty the plate.
  const [placed, setPlaced] = useState<string[]>([]);
  useEffect(() => setPlaced(readPlaced()), []);
  const shownPlaced = useMemo(() => keepPlaced(placed, list), [placed, list]);
  const onPlacedChange = useCallback((names: string[]) => {
    setPlaced(names);
    try {
      window.sessionStorage.setItem(PLATE_KEY, JSON.stringify(names));
    } catch {
      // Private mode: placement still holds for this page view.
    }
  }, []);
  const pieces = useMemo(() => ingredientPieces(list.map((name) => ({ name, amount: "" }))), [list]);

  if (!support.ready || !support.webgl || support.reducedMotion || failed) return null;

  return (
    <section className="nv-hero3d anim-fade-up" data-testid="hero-3d">
      <div className="nv-hero3d__viewport">
        {idle ? (
        <Stage3D
          mode="hero"
          pieces={pieces}
          motion
          ariaLabel={`${t.three.heroAria}: ${list.join(", ")}`}
          loadingText={t.three.loading}
          testId="hero-stage"
          onFail={() => setFailed(true)}
          placed={shownPlaced}
          onPlacedChange={onPlacedChange}
        />
        ) : null}
      </div>
      <div className="nv-hero3d__copy">
        <p className="nv-hero3d__title">{t.three.heroTitle}</p>
        <p className="nv-hero3d__hint">{sample ? t.three.heroSample : t.three.heroHint}</p>
      </div>
    </section>
  );
}
