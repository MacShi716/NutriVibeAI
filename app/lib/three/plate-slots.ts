/**
 * Plate layout and placement state for the home 3D hero. Pure functions (no
 * three.js) so they can be unit tested and reused by the React layer.
 */

export type PlateSlot = { x: number; z: number; scale: number };

const TAU = Math.PI * 2;

/**
 * Neat, non-overlapping positions on a plate of radius ~1.15.
 * Footprint of one piece is about 0.36 x scale.
 * 1 item: centre. 2-5: one ring. 6+: centre + ring, pieces shrink to fit.
 */
export function plateSlots(n: number): PlateSlot[] {
  if (n <= 0) return [];
  if (n === 1) return [{ x: 0, z: 0, scale: 1 }];
  if (n <= 5) {
    const r = n === 2 ? 0.42 : n === 3 ? 0.52 : 0.6;
    const scale = n <= 3 ? 0.9 : 0.75;
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU - Math.PI / 2;
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, scale };
    });
  }
  const ringCount = n - 1;
  const r = 0.72;
  // Shrink so neighbours on the ring keep a gap: chord = 2r sin(pi/k).
  const chord = 2 * r * Math.sin(Math.PI / ringCount);
  const scale = Math.max(0.4, Math.min(0.7, chord / 0.74));
  const slots: PlateSlot[] = [{ x: 0, z: 0, scale }];
  for (let i = 0; i < ringCount; i += 1) {
    const a = (i / ringCount) * TAU - Math.PI / 2;
    slots.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, scale });
  }
  return slots;
}

/** Tap toggles: off the plate -> placed at the end; on the plate -> removed. */
export function togglePlaced(placed: readonly string[], name: string): string[] {
  return placed.includes(name) ? placed.filter((n) => n !== name) : [...placed, name];
}

/** Keep placed items that still exist in the ingredient list, in placement order. */
export function keepPlaced(placed: readonly string[], names: readonly string[]): string[] {
  const set = new Set(names);
  const seen = new Set<string>();
  return placed.filter((n) => set.has(n) && !seen.has(n) && (seen.add(n), true));
}
