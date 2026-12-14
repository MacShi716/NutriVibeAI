import type { Recipe, RecipeIngredient } from "./types";
import { translateToKorean } from "./alias";
import nutritionData from "@/data/nutrition-data.json";

type NutritionRow = {
  name: string;
  caloriesPer: number;
  proteinPer: number;
  carbsPer: number;
  fatPer: number;
};

type RawNutritionRow = {
  name: string;
  unit: string;
  calories_per_100g?: number;
  protein_per_100g?: number;
  carbs_per_100g?: number;
  fat_per_100g?: number;
  calories_per_100ml?: number;
  protein_per_100ml?: number;
  carbs_per_100ml?: number;
  fat_per_100ml?: number;
};

const DATA: NutritionRow[] = (nutritionData as RawNutritionRow[]).map((row) => ({
  name: row.name,
  caloriesPer: row.calories_per_100g ?? row.calories_per_100ml ?? 0,
  proteinPer: row.protein_per_100g ?? row.protein_per_100ml ?? 0,
  carbsPer: row.carbs_per_100g ?? row.carbs_per_100ml ?? 0,
  fatPer: row.fat_per_100g ?? row.fat_per_100ml ?? 0,
}));

/** 내장 영양 참고 데이터에 등록된 총 식재료 수 (도감 진행률 표시용) */
export const TOTAL_INGREDIENTS = DATA.length;

/**
 * Staples missing from nutrition-data.json. Used for calorie lookups only, so the
 * ingredient collection count (TOTAL_INGREDIENTS) does not change.
 * Values are per 100 g of the dry or raw product, rounded reference figures.
 */
const EXTRA_ROWS: NutritionRow[] = [
  { name: "메밀", caloriesPer: 340, proteinPer: 13, carbsPer: 71, fatPer: 2.5 },
  { name: "냉면", caloriesPer: 340, proteinPer: 10, carbsPer: 74, fatPer: 1.5 },
  { name: "국수", caloriesPer: 350, proteinPer: 11, carbsPer: 74, fatPer: 1.3 },
  { name: "面", caloriesPer: 350, proteinPer: 11, carbsPer: 74, fatPer: 1.3 },
  { name: "면", caloriesPer: 350, proteinPer: 11, carbsPer: 74, fatPer: 1.3 },
  { name: "noodle", caloriesPer: 350, proteinPer: 11, carbsPer: 74, fatPer: 1.3 },
  { name: "고구마", caloriesPer: 86, proteinPer: 1.6, carbsPer: 20, fatPer: 0.1 },
  { name: "옥수수", caloriesPer: 96, proteinPer: 3.4, carbsPer: 21, fatPer: 1.5 },
  { name: "양배추", caloriesPer: 25, proteinPer: 1.3, carbsPer: 5.8, fatPer: 0.1 },
  { name: "가지", caloriesPer: 25, proteinPer: 1, carbsPer: 6, fatPer: 0.2 },
  { name: "생강", caloriesPer: 80, proteinPer: 1.8, carbsPer: 18, fatPer: 0.8 },
];

/** 재료명과 사용량 문자열에서 수량(숫자)을 추출한다. */
function parseIngredient(raw: string): { name: string; grams: number | null } {
  const match = raw.match(/^([^\d]+?)\s*(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+))?\s*(kg|g|ml|l|그램|밀리리터|리터|컵|개|알|모|대|쪽|마리|공기|큰술|작은술|tbsp|tsp|tablespoons?|teaspoons?|ounces?|oz|pounds?|lbs?|cups?|克|千克|毫升|升|个|颗|根|大勺|小勺|汤匙|茶匙)?/i);
  if (!match) {
    return { name: raw.trim(), grams: null };
  }
  const name = match[1].trim();
  const rest = raw.slice(match[0].length).trim();
  // "1 盒", "1 枚", "10 只", "1 包（约10-15个）": a Chinese count word the table does not
  // convert. Reading the bare number as grams would turn "1 盒豆腐" into 1 g.
  if (!(match[4] ?? "") && /^[盒枚包只瓣片棵把支滴碗盘袋块根条]/.test(rest)) {
    return { name, grams: null };
  }
  let value = parseFloat(match[2]);
  const denom = match[3] ? parseFloat(match[3]) : 0;
  if (denom > 0) value = value / denom; // fractions such as "1/2"
  const unit = match[4] ?? "";
  let grams: number | null = value;
  if (unit === "개") grams = value * 50; // 계란 등 1개 기준 대략 50g
  else if (unit === "컵") grams = value * 150;
  else if (unit === "큰술") grams = value * 15;
  else if (unit === "작은술") grams = value * 5;
  else if (unit.toLowerCase() === "tbsp") grams = value * 15;
  else if (unit.toLowerCase() === "tsp" || unit === "小勺" || unit === "茶匙" || /^teaspoons?$/i.test(unit)) grams = value * 5;
  else if (unit === "克") grams = value;
  else if (unit === "千克") grams = value * 1000;
  else if (unit === "毫升") grams = value;
  else if (unit === "升") grams = value * 1000;
  else if (unit === "个" || unit === "颗") grams = value * 50;
  else if (unit === "根") grams = value * 100;
  else if (unit === "大勺" || unit === "汤匙" || /^tablespoons?$/i.test(unit)) grams = value * 15;
  else if (/^ounces?$/i.test(unit) || unit.toLowerCase() === "oz") grams = value * 28;
  else if (/^pounds?$/i.test(unit) || /^lbs?$/i.test(unit)) grams = value * 453;
  else if (/^cups?$/i.test(unit)) grams = value * 150;
  else if (unit === "ml") grams = value;
  else if (unit === "kg") grams = value * 1000;
  else if (unit === "l" || unit === "L" || unit === "리터") grams = value * 1000;
  else if (unit === "알") grams = value * 50; // 계란
  else if (unit === "모") grams = value * 300; // 두부 1모
  else if (unit === "대") grams = value * 40; // 대파 1대
  else if (unit === "쪽") grams = value * 5; // 마늘 1쪽
  else if (unit === "마리") grams = value * 1000; // 닭 1마리 (대략)
  else if (unit === "공기") grams = value * 210; // 밥 1공기
  return { name, grams };
}

// AI 가 쓰는 흔한 표기를 내부 데이터 이름으로 대응시킨다
// Nutrition-table lookups only (does not touch ingredient matching).
const NAME_SYNONYMS: Record<string, string> = {
  계란: "달걀",
  삼겹살: "돼지고기", // alias.ts maps 五花肉 -> 삼겹살, which has no nutrition row
  油: "식용유",
  植物油: "식용유",
  冷饭: "쌀", // cooked rice
};

export function lookupNutrition(name: string): NutritionRow | undefined {
  const exact = DATA.find((row) => row.name === name);
  if (exact) return exact;
  // "소고기(채끝)" -> "소고기", "鸡蛋" / "potato" -> "달걀" / "감자"
  const cleaned = translateToKorean(name.replace(/\([^)]*\)/g, "").replace(/\s+/g, ""));
  const mapped = NAME_SYNONYMS[cleaned] ?? cleaned;
  const direct = DATA.find((row) => row.name === mapped) ?? EXTRA_ROWS.find((row) => row.name === mapped);
  if (direct) return direct;
  // "다진 마늘", "돼지고기 등심" 처럼 내부 이름을 포함하는 경우: 가장 긴 이름(2자 이상) 우선
  let best: NutritionRow | undefined;
  for (const row of DATA) {
    if (row.name.length >= 2 && mapped.includes(row.name) && (!best || row.name.length > best.name.length)) {
      best = row;
    }
  }
  if (best) return best;
  for (const row of EXTRA_ROWS) {
    if (mapped.includes(row.name) && (!best || row.name.length > best.name.length)) best = row;
  }
  return best;
}

/**
 * Seasonings, aromatics and water. Their calories alone do not make a dish estimate:
 * a plate of 麻婆豆腐 whose tofu and pork were not counted is not a 5 kcal dish.
 */
const CONDIMENT_NAME =
  /(盐|糖|冰糖|砂糖|生抽|老抽|酱油|豉油|醋|料酒|黄酒|淀粉|味精|味素|鸡精|胡椒|花椒|蚝油|豆瓣酱|豆豉|辣椒油|香辣酱|藤椒油|芥末|五香粉|八角|香叶|桂皮|茴香|孜然|番茄酱|蛋黄酱|美乃滋|沙拉酱|^(?:食用|植物|色拉)?油$|^(?:香|芝麻)油$|^(?:饮用|热|清|凉|开)?水$|^(?:小|香)?葱(?:花)?$|^(?:生)?姜(?:片)?$|^(?:大)?蒜(?:瓣|末|蓉)?$|香菜|可乐|\boil\b|soy sauce|vinegar|\bsalt\b|sugar|pepper|seasoning|broth|bouillon|water|garlic|extract|baking powder|baking soda|간장|소금|설탕|식초|참기름|식용유|올리브오일|후추|마늘|대파)/i;

/**
 * True when no main ingredient (anything that is not a seasoning, aromatic or water)
 * contributed calories, so the total would read as a real but misleadingly low number
 * such as "0 kcal". Callers show "无法估算" instead of the number.
 */
export function isCalorieEstimateUnavailable(ingredients: RecipeIngredient[]): boolean {
  const { rows } = calcNutritionDetail(ingredients);
  return !rows.some(
    (row) => row.calories !== null && row.calories > 0 && !CONDIMENT_NAME.test(row.name.trim())
  );
}

function calcNutrition(ingredients: RecipeIngredient[]) {
  return calcNutritionDetail(ingredients).totals;
}

export function estimateNutrition(recipe: Recipe): Recipe["nutrition"] {
  const base = calcNutrition(recipe.ingredients);
  return {
    calories: base.calories,
    protein: base.protein,
    carbs: base.carbs,
    fat: base.fat,
    note: "내부 영양 참고 데이터(nutrition-data.json) 기반 추정치이며 참고용입니다.",
  };
}

type NutritionDetailRow = {
  name: string;
  amount: string;
  grams: number | null;
  caloriesPer100: number | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
};

/** 재료별 열량 상세 계산: 각 재료의 사용량(g)과 평균 열량으로 개별 열량을 산출한다 */
export function calcNutritionDetail(
  ingredients: RecipeIngredient[]
): { rows: NutritionDetailRow[]; totals: { calories: number; protein: number; carbs: number; fat: number } } {
  const rows: NutritionDetailRow[] = [];
  let calories = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const ing of ingredients) {
    const { name, grams } = parseIngredient(ing.name + " " + ing.amount);
    const row = lookupNutrition(name);
    if (!row || grams === null) {
      rows.push({
        name: ing.name,
        amount: ing.amount,
        grams,
        caloriesPer100: row?.caloriesPer ?? null,
        calories: null,
        protein: null,
        carbs: null,
        fat: null,
      });
      continue;
    }
    const c = (row.caloriesPer * grams) / 100;
    const p = (row.proteinPer * grams) / 100;
    const ca = (row.carbsPer * grams) / 100;
    const f = (row.fatPer * grams) / 100;
    calories += c;
    protein += p;
    carbs += ca;
    fat += f;
    rows.push({
      name: ing.name,
      amount: ing.amount,
      grams,
      caloriesPer100: row.caloriesPer,
      calories: Math.round(c),
      protein: Math.round(p * 10) / 10,
      carbs: Math.round(ca * 10) / 10,
      fat: Math.round(f * 10) / 10,
    });
  }
  return {
    rows,
    totals: {
      calories: Math.round(calories),
      protein: Math.round(protein * 10) / 10,
      carbs: Math.round(carbs * 10) / 10,
      fat: Math.round(fat * 10) / 10,
    },
  };
}
