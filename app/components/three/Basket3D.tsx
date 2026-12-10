"use client";

import { format } from "@/i18n/text";
import { useUi } from "../UiProvider";

/** CSS 3D basket that fills up as list items are checked. Decorative; the list itself is the source of truth. */
export default function Basket3D({ count, total }: { count: number; total: number }) {
  const { t } = useUi();
  const shown = Math.min(count, 12);
  return (
    <div className="nv-basket" data-basket="" data-testid="basket-3d" aria-live="polite">
      <div className="nv-basket__scene" aria-hidden="true">
        <div className="nv-basket__body">
          <span className="nv-basket__back" />
          <span className="nv-basket__items">
            {Array.from({ length: shown }, (_, i) => (
              <span key={i} className="nv-basket__item" style={{ "--i": i, left: `${(i * 13) % 40}px` } as React.CSSProperties} />
            ))}
          </span>
          <span className="nv-basket__front" />
          <span className="nv-basket__handle" />
        </div>
      </div>
      <div className="nv-basket__text">
        <span className="nv-basket__title">{t.three.basket}</span>
        <span className="nv-basket__count">
          {format(t.three.basketCount, { n: count })} / {total}
        </span>
      </div>
    </div>
  );
}
