/** 다이닝코드 공개 검색 URL. 비공개 API는 사용하지 않는다. */

import { translateToKorean } from "./alias";
import { mentionsBuckwheat } from "./buckwheat";

export const DININGCODE_HOME = "https://www.diningcode.com/";

/** 확인된 공개 검색 주소: /list.dc?query=검색어 */
export function diningCodeSearchUrl(query: string): string {
  const q = query.trim();
  if (!q) return DININGCODE_HOME;
  return `https://www.diningcode.com/list.dc?query=${encodeURIComponent(q)}`;
}

/** 지역·음식 종류만 안내하는 예시 검색어. 개인 취향 기본값은 넣지 않는다. */
export const DININGCODE_SUGGESTIONS = ["한식", "점심", "분식", "백반"] as const;

type DishLike = { title: string; ingredients?: { name: string }[] | null };

const ONLY_HANGUL = /^[\uac00-\ud7a3 ]+$/;
const HAS_HANGUL = /[\uac00-\ud7a3]/;

/** Seasonings and staples that say nothing about which restaurant to look for. */
const NOT_A_DISH_HINT = new Set([
  "소금", "설탕", "간장", "식용유", "물", "후추", "참기름", "들기름", "기름", "식초", "마늘", "다진마늘", "생강",
  "고춧가루", "고추장", "된장", "깨", "참깨", "올리고당", "물엿", "맛술", "전분", "녹말", "밀가루", "버터", "올리브유", "파", "대파", "쪽파", "밥", "쌀",
]);

function cleanTitle(title: string): string {
  return title
    .replace(/[(（[【].*?[)）\]】]/g, " ")
    .replace(/[^\uac00-\ud7a3a-zA-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 20)
    .trim();
}

function koreanName(name: string): string | null {
  const raw = name.replace(/[(（].*?[)）]/g, "").trim();
  const ko = translateToKorean(raw).replace(/\s+/g, " ").trim();
  if (!ko || !ONLY_HANGUL.test(ko)) return null;
  if (NOT_A_DISH_HINT.has(ko.replace(/\s+/g, ""))) return null;
  return ko;
}

/**
 * A DiningCode search keyword for a dish: its Korean title when it has one, otherwise the
 * Korean names of its two main ingredients. Buckwheat dishes (냉면, 메밀국수, 막국수, 소바…)
 * never produce a keyword, so the app never suggests them.
 */
export function diningKeyword(dish: DishLike | null | undefined): string {
  if (!dish || !dish.title) return "";
  const ingredients = dish.ingredients ?? [];
  if (mentionsBuckwheat(dish.title) || ingredients.some((i) => mentionsBuckwheat(i.name))) return "";
  if (mentionsBuckwheat(translateToKorean(dish.title))) return "";
  if (HAS_HANGUL.test(dish.title)) {
    const title = cleanTitle(dish.title);
    if (title && HAS_HANGUL.test(title)) return title;
  }
  const names: string[] = [];
  for (const ing of ingredients) {
    const ko = koreanName(ing.name);
    if (ko && !names.includes(ko)) names.push(ko);
    if (names.length >= 2) break;
  }
  const keyword = names.join(" ");
  return mentionsBuckwheat(keyword) ? "" : keyword;
}

/** First dish in the list that yields a safe keyword. */
export function firstDiningKeyword(dishes: (DishLike | null | undefined)[]): string {
  for (const dish of dishes) {
    const k = diningKeyword(dish);
    if (k) return k;
  }
  return "";
}
