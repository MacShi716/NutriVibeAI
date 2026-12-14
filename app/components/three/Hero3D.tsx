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
function Hero3DScene({ names }: { names: string[] }) {
  const { t } = useUi();
  const support = useThreeSupport();
  const [failed, setFailed] = useState(false);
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
    <section className="nv-hero3d anim-fade-up" data-testid="hero-3d" data-hero-started="1">
      <div className="nv-hero3d__viewport">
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
      </div>
      <div className="nv-hero3d__copy">
        <p className="nv-hero3d__title">{t.three.heroTitle}</p>
        <p className="nv-hero3d__hint">{sample ? t.three.heroSample : t.three.heroHint}</p>
      </div>
    </section>
  );
}

/**
 * The hero is decorative, so nothing about it may compete with the page itself. Even the
 * WebGL support probe (creating a GL context) can hold the main thread for a long time on a
 * slow or software GPU, so neither the probe nor three.js runs until the page has loaded,
 * the user has left the page alone for a moment, and the browser is idle.
 */
export default function Hero3D({ names }: { names: string[] }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (go) return;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const QUIET_MS = 1500;
    let cancelled = false;
    let loaded = document.readyState === "complete";
    let lastInput = performance.now();
    let quietTimer = 0;
    let idleId = 0;
    const cancelIdle = () => {
      if (!idleId) return;
      if (w.cancelIdleCallback) w.cancelIdleCallback(idleId);
      else window.clearTimeout(idleId);
      idleId = 0;
    };
    const schedule = () => {
      if (cancelled || !loaded) return;
      window.clearTimeout(quietTimer);
      quietTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (performance.now() - lastInput < QUIET_MS) return schedule();
        const start = () => {
          if (!cancelled) setGo(true);
        };
        if (w.requestIdleCallback) idleId = w.requestIdleCallback(start, { timeout: 2000 });
        else idleId = window.setTimeout(start, 200);
      }, Math.max(0, QUIET_MS - (performance.now() - lastInput)));
    };
    const onInput = () => {
      lastInput = performance.now();
      cancelIdle();
      schedule();
    };
    const onLoad = () => {
      loaded = true;
      schedule();
    };
    const inputs = ["keydown", "pointerdown", "touchstart", "input"] as const;
    for (const type of inputs) window.addEventListener(type, onInput, { passive: true, capture: true });
    if (!loaded) window.addEventListener("load", onLoad, { once: true });
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(quietTimer);
      cancelIdle();
      for (const type of inputs) window.removeEventListener(type, onInput, { capture: true });
      window.removeEventListener("load", onLoad);
    };
  }, [go]);
  return go ? <Hero3DScene names={names} /> : null;
}
