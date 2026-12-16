"use client";

import { useEffect, useRef, useState } from "react";
import { useUi } from "@/components/UiProvider";
import { format } from "@/i18n/text";
import { formatClock, parseStepDuration, speechLang } from "@/lib/kitchen";

type WakeLockLike = { release: () => Promise<void> };

function beep(): void {
  try {
    const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      const ctx = new Ctx();
      [0, 0.35, 0.7].forEach((at) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.value = 0.2;
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + at);
        osc.stop(ctx.currentTime + at + 0.2);
      });
    }
  } catch {
    // 소리를 낼 수 없는 환경은 진동·화면 안내만 쓴다
  }
  try {
    navigator.vibrate?.([300, 150, 300]);
  } catch {
    // 진동 미지원
  }
}

/**
 * Full-screen kitchen mode: big current step, prev/next, a countdown when the step
 * names a time, optional read-aloud in the UI language, and a screen wake lock where
 * the browser offers one. Every browser API is optional.
 */
export default function KitchenMode({
  steps,
  step,
  onStep,
  onClose,
  onDone,
}: {
  steps: string[];
  step: number;
  onStep: (n: number) => void;
  onClose: () => void;
  onDone?: () => void;
}) {
  const { t, locale } = useUi();
  const total = steps.length;
  const text = steps[Math.min(step, total - 1)] ?? "";
  const duration = parseStepDuration(text);
  const [left, setLeft] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);
  const [speak, setSpeak] = useState(false);
  const [wake, setWake] = useState(false);
  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  const endRef = useRef<number | null>(null);

  // Screen wake lock, ignored when unsupported or refused.
  useEffect(() => {
    let lock: WakeLockLike | null = null;
    let cancelled = false;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockLike> } };
    const acquire = () => {
      nav.wakeLock
        ?.request("screen")
        .then((l) => {
          if (cancelled) void l.release();
          else {
            lock = l;
            setWake(true);
          }
        })
        .catch(() => setWake(false));
    };
    // The browser drops the lock when the screen locks or the tab is hidden; take it again on return.
    const onVisible = () => {
      if (document.visibilityState === "visible" && !cancelled) acquire();
    };
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (lock) void lock.release().catch(() => undefined);
    };
  }, []);

  // Escape closes; body scroll is locked while open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onStep(Math.min(total - 1, step + 1));
      if (e.key === "ArrowLeft") onStep(Math.max(0, step - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, onStep, step, total]);

  // Read the step aloud when it changes and speech is on.
  useEffect(() => {
    if (!speak || !canSpeak || !text) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = speechLang(locale);
      window.speechSynthesis.speak(u);
    } catch {
      // 음성 합성 실패는 무시
    }
  }, [speak, canSpeak, text, locale]);

  useEffect(() => () => {
    if (canSpeak) window.speechSynthesis.cancel();
  }, [canSpeak]);

  // Countdown.
  useEffect(() => {
    if (left === null) return;
    const id = window.setInterval(() => {
      const end = endRef.current ?? Date.now();
      const rest = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(rest);
      if (rest <= 0) {
        window.clearInterval(id);
        setLeft(null);
        setFinished(true);
        beep();
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [left === null]); // eslint-disable-line react-hooks/exhaustive-deps

  function startTimer(seconds: number) {
    endRef.current = Date.now() + seconds * 1000;
    setFinished(false);
    setLeft(seconds);
  }

  const big = "nv-btn rounded-xl px-5 py-4 text-lg font-bold";

  return (
    <div
      className="nv-overlay fixed inset-0 z-50 flex flex-col bg-white p-5 sm:p-8"
      role="dialog"
      aria-modal="true"
      aria-label={t.kitchen.open}
      data-testid="kitchen-mode"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-gray-500" data-testid="kitchen-count">
          {format(t.kitchen.stepOf, { n: step + 1, total })}
        </span>
        <div className="flex items-center gap-2">
          {wake && <span className="text-xs text-brand-700" data-testid="kitchen-wake">{t.kitchen.wake}</span>}
          {canSpeak ? (
            <button
              type="button"
              aria-pressed={speak}
              onClick={() => setSpeak((v) => !v)}
              data-testid="kitchen-speak"
              className="nv-btn-secondary rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700"
            >
              {speak ? t.kitchen.speakOn : t.kitchen.speakOff}
            </button>
          ) : (
            <span className="text-xs text-gray-400" data-testid="kitchen-no-speech">{t.kitchen.noSpeech}</span>
          )}
          <button
            type="button"
            onClick={onClose}
            data-testid="kitchen-close"
            aria-label={t.kitchen.close}
            className="nv-btn-secondary rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700"
          >
            ✕ {t.kitchen.close}
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-6 overflow-y-auto py-6 text-center">
        <p className="max-w-3xl text-2xl font-bold leading-relaxed text-gray-900 sm:text-4xl" aria-live="polite" data-testid="kitchen-step">
          {text}
        </p>
        {duration !== null && left === null && (
          <button type="button" onClick={() => startTimer(duration)} data-testid="kitchen-timer" className={`${big} bg-brand-600 text-white hover:bg-brand-700`}>
            ⏱ {format(t.kitchen.timer, { time: formatClock(duration) })}
          </button>
        )}
        {left !== null && (
          <div className="flex flex-col items-center gap-2">
            <span className="nv-num text-5xl font-bold text-brand-700" data-testid="kitchen-left">{formatClock(left)}</span>
            <span className="text-sm text-gray-500">{format(t.kitchen.running, { time: formatClock(left) })}</span>
            <button type="button" onClick={() => setLeft(null)} className="nv-press text-sm font-semibold text-gray-600 underline">
              {t.kitchen.stop}
            </button>
          </div>
        )}
        {finished && (
          <p className="rounded-lg bg-amber-50 px-4 py-2 text-lg font-bold text-amber-700" role="alert" data-testid="kitchen-finished">
            {t.kitchen.finished}
          </p>
        )}
      </div>

      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => onStep(Math.max(0, step - 1))}
          disabled={step <= 0}
          data-testid="kitchen-prev"
          className={`${big} flex-1 border border-gray-300 bg-white text-gray-700 disabled:opacity-40`}
        >
          ‹ {t.kitchen.prev}
        </button>
        {step >= total - 1 && onDone ? (
          <button type="button" onClick={onDone} data-testid="kitchen-done" className={`${big} flex-1 bg-brand-600 text-white hover:bg-brand-700`}>
            ✓ {t.kitchen.done}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onStep(Math.min(total - 1, step + 1))}
            disabled={step >= total - 1}
            data-testid="kitchen-next"
            className={`${big} flex-1 bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-40`}
          >
            {t.kitchen.next} ›
          </button>
        )}
      </div>
    </div>
  );
}
