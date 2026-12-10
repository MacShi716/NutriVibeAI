"use client";

import { format } from "@/i18n/text";
import { useUi } from "../UiProvider";

/**
 * Match result as motion: the owned ingredients that made it into the
 * recommendations fly onto a clay plate once, then the plate settles.
 * CSS only (transform/opacity); reduced motion shows the final plate.
 */
export default function MatchPlate({ names }: { names: string[] }) {
  const { t } = useUi();
  if (names.length === 0) return null;
  const shown = names.slice(0, 8);
  return (
    <div className="nv-match" data-testid="match-plate" style={{ "--n": shown.length } as React.CSSProperties}>
      <div className="nv-match__plate" aria-hidden="true">
        {shown.map((name, i) => (
          <span key={name} className="nv-match__chip" style={{ "--i": i } as React.CSSProperties}>
            {name}
          </span>
        ))}
      </div>
      <p className="nv-match__text">{format(t.three.matched, { n: names.length })}</p>
    </div>
  );
}
