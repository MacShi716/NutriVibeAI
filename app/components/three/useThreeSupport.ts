"use client";

import { useEffect, useState } from "react";

export type ThreeSupport = { ready: boolean; webgl: boolean; reducedMotion: boolean };

let cachedWebgl: boolean | null = null;

/** WebGL check without loading three.js. Cached for the page lifetime. */
export function hasWebgl(): boolean {
  if (cachedWebgl !== null) return cachedWebgl;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    cachedWebgl = Boolean(gl);
    const lose = gl && (gl as WebGLRenderingContext).getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
  } catch {
    cachedWebgl = false;
  }
  return cachedWebgl;
}

/**
 * Low-end guess from what the browser exposes. These devices get the 2D
 * version so pages stay quick. `?3d=1` forces 3D on for testing.
 */
export function isLowEndDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency;
  return (typeof mem === "number" && mem > 0 && mem <= 2) || (typeof cores === "number" && cores > 0 && cores <= 2);
}

/** Reads WebGL support and prefers-reduced-motion after mount, so the static export HTML stays identical. */
export function useThreeSupport(): ThreeSupport {
  const [state, setState] = useState<ThreeSupport>({ ready: false, webgl: false, reducedMotion: false });
  useEffect(() => {
    const mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const params = new URLSearchParams(window.location.search);
    const forced = params.get("no3d") === "1";
    const force3d = params.get("3d") === "1";
    const update = () =>
      setState({
        ready: true,
        webgl: !forced && (force3d || !isLowEndDevice()) && hasWebgl(),
        reducedMotion: Boolean(mq?.matches),
      });
    update();
    mq?.addEventListener?.("change", update);
    return () => mq?.removeEventListener?.("change", update);
  }, []);
  return state;
}

export function usePrefersReducedMotion(): boolean {
  return useThreeSupport().reducedMotion;
}
