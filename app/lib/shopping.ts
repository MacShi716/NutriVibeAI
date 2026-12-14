import type { Recipe, RecipeIngredient, WeeklyPlan } from "./types";
import { canonicalIngredient, sameIngredient, splitIngredientNames } from "./ingredient-names";

export type ShoppingItem = {
  name: string;
  amount: string;
  checked: boolean;
  /** true when the user typed this item in by hand */
  manual?: boolean;
};

/** 보유 식재료 목록(쉼표 구분 문자열)을 정규화한다 */
export function splitIngredients(raw: string): string[] {
  return raw
    .split(/[,，、\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function ownedList(ownedRaw: string | string[]): string[] {
  const list = Array.isArray(ownedRaw) ? ownedRaw.flatMap((x) => splitIngredients(x)) : splitIngredients(ownedRaw);
  return list.filter((x) => canonicalIngredient(x).length > 0);
}

function isOwned(name: string, owned: string[]): boolean {
  return owned.some((o) => sameIngredient(name, o));
}

/** Tap water is never something to buy. */
function isTapWater(name: string): boolean {
  return /^(?:清水|饮用水|热水|温水|开水|凉水|冷水|水|물|찬물|뜨거운물|water|hot water|cold water)$/i.test(name.replace(/\s+/g, " ").trim());
}

/** Amounts that carry no quantity. They are dropped when a real amount is present. */
const VAGUE_AMOUNT = /^(?:适量|少许|若干|少量|적당량|약간|조금|to taste|as needed|some|)$/i;

/**
 * 레시피 재료 - 보유 식재료 = 구매 필요 항목.
 * 이름은 수량·손질법을 떼어 내고("2cm 两段葱段" -> "葱"), 한 칸에 여러 재료가 적혀 있으면 나눈다.
 * 보유 재료와 비교할 때는 중·영 이름도 한국어 기준 이름으로 맞춘다("牛肉" = "소고기").
 */
export function buildShoppingList(recipeIngredients: RecipeIngredient[], ownedRaw: string | string[]): ShoppingItem[] {
  const owned = ownedList(ownedRaw);
  const out: ShoppingItem[] = [];
  for (const ing of recipeIngredients) {
    const names = splitIngredientNames(ing.name);
    for (const name of names) {
      if (isOwned(name, owned) || isTapWater(name)) continue;
      out.push({ name, amount: names.length > 1 ? "" : ing.amount.trim(), checked: false });
    }
  }
  return mergeShoppingItems([out]);
}

function joinAmounts(a: string, b: string): string {
  const left = a.trim();
  const right = b.trim();
  if (!right || left.split(" + ").includes(right)) return left;
  if (!left) return right;
  if (VAGUE_AMOUNT.test(right)) return left;
  if (VAGUE_AMOUNT.test(left)) return right;
  return left + " + " + right;
}

/** 여러 레시피의 쇼핑리스트를 병합(같은 재료는 한 줄로) */
export function mergeShoppingItems(items: ShoppingItem[][]): ShoppingItem[] {
  const map = new Map<string, ShoppingItem>();
  for (const list of items) {
    for (const item of list) {
      const key = canonicalIngredient(item.name) || item.name;
      const prev = map.get(key);
      if (prev) {
        prev.amount = joinAmounts(prev.amount, item.amount);
        prev.checked = prev.checked && item.checked;
        prev.manual = prev.manual || item.manual;
      } else {
        map.set(key, { ...item });
      }
    }
  }
  return Array.from(map.values());
}

/** Clean names saved by older versions ("2cm 两段葱段") and merge the duplicates they hid. */
export function normalizeShoppingItems(items: ShoppingItem[]): ShoppingItem[] {
  const cleaned: ShoppingItem[] = [];
  for (const item of items) {
    const names = splitIngredientNames(item.name).filter((n) => item.manual || !isTapWater(n));
    if (names.length === 0) continue;
    for (const name of names) cleaned.push({ ...item, name, amount: names.length > 1 ? "" : item.amount });
  }
  return mergeShoppingItems([cleaned]);
}

/** Remove what is already on hand from a saved list (manual items stay). */
export function withoutOwned(items: ShoppingItem[], ownedRaw: string | string[]): ShoppingItem[] {
  const owned = ownedList(ownedRaw);
  return items.filter((item) => item.manual || !isOwned(item.name, owned));
}

export function addShoppingItem(items: ShoppingItem[], name: string, amount: string): ShoppingItem[] {
  const names = splitIngredientNames(name);
  if (names.length === 0) return items;
  return mergeShoppingItems([items, names.map((n) => ({ name: n, amount: amount.trim(), checked: false, manual: true }))]);
}

export function removeShoppingItem(items: ShoppingItem[], name: string): ShoppingItem[] {
  return items.filter((item) => item.name !== name);
}

/**
 * 구매 항목을 식품군별로 분류한다. 이름을 한국어 기준으로 바꾼 뒤 비교하고,
 * 별칭 표에 없는 중·영 이름은 각 언어 단어로 직접 본다.
 */
const CATEGORY_RULES: { key: string; label: string; words: string[] }[] = [
  {
    key: "dairy",
    label: "유제품",
    words: ["우유", "치즈", "버터", "요거트", "생크림", "奶", "芝士", "黄油", "酸奶", "milk", "cheese", "butter", "yogurt", "cream"],
  },
  {
    key: "seafood",
    label: "해산물",
    words: ["새우", "오징어", "조개", "생선", "고등어", "연어", "참치", "멸치", "굴", "홍합", "꽃게", "어묵", "미역", "다시마", "김",
      "虾", "鱼", "蟹", "贝", "蛤", "鱿", "海带", "紫菜", "海苔", "shrimp", "prawn", "fish", "salmon", "tuna", "squid", "clam", "crab", "seaweed"],
  },
  {
    key: "meat",
    label: "육류·난류",
    words: ["닭", "소고기", "돼지", "삼겹살", "목살", "양고기", "달걀", "계란", "베이컨", "소시지", "햄",
      "肉", "牛", "猪", "鸡", "鸭", "羊", "排骨", "蛋", "培根", "香肠", "火腿", "beef", "pork", "chicken", "lamb", "egg", "bacon", "sausage", "ham", "meat"],
  },
  {
    key: "sauce",
    label: "장류·조미료",
    words: ["간장", "된장", "고추장", "소금", "설탕", "식용유", "올리브오일", "참기름", "들기름", "후추", "식초", "미림", "굴소스", "케첩", "마요네즈", "고춧가루", "물엿", "맛술",
      "酱", "油", "盐", "糖", "醋", "料酒", "黄酒", "味精", "鸡精", "胡椒", "花椒", "八角", "桂皮", "香叶", "草果", "陈皮", "干辣椒", "淀粉", "老干妈", "孜然", "芝麻", "底料", "水",
      "sauce", "oil", "salt", "sugar", "vinegar", "pepper", "spice", "paste", "stock", "broth", "seasoning", "honey", "syrup"],
  },
  {
    key: "grain",
    label: "곡물·건조식품",
    words: ["쌀", "밥", "면", "국수", "파스타", "밀가루", "부침가루", "빵", "떡", "당면", "메밀", "두부", "콩", "견과", "땅콩", "아몬드",
      "米", "面", "粉", "饭", "馒头", "饼", "年糕", "豆腐", "豆", "花生", "坚果", "rice", "noodle", "pasta", "flour", "bread", "oat", "tofu", "bean", "lentil", "nut", "tortilla"],
  },
  {
    key: "veggie",
    label: "채소·과일",
    words: ["양파", "감자", "고구마", "당근", "대파", "쪽파", "마늘", "생강", "브로콜리", "토마토", "배추", "시금치", "상추", "양배추", "오이", "호박", "가지", "고추", "피망", "파프리카", "버섯", "무", "콩나물", "깻잎", "사과", "바나나", "레몬", "배", "옥수수",
      "菜", "葱", "姜", "蒜", "椒", "瓜", "茄", "萝卜", "土豆", "薯", "番茄", "西红柿", "菇", "蘑", "芽", "笋", "藕", "果", "柠檬", "香蕉", "玉米", "芹", "韭", "香菜",
      "onion", "potato", "carrot", "garlic", "ginger", "broccoli", "tomato", "cabbage", "spinach", "lettuce", "cucumber", "pumpkin", "zucchini", "eggplant", "pepper", "mushroom", "radish", "apple", "banana", "lemon", "corn", "celery", "scallion"],
  },
];

/** Korean single-letter names that only count as an exact match. */
const EXACT_ONLY = new Set(["김", "굴", "무", "배", "면", "밥", "콩", "떡", "빵", "쌀", "닭"]);

export function categorizeItem(name: string): { key: string; label: string } {
  const raw = name.replace(/\s+/g, "").toLowerCase();
  const ko = canonicalIngredient(name);
  // "蛋黄酱" / "mayonnaise" style: sauces first when the name ends in a sauce word.
  if ((/(酱|酱油|sauce|소스|장)$/.test(raw) || /(鸡精|鸡粉|味精|底料|汤料)/.test(raw)) && !/(酱牛肉|酱肘)/.test(raw)) return { key: "sauce", label: "장류·조미료" };
  for (const rule of CATEGORY_RULES) {
    const hit = rule.words.some((w) => {
      if (EXACT_ONLY.has(w)) return ko === w || raw === w;
      return ko.includes(w) || raw.includes(w.toLowerCase());
    });
    if (hit) return { key: rule.key, label: rule.label };
  }
  return { key: "etc", label: "기타" };
}

/** 항목을 분류 순서대로 그룹핑한다 */
export function groupShoppingItems(items: ShoppingItem[]): { key: string; label: string; items: ShoppingItem[] }[] {
  const order = ["veggie", "meat", "seafood", "grain", "dairy", "sauce", "etc"];
  const groups = new Map<string, { key: string; label: string; items: ShoppingItem[] }>();
  for (const key of order) groups.set(key, { key, label: "", items: [] });
  for (const item of items) {
    const { key, label } = categorizeItem(item.name);
    const g = groups.get(key)!;
    g.label = label;
    g.items.push(item);
  }
  return Array.from(groups.values()).filter((g) => g.items.length > 0);
}

/** 주간 식단에서 보유 재료(입력란 + 보관함)를 뺀 일주일 장보기 목록 */
export function weeklyShoppingList(plan: WeeklyPlan, extraOwned: string[] = []): ShoppingItem[] {
  const owned = [plan.conditions.ingredients, ...extraOwned];
  const lists = plan.days.flatMap((day) =>
    day.meals
      .map((meal) => meal.recipe)
      .filter((recipe): recipe is Recipe => recipe !== null)
      .map((recipe) => buildShoppingList(recipe.ingredients, owned))
  );
  return mergeShoppingItems(lists);
}

/** 레시피에서 보유 식재료가 차지하는 비율(%)을 계산한다 (연동 표시용) */
export function calcOwnedUsage(
  recipeIngredients: RecipeIngredient[],
  ownedRaw: string | string[]
): { used: number; total: number; pct: number } {
  const owned = ownedList(ownedRaw);
  let used = 0;
  for (const ing of recipeIngredients) {
    if (splitIngredientNames(ing.name).some((name) => isOwned(name, owned))) used += 1;
  }
  const total = recipeIngredients.length;
  const pct = total > 0 ? Math.round((used / total) * 100) : 0;
  return { used, total, pct };
}
