"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { format } from "@/i18n/text";
import { actionEmoji, ingredientPieces, planSteps, type IngredientPiece } from "@/lib/recipe-3d";
import type { Recipe } from "@/lib/types";
import { useUi } from "../UiProvider";
import { useThreeSupport } from "./useThreeSupport";

const Stage3D = dynamic(() => import("./Stage3D"), { ssr: false });

type Props = {
  recipe: Pick<Recipe, "title" | "ingredients" | "steps">;
  step: number;
  onStep: (index: number) => void;
  /** Opens the full-screen kitchen mode for these steps. */
  onKitchen?: () => void;
};

const STEP_MS = 4200;

function PieceLegend({
  pieces,
  active,
  onSelect,
}: {
  pieces: IngredientPiece[];
  active: number | null;
  onSelect: (i: number) => void;
}) {
  return (
    <ul className="nv-r3d__legend" data-testid="r3d-legend">
      {pieces.map((p, i) => (
        <li key={`${p.name}-${i}`}>
          <button
            type="button"
            className={`nv-r3d__chip ${active === i ? "is-active" : ""}`}
            aria-pressed={active === i}
            onClick={() => onSelect(i)}
          >
            <span className="nv-r3d__dot" style={{ background: p.color, transform: `scale(${0.6 + p.scale * 0.4})` }} />
            <span className="nv-r3d__chip-name">{p.name}</span>
            {p.amount ? <span className="nv-r3d__chip-amount">{p.amount}</span> : null}
            <span className="nv-r3d__bar" aria-hidden="true">
              <span style={{ width: `${Math.round((p.scale / 1.6) * 100)}%`, background: p.color }} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Interactive 3D recipe: an ingredient view sized by amount, and a step
 * walkthrough whose cooking action is read from each step's own text.
 * Without WebGL, or with reduced motion, it shows a static illustration and
 * the same step controls, so nothing on the page depends on 3D.
 */
export default function Recipe3D({ recipe, step, onStep, onKitchen }: Props) {
  const { t } = useUi();
  const support = useThreeSupport();
  const [tab, setTab] = useState<"ingredients" | "steps">("steps");
  const [picked, setPicked] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [optIn, setOptIn] = useState(false);
  const [failed, setFailed] = useState(false);
  const pieces = useMemo(() => ingredientPieces(recipe.ingredients), [recipe.ingredients]);
  const plans = useMemo(() => planSteps(recipe.steps, pieces), [recipe.steps, pieces]);
  const total = plans.length;
  const current = plans[Math.min(step, Math.max(0, total - 1))];
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => {
    if (!playing || total === 0) return;
    const id = window.setInterval(() => {
      const next = stepRef.current + 1;
      if (next >= total) {
        setPlaying(false);
        return;
      }
      onStep(next);
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [playing, total, onStep]);

  if (!support.ready || (total === 0 && pieces.length === 0)) return null;

  const use3d = support.webgl && !failed && (!support.reducedMotion || optIn);
  const motion = !support.reducedMotion;
  const pickedPiece = picked !== null ? pieces[picked] : null;

  const controls = (
    <div className="nv-r3d__player">
      <div className="nv-r3d__controls">
        <button
          type="button"
          className="nv-r3d__ctl"
          onClick={() => {
            setPlaying(false);
            onStep(Math.max(0, step - 1));
          }}
          disabled={step <= 0}
          aria-label={t.three.prev}
          data-testid="r3d-prev"
        >
          ‹
        </button>
        <button
          type="button"
          className="nv-r3d__ctl nv-r3d__ctl--play"
          onClick={() => {
            if (!playing && step >= total - 1) onStep(0);
            setPlaying((v) => !v);
          }}
          aria-label={playing ? t.three.pause : t.three.play}
          data-testid="r3d-play"
        >
          {playing ? "❚❚" : "▶"}
        </button>
        <button
          type="button"
          className="nv-r3d__ctl"
          onClick={() => {
            setPlaying(false);
            onStep(Math.min(total - 1, step + 1));
          }}
          disabled={step >= total - 1}
          aria-label={t.three.next}
          data-testid="r3d-next"
        >
          ›
        </button>
        <span className="nv-r3d__count" data-testid="r3d-count">
          {format(t.three.stepOf, { n: step + 1, total })}
        </span>
        {onKitchen && total > 0 ? (
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              onKitchen();
            }}
            data-testid="r3d-kitchen"
            className="nv-press ml-auto rounded-md border border-brand-600 bg-white px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
          >
            🍳 {t.kitchen.open}
          </button>
        ) : null}
      </div>
      <div className="nv-r3d__progress" aria-hidden="true">
        {plans.map((p) => (
          <button
            key={p.index}
            type="button"
            tabIndex={-1}
            className={`nv-r3d__tick ${p.index === step ? "is-active" : p.index < step ? "is-done" : ""}`}
            onClick={() => {
              setPlaying(false);
              onStep(p.index);
            }}
          />
        ))}
      </div>
      {current ? (
        <p className="nv-r3d__step" aria-live="polite" data-testid="r3d-step-text" key={current.index}>
          <span className="nv-r3d__action" data-action={current.action}>
            <span aria-hidden="true">{actionEmoji(current.action)}</span> {t.three.actions[current.action]}
          </span>
          <span>{current.text}</span>
        </p>
      ) : null}
    </div>
  );

  return (
    <section className="nv-r3d" data-testid="recipe-3d" data-r3d-mode={use3d ? "webgl" : "static"} data-r3d-action={current?.action ?? ""}>
      <div className="nv-r3d__head">
        <h2 className="text-base font-bold text-gray-900">{t.three.title}</h2>
        <div className="nv-r3d__tabs" role="tablist">
          {(["steps", "ingredients"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={`nv-r3d__tab ${tab === k ? "is-active" : ""}`}
              onClick={() => setTab(k)}
              data-testid={`r3d-tab-${k}`}
            >
              {k === "steps" ? t.three.tabSteps : t.three.tabIngredients}
            </button>
          ))}
        </div>
      </div>

      {use3d ? (
        <div className="nv-r3d__viewport">
          <Stage3D
            mode={tab}
            pieces={pieces}
            steps={plans}
            step={step}
            motion={motion}
            labels={tab === "ingredients"}
            highlight={tab === "ingredients" ? picked : null}
            onPick={(i) => setPicked(i)}
            ariaLabel={
              tab === "steps" && current
                ? `${t.three.actions[current.action]} · ${current.text}`
                : pieces.map((p) => `${p.name} ${p.amount}`.trim()).join(", ")
            }
            loadingText={t.three.loading}
            testId="r3d-stage"
            onFail={() => setFailed(true)}
          />
          {tab === "ingredients" && pickedPiece ? (
            <span className="nv-r3d__picked" data-testid="r3d-picked">
              {pickedPiece.amount
                ? format(t.three.picked, { name: pickedPiece.name, amount: pickedPiece.amount })
                : format(t.three.pickedNoAmount, { name: pickedPiece.name })}
            </span>
          ) : null}
        </div>
      ) : (
        <div className="nv-r3d__static" data-testid="r3d-static">
          <p className="text-xs text-gray-500">{support.webgl && !failed ? t.three.reduced : t.three.noWebgl}</p>
          {tab === "steps" && current ? (
            <div className="nv-r3d__static-step" data-action={current.action}>
              <span className="nv-r3d__static-icon" aria-hidden="true">
                {actionEmoji(current.action)}
              </span>
              <span className="nv-r3d__static-items">
                {current.pieces.map((i) => pieces[i]?.name).filter(Boolean).join(" · ")}
              </span>
            </div>
          ) : null}
          {support.webgl && !failed && support.reducedMotion ? (
            <button type="button" className="nv-r3d__optin" onClick={() => setOptIn(true)}>
              {t.three.showAnyway}
            </button>
          ) : null}
        </div>
      )}

      <p className="mt-2 text-xs text-gray-500">{tab === "steps" ? t.three.stepHint : t.three.dragHint}</p>
      {tab === "steps" ? (
        controls
      ) : (
        <>
          <PieceLegend pieces={pieces} active={picked} onSelect={(i) => setPicked(i === picked ? null : i)} />
          <p className="mt-1 text-[11px] text-gray-400">{t.three.sizeNote}</p>
        </>
      )}
    </section>
  );
}
