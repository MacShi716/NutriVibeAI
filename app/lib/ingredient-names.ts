import type { Locale } from "../i18n/locale";
import { translateToKorean } from "./alias";

/**
 * Ingredient name helpers shared by the shopping list, pantry matching and photo recognition.
 * They only normalise names for comparison and display; mock.ts matching rules are untouched.
 */

/** Korean canonical name -> Chinese / English display name. */
const DISPLAY: Record<string, { zh: string; en: string }> = {
  쌀: { zh: "大米", en: "rice" },
  달걀: { zh: "鸡蛋", en: "egg" },
  닭가슴살: { zh: "鸡胸肉", en: "chicken breast" },
  닭고기: { zh: "鸡肉", en: "chicken" },
  닭: { zh: "鸡肉", en: "chicken" },
  소고기: { zh: "牛肉", en: "beef" },
  돼지고기: { zh: "猪肉", en: "pork" },
  삼겹살: { zh: "五花肉", en: "pork belly" },
  목살: { zh: "猪颈肉", en: "pork neck" },
  양고기: { zh: "羊肉", en: "lamb" },
  두부: { zh: "豆腐", en: "tofu" },
  연어: { zh: "三文鱼", en: "salmon" },
  고등어: { zh: "青花鱼", en: "mackerel" },
  우유: { zh: "牛奶", en: "milk" },
  치즈: { zh: "奶酪", en: "cheese" },
  버터: { zh: "黄油", en: "butter" },
  요거트: { zh: "酸奶", en: "yogurt" },
  김치: { zh: "泡菜", en: "kimchi" },
  양파: { zh: "洋葱", en: "onion" },
  감자: { zh: "土豆", en: "potato" },
  고구마: { zh: "红薯", en: "sweet potato" },
  당근: { zh: "胡萝卜", en: "carrot" },
  브로콜리: { zh: "西兰花", en: "broccoli" },
  시금치: { zh: "菠菜", en: "spinach" },
  토마토: { zh: "番茄", en: "tomato" },
  방울토마토: { zh: "小番茄", en: "cherry tomato" },
  버섯: { zh: "蘑菇", en: "mushroom" },
  대파: { zh: "大葱", en: "green onion" },
  쪽파: { zh: "小葱", en: "scallion" },
  마늘: { zh: "大蒜", en: "garlic" },
  생강: { zh: "姜", en: "ginger" },
  고추: { zh: "辣椒", en: "chili pepper" },
  파프리카: { zh: "彩椒", en: "bell pepper" },
  피망: { zh: "青椒", en: "green pepper" },
  오이: { zh: "黄瓜", en: "cucumber" },
  배추: { zh: "白菜", en: "napa cabbage" },
  양배추: { zh: "卷心菜", en: "cabbage" },
  상추: { zh: "生菜", en: "lettuce" },
  깻잎: { zh: "苏子叶", en: "perilla leaf" },
  콩나물: { zh: "豆芽", en: "bean sprouts" },
  호박: { zh: "南瓜", en: "pumpkin" },
  애호박: { zh: "西葫芦", en: "zucchini" },
  가지: { zh: "茄子", en: "eggplant" },
  무: { zh: "白萝卜", en: "radish" },
  옥수수: { zh: "玉米", en: "corn" },
  레몬: { zh: "柠檬", en: "lemon" },
  바나나: { zh: "香蕉", en: "banana" },
  사과: { zh: "苹果", en: "apple" },
  배: { zh: "梨", en: "pear" },
  딸기: { zh: "草莓", en: "strawberry" },
  포도: { zh: "葡萄", en: "grape" },
  오렌지: { zh: "橙子", en: "orange" },
  새우: { zh: "虾", en: "shrimp" },
  오징어: { zh: "鱿鱼", en: "squid" },
  조개: { zh: "蛤蜊", en: "clam" },
  참치: { zh: "金枪鱼", en: "tuna" },
  멸치: { zh: "小鱼干", en: "anchovy" },
  어묵: { zh: "鱼饼", en: "fish cake" },
  미역: { zh: "裙带菜", en: "seaweed" },
  김: { zh: "海苔", en: "laver" },
  떡: { zh: "年糕", en: "rice cake" },
  소시지: { zh: "香肠", en: "sausage" },
  햄: { zh: "火腿", en: "ham" },
  베이컨: { zh: "培根", en: "bacon" },
  소면: { zh: "面条", en: "noodles" },
  파스타면: { zh: "意大利面", en: "pasta" },
  당면: { zh: "粉丝", en: "glass noodles" },
  밀가루: { zh: "面粉", en: "flour" },
  빵: { zh: "面包", en: "bread" },
  콩: { zh: "黄豆", en: "beans" },
  땅콩: { zh: "花生", en: "peanut" },
  간장: { zh: "酱油", en: "soy sauce" },
  된장: { zh: "大酱", en: "soybean paste" },
  고추장: { zh: "辣椒酱", en: "gochujang" },
  참기름: { zh: "香油", en: "sesame oil" },
  식용유: { zh: "食用油", en: "cooking oil" },
  설탕: { zh: "糖", en: "sugar" },
  소금: { zh: "盐", en: "salt" },
  후추: { zh: "胡椒", en: "pepper" },
  메밀: { zh: "荞麦", en: "buckwheat" },
};

/** Spelling variants that should count as the same item when comparing. */
const SAME_AS: Record<string, string> = {
  계란: "달걀",
  닭: "닭고기",
  파: "대파",
  姜: "생강",
  生姜: "생강",
  ginger: "생강",
};

const HANGUL = /[\uac00-\ud7a3]/;
const LATIN = /[a-z]/i;
const HAN = /[\u3400-\u9fff]/;

/**
 * Repair names that mix scripts, such as "브로ccoli": complete the Hangul part from the
 * known ingredient list, otherwise drop the stray Latin letters.
 */
export function fixMixedScript(raw: string): string {
  const name = raw.trim();
  const kana = /[\u3040-\u30ff]/.test(name);
  if (!((HANGUL.test(name) || kana) && LATIN.test(name))) return name;
  const hangul = name.replace(/[^\uac00-\ud7a3]/g, "");
  const latin = name.replace(/[^a-z]/gi, "").toLowerCase();
  const viaLatin = Object.entries(DISPLAY).find(([, v]) => v.en.replace(/\s+/g, "").endsWith(latin) && latin.length >= 3);
  const prefixed = Object.keys(DISPLAY).filter((ko) => hangul.length > 0 && ko.startsWith(hangul));
  if (prefixed.length === 1) return prefixed[0];
  if (viaLatin && (hangul.length === 0 || viaLatin[0].startsWith(hangul))) return viaLatin[0];
  return hangul || name;
}

const CUT_WORDS_ZH = /(段|片|丝|末|丁|块|粒|碎|泥|蓉|条|花|圈|瓣)$/;
const LEADING_QTY =
  /^(?:约|大约|약|about\s+)?\s*(?:\d+(?:\.\d+)?\s*(?:cm|mm|g|kg|ml|l|厘米|公分|克|毫升|个|颗|根|段|片|块|勺|大勺|小勺|条|只|把|瓣|개|큰술|작은술|쪽|대|cloves?|slices?|pieces?|tbsp|tsp|cups?)?|[一二两三四五六七八九十半几]+\s*(?:厘米|公分|克|毫升|个|颗|根|段|片|块|勺|大勺|小勺|条|只|把|瓣))\s*/i;
const PREP_WORDS =
  /^(?:切好的|切碎的|切段的|切片的|新鲜的?|适量的?|少许|다진|채\s*썬|썬|송송\s*썬|chopped|minced|sliced|diced|fresh|grated|crushed)\s*/i;
const TRAILING_QTY = /\s*\d+(?:\.\d+)?\s*(?:g|kg|ml|l|克|毫升|个|颗|根|片|块|개|큰술|작은술)?$/i;
const TRAILING_NOTES = /(?:各|少许|适量|若干|备用|切段|切片|切丝|切末|切块|\s+to taste|\s+for garnish|\([^)]*\)|（[^）]*）)+$/i;

/**
 * Strip quantities, cuts and notes from one ingredient name: "2cm 两段葱段" -> "葱",
 * "姜各" -> "姜", "다진 마늘" -> "마늘". The amount column keeps the quantity.
 */
export function cleanIngredientName(raw: string): string {
  let name = fixMixedScript(raw).replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) {
    const before = name;
    name = name.replace(LEADING_QTY, "").replace(PREP_WORDS, "").replace(TRAILING_NOTES, "").replace(TRAILING_QTY, "").trim();
    if (name === before) break;
  }
  // Chinese cut suffix on an aromatic: 葱段 -> 葱, 姜片 -> 姜, 蒜末 -> 蒜. Keep 葱花 → 葱 too.
  if (HAN.test(name) && name.length >= 2 && CUT_WORDS_ZH.test(name)) {
    const stem = name.replace(CUT_WORDS_ZH, "");
    if (/^(?:葱|大葱|小葱|香葱|姜|生姜|蒜|大蒜|辣椒|干辣椒|洋葱|胡萝卜|土豆|黄瓜|青椒|肉|牛肉|猪肉|鸡肉)$/.test(stem)) name = stem;
  }
  return name || raw.trim();
}

/** Split "两片姜片，葱花" style names into separate cleaned names. */
export function splitIngredientNames(raw: string): string[] {
  return raw
    .split(/[,，、;；]|\s和\s|(?<=[\u3400-\u9fff])和(?=[\u3400-\u9fff])/)
    .map(cleanIngredientName)
    .filter((name) => name.length > 0);
}

/** Chinese or English display name -> Korean key, for names the alias table does not know. */
function reverseDisplay(name: string): string | null {
  const key = name.replace(/\s+/g, " ").trim().toLowerCase();
  const extra: Record<string, string> = { aubergine: "가지", eggplants: "가지", scallions: "쪽파", "spring onion": "대파", courgette: "애호박" };
  if (extra[key]) return extra[key];
  for (const [ko, v] of Object.entries(DISPLAY)) {
    if (v.en === key || v.en + "s" === key || v.en + "es" === key || v.zh === name.trim()) return ko;
  }
  return null;
}

/** Comparison key: cleaned, mapped onto the Korean alias table, spelling variants merged. */
export function canonicalIngredient(raw: string): string {
  const cleaned = cleanIngredientName(raw);
  const direct = SAME_AS[cleaned.toLowerCase()] ?? SAME_AS[cleaned];
  if (direct) return direct;
  const ko = translateToKorean(cleaned);
  return SAME_AS[ko] ?? ko;
}

/** True when two names refer to the same item (exact key, or one key contains the other). */
export function sameIngredient(a: string, b: string): boolean {
  const ka = canonicalIngredient(a);
  const kb = canonicalIngredient(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const short = ka.length <= kb.length ? ka : kb;
  const long = short === ka ? kb : ka;
  // A one-letter key such as "무" or "배" must match exactly to avoid "무" ~ "무말랭이" style hits.
  return short.length >= 2 && long.includes(short);
}

/** Show an ingredient name in the UI language. Unknown names are returned cleaned. */
export function localizeIngredientName(raw: string, locale: Locale): string {
  const cleaned = cleanIngredientName(raw);
  if (!cleaned) return "";
  if (locale === "ko") {
    if (HANGUL.test(cleaned) && !LATIN.test(cleaned) && !HAN.test(cleaned)) return cleaned;
    const back = reverseDisplay(cleaned);
    if (back) return back;
    const ko = canonicalIngredient(cleaned);
    return HANGUL.test(ko) && !HAN.test(ko) && !LATIN.test(ko) ? ko : cleaned;
  }
  const isTarget = locale === "zh" ? HAN.test(cleaned) && !HANGUL.test(cleaned) : !HANGUL.test(cleaned) && !HAN.test(cleaned);
  if (isTarget) return cleaned;
  const ko = canonicalIngredient(cleaned);
  const hit = DISPLAY[ko];
  if (hit) return hit[locale];
  const partial = Object.keys(DISPLAY)
    .filter((key) => key.length >= 2 && ko.includes(key))
    .sort((x, y) => y.length - x.length)[0];
  return partial ? DISPLAY[partial][locale] : cleaned;
}

export function localizeIngredientNames(names: string[], locale: Locale): string[] {
  const out: string[] = [];
  for (const raw of names) {
    const name = localizeIngredientName(raw, locale);
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}
