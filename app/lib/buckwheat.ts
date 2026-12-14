/**
 * Names that mean buckwheat (메밀). 냉면 and 메밀국수 are usually buckwheat noodles, so they
 * count as 메밀 even when the ingredient line just says "면". Shared by the restriction filter
 * and the DiningCode keyword, which must never suggest a buckwheat dish.
 */
export const BUCKWHEAT_SYNONYMS: readonly string[] = [
  "메밀",
  "모밀",
  "냉면",
  "메밀국수",
  "막국수",
  "소바",
  "판모밀",
  "荞麦",
  "冷面",
  "冷麺",
  "soba",
  "buckwheat",
  "naengmyeon",
  "makguksu",
];

function squash(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

/** True when the text names a buckwheat food in any of the three UI languages. */
export function mentionsBuckwheat(text: string): boolean {
  const s = squash(text);
  if (!s) return false;
  return BUCKWHEAT_SYNONYMS.some((w) => s.includes(squash(w)));
}
