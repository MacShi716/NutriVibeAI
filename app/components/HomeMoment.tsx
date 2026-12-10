"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { todayKey } from "@/lib/dates";
import { HOME_MOMENT_KEY, parsePrefs, visibleMoment, type HomeMoment as Moment, type HomeMomentPrefs } from "@/lib/home-moment";
import { useUi } from "./UiProvider";

const ICON: Record<Moment, string> = { breakfast: "🍳", vegFirst: "🥗", shopping: "🧺" };

function readPrefs(): HomeMomentPrefs {
  try {
    return parsePrefs(window.localStorage.getItem(HOME_MOMENT_KEY));
  } catch {
    return parsePrefs(null);
  }
}

function writePrefs(prefs: HomeMomentPrefs) {
  try {
    window.localStorage.setItem(HOME_MOMENT_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode: the card simply comes back next visit.
  }
}

/**
 * Home card chosen by local time only (breakfast, vegetables first, shopping
 * day). Rendered after mount so the static HTML stays the same for everyone.
 */
export default function HomeMoment() {
  const { t } = useUi();
  const [moment, setMoment] = useState<Moment | null>(null);

  useEffect(() => {
    const update = () => setMoment(visibleMoment(new Date(), readPrefs()));
    update();
    const id = window.setInterval(update, 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!moment) return null;

  const m = t.moment;
  const copy =
    moment === "breakfast"
      ? { title: m.breakfastTitle, body: m.breakfastBody, cta: m.breakfastCta, href: "#ingredients" }
      : moment === "vegFirst"
        ? { title: m.vegTitle, body: m.vegBody, cta: m.vegCta, href: "/meal-plan" }
        : { title: m.shopTitle, body: m.shopBody, cta: m.shopCta, href: "/shopping-list" };

  function hideToday() {
    writePrefs({ ...readPrefs(), hiddenOn: todayKey() });
    setMoment(null);
  }
  function turnOff() {
    writePrefs({ ...readPrefs(), off: true });
    setMoment(null);
  }

  return (
    <section className={`nv-moment nv-moment--${moment} anim-fade-up`} aria-label={m.aria} data-testid="home-moment" data-moment={moment}>
      <span className="nv-moment__icon" aria-hidden="true">
        {ICON[moment]}
      </span>
      <div className="nv-moment__copy">
        <h2 className="nv-moment__title">{copy.title}</h2>
        <p className="nv-moment__body">{copy.body}</p>
        <div className="nv-moment__actions">
          {copy.href.startsWith("#") ? (
            <a href={copy.href} className="nv-moment__cta">
              {copy.cta}
            </a>
          ) : (
            <Link href={copy.href} className="nv-moment__cta">
              {copy.cta}
            </Link>
          )}
          <button type="button" className="nv-moment__link" onClick={hideToday}>
            {m.hideToday}
          </button>
          <button type="button" className="nv-moment__link" onClick={turnOff}>
            {m.turnOff}
          </button>
        </div>
      </div>
    </section>
  );
}
