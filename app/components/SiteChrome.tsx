"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ExpiryBanner from "@/components/ExpiryBanner";
import GameToast from "@/components/GameToast";
import LanguageSelect from "@/components/LanguageSelect";
import NativeShell from "@/components/NativeShell";
import ReminderHost from "@/components/ReminderHost";
import RestrictionBadge from "@/components/RestrictionBadge";
import ThemeSwitch from "@/components/ThemeSwitch";
import VisitTracker from "@/components/VisitTracker";
import { useUi } from "./UiProvider";

function NavLinks({ stacked }: { stacked?: boolean }) {
  const { t } = useUi();
  const pathname = usePathname();
  const item = stacked ? "block py-1" : "whitespace-nowrap";
  const play = stacked
    ? "nv-nav__play mt-1 inline-flex w-fit items-center"
    : "nv-nav__play whitespace-nowrap";
  const current = (href: string) => {
    const path = (pathname || "/").replace(/\/$/, "") || "/";
    return path === href ? "page" : undefined;
  };
  return (
    <>
      <Link href="/recipes" className={item} aria-current={current("/recipes")}>
        {t.nav.recipes}
      </Link>
      <Link href="/meal-plan" className={item} aria-current={current("/meal-plan")}>
        {t.nav.mealPlan}
      </Link>
      <Link href="/shopping-list" className={item} aria-current={current("/shopping-list")}>
        {t.nav.shopping}
      </Link>
      <Link href="/supplements" className={item} aria-current={current("/supplements")}>
        {t.nav.supplements}
      </Link>
      <Link href="/favorites" className={item} aria-current={current("/favorites")}>
        {t.nav.favorites}
      </Link>
      <Link href="/profile" className={item} aria-current={current("/profile")}>
        {t.nav.profile}
      </Link>
      <Link href="/game" className={play} aria-current={current("/game")}>
        {t.nav.game}
      </Link>
    </>
  );
}

export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const { t } = useUi();
  const pathname = usePathname();
  const menuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (menuRef.current) menuRef.current.open = false;
  }, [pathname]);

  return (
    <>
      <VisitTracker />
      <NativeShell />
      <GameToast />
      <header className="nv-chrome nv-header border-b">
        <div className="mx-auto max-w-4xl px-4 py-3 sm:px-5">
          <div className="nv-header__top flex items-center justify-between gap-3">
            <Link href="/" className="nv-brand notranslate flex shrink-0 items-center gap-2.5" translate="no">
              <span className="nv-logo flex h-8 w-8 items-center justify-center" aria-hidden="true">NV</span>
              <span className="nv-wordmark">
                NutriVibe <span className="nv-wordmark__accent">AI</span>
              </span>
            </Link>
            <nav className="nv-nav hidden min-[391px]:flex flex-wrap items-center justify-end gap-x-3 gap-y-1 sm:gap-x-4">
              <NavLinks />
            </nav>
            <details ref={menuRef} className="relative min-[391px]:hidden">
              <summary className="nv-menu nv-press cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                {t.nav.menu}
              </summary>
              <nav className="nv-chrome nv-nav nv-card nv-card--compact absolute right-0 z-20 mt-2 w-44 border p-3">
                <div className="flex flex-col gap-1">
                  <NavLinks stacked />
                </div>
              </nav>
            </details>
          </div>
          <div className="nv-controls mt-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 pt-2.5">
            <LanguageSelect />
            <ThemeSwitch />
          </div>
        </div>
      </header>
      <ExpiryBanner />
      <ReminderHost />
      <main className="mx-auto max-w-4xl px-4 py-8">{children}</main>
      <footer className="nv-chrome nv-footer border-t py-6 text-center text-xs">
        <p>{t.footer.tagline}</p>
        <p className="mt-1">
          {t.footer.localBefore}{" "}
          <Link href="/profile#backup" className="font-medium text-brand-700 underline">
            {t.footer.backupLink}
          </Link>
        </p>
        <p className="mt-1">{t.footer.disclaimer}</p>
        <RestrictionBadge />
      </footer>
    </>
  );
}
