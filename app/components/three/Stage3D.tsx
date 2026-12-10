"use client";

import { useEffect, useRef, useState } from "react";
import type { IngredientPiece, StepPlan } from "@/lib/recipe-3d";
import type { StageController, StageMode } from "@/lib/three/engine";
import { useUi } from "../UiProvider";

export type Stage3DProps = {
  mode: StageMode;
  pieces: IngredientPiece[];
  steps?: StepPlan[];
  step?: number;
  motion: boolean;
  labels?: boolean;
  highlight?: number | null;
  onPick?: (index: number) => void;
  className?: string;
  ariaLabel: string;
  loadingText: string;
  testId?: string;
  /** Called when three.js or the WebGL context cannot start, so the caller can show its fallback. */
  onFail?: () => void;
  /** Hero: names on the plate. Read when the scene is (re)built, so placement survives rebuilds. */
  placed?: string[];
  onPlacedChange?: (names: string[]) => void;
};

/**
 * Canvas host for the shared three.js layer. three.js is fetched with a
 * dynamic import only after mount, so it is a separate chunk that pages
 * without 3D never download, and the static export never evaluates it.
 */
/** Reads the warm scene-light token so the 3D lamp follows the day/night palette. */
function readSceneLight(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const v = getComputedStyle(document.documentElement).getPropertyValue("--nv-scene-light").trim();
  return /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined;
}

export default function Stage3D({
  mode,
  pieces,
  steps,
  step = 0,
  motion,
  labels,
  highlight = null,
  onPick,
  className = "",
  ariaLabel,
  loadingText,
  testId,
  onFail,
  placed,
  onPlacedChange,
}: Stage3DProps) {
  const { theme } = useUi();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctrl = useRef<StageController | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const failRef = useRef(onFail);
  failRef.current = onFail;
  const placedRef = useRef(placed);
  placedRef.current = placed;
  const placedCbRef = useRef(onPlacedChange);
  placedCbRef.current = onPlacedChange;
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  // Rebuild only when the recipe itself changes, not on every render.
  const key = `${mode}|${motion}|${labels}|${steps ? steps.map((s) => s.action).join(",") : ""}|${
    mode === "hero" ? "" : pieces.map((p) => `${p.name}:${p.scale}`).join(",")
  }`;
  const latest = useRef({ pieces, steps, step, theme, highlight });
  latest.current = { pieces, steps, step, theme, highlight };

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    setStatus("loading");
    import("@/lib/three/engine")
      .then(({ createStage }) => {
        if (cancelled) return;
        const l = latest.current;
        try {
        ctrl.current = createStage(canvas, {
          mode,
          pieces: l.pieces,
          steps: l.steps,
          step: l.step,
          dark: l.theme === "dark",
          sceneLight: readSceneLight(),
          motion,
          labels,
          onPick: (i) => pickRef.current?.(i),
          placed: placedRef.current,
          onPlacedChange: (names) => placedCbRef.current?.(names),
        });
        if (l.highlight !== null) ctrl.current.highlight(l.highlight);
        setStatus("ready");
        } catch {
          setStatus("error");
          failRef.current?.();
        }
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("error");
        failRef.current?.();
      });
    return () => {
      cancelled = true;
      ctrl.current?.dispose();
      ctrl.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    ctrl.current?.setStep(step);
  }, [step]);

  useEffect(() => {
    ctrl.current?.setDark(theme === "dark");
    // Read the token a frame later, after UiProvider has flipped data-theme.
    const id = requestAnimationFrame(() => ctrl.current?.setDark(theme === "dark", readSceneLight()));
    return () => cancelAnimationFrame(id);
  }, [theme]);

  useEffect(() => {
    ctrl.current?.highlight(highlight);
  }, [highlight]);

  const heroNames = mode === "hero" ? pieces.map((p) => p.name).join("|") : "";
  useEffect(() => {
    if (mode === "hero") ctrl.current?.setPieces(latest.current.pieces);
  }, [mode, heroNames]);

  return (
    <div
      className={`nv-stage3d ${className}`.trim()}
      data-stage-mode={mode}
      data-stage-status={status}
      data-testid={testId}
    >
      <canvas ref={canvasRef} role="img" aria-label={ariaLabel} className="nv-stage3d__canvas" />
      {status === "loading" ? (
        <span className="nv-stage3d__loading" aria-live="polite">
          {loadingText}
        </span>
      ) : null}
    </div>
  );
}
