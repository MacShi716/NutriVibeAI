"use client";

import { useRef, type ReactNode } from "react";

const PRESS_SLOP_PX = 8;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/**
 * 3D tilt with CSS transforms only (no WebGL).
 * Mouse: the card follows the pointer. Touch and pen: a subtle press tilt
 * toward the finger, released on lift or as soon as the finger moves (a
 * scroll). Listeners are passive and never call preventDefault, so vertical
 * scrolling is untouched. Reduced motion keeps the card flat (CSS and here).
 */
export default function TiltCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const press = useRef<{ id: number; x: number; y: number } | null>(null);

  function setTilt(e: React.PointerEvent<HTMLElement>, strength: number) {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const x = Math.max(-0.5, Math.min(0.5, (e.clientX - r.left) / r.width - 0.5));
    const y = Math.max(-0.5, Math.min(0.5, (e.clientY - r.top) / r.height - 0.5));
    el.style.setProperty("--tilt-x", `${(-y * 8 * strength).toFixed(2)}deg`);
    el.style.setProperty("--tilt-y", `${(x * 10 * strength).toFixed(2)}deg`);
    el.style.setProperty("--glare-x", `${((x + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--glare-y", `${((y + 0.5) * 100).toFixed(1)}%`);
  }

  function reset() {
    const el = ref.current;
    press.current = null;
    if (!el) return;
    el.classList.remove("is-pressed");
    el.style.setProperty("--tilt-x", "0deg");
    el.style.setProperty("--tilt-y", "0deg");
  }

  function onDown(e: React.PointerEvent<HTMLElement>) {
    if (e.pointerType === "mouse" || reducedMotion()) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    ref.current?.classList.add("is-pressed");
    setTilt(e, 0.55);
  }

  function onMove(e: React.PointerEvent<HTMLElement>) {
    if (e.pointerType === "mouse") {
      setTilt(e, 1);
      return;
    }
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    // Finger travelled: this is a scroll or swipe, so let go of the tilt.
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > PRESS_SLOP_PX) reset();
  }

  return (
    <article
      ref={ref}
      className={`nv-tilt ${className}`.trim()}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={reset}
      onPointerCancel={reset}
      onPointerLeave={reset}
    >
      <span className="nv-tilt__glare" aria-hidden="true" />
      {children}
    </article>
  );
}
