/**
 * Pure, framework-free model for the 3D recipe views.
 *
 * Everything here is presentation only: it reads a recipe's own ingredient
 * names, amounts and step text and turns them into shapes, colors, relative
 * sizes and cooking actions. It never changes recipe matching (lib/mock.ts),
 * nutrition math or serving amounts. Sizes are decorative and relative; they
 * are never shown as measurements.
 */

export type IngredientKind =
  | "meat"
  | "fish"
  | "egg"
  | "leafy"
  | "root"
  | "veg"
  | "mushroom"
  | "tofu"
  | "grain"
  | "noodle"
  | "dairy"
  | "fruit"
  | "liquid"
  | "spice"
  | "other";

export type PieceShape = "box" | "sphere" | "capsule" | "cylinder" | "cone" | "torus" | "leaf" | "drop";

export type IngredientPiece = {
  name: string;
  amount: string;
  kind: IngredientKind;
  shape: PieceShape;
  color: string;
  /** Rough weight guess in grams, only used to compare pieces with each other. */
  grams: number;
  /** Relative visual scale, 0.45 to 1.6. Decorative. */
  scale: number;
  /** How many small copies to draw (chopped look); 1 to 5. */
  count: number;
};

export type CookAction =
  | "wash"
  | "cut"
  | "mix"
  | "marinate"
  | "boil"
  | "simmer"
  | "fry"
  | "grill"
  | "bake"
  | "steam"
  | "blend"
  | "plate"
  | "rest"
  | "prep";

export const COOK_ACTIONS: readonly CookAction[] = [
  "wash",
  "cut",
  "mix",
  "marinate",
  "boil",
  "simmer",
  "fry",
  "grill",
  "bake",
  "steam",
  "blend",
  "plate",
  "rest",
  "prep",
];

export type StepPlan = {
  index: number;
  text: string;
  action: CookAction;
  /** Indices into the piece list that this step mentions (falls back to the first pieces). */
  pieces: number[];
};

type KindRule = { kind: IngredientKind; words: readonly string[] };

// Order matters: the first matching rule wins (e.g. "달걀" before "egg" fallbacks, "버섯" before veg).
const KIND_RULES: readonly KindRule[] = [
  { kind: "egg", words: ["달걀", "계란", "메추리알", "egg", "鸡蛋", "蛋"] },
  { kind: "tofu", words: ["두부", "유부", "tofu", "豆腐", "腐竹"] },
  { kind: "mushroom", words: ["버섯", "mushroom", "shiitake", "菇", "蘑", "木耳", "香菇"] },
  {
    kind: "fish",
    words: [
      "생선", "고등어", "연어", "참치", "새우", "오징어", "멸치", "조개", "굴", "게", "명태", "황태", "꽁치", "갈치", "어묵", "낙지", "문어", "홍합",
      "해물", "fish", "salmon", "tuna", "shrimp", "prawn", "squid", "cod", "anchov", "clam", "crab", "mussel", "tilapia", "seafood",
      "鱼", "虾", "蟹", "鱿", "贝", "蛤", "海鲜",
    ],
  },
  {
    kind: "meat",
    words: [
      "소고기", "쇠고기", "돼지", "닭", "고기", "삼겹", "목살", "베이컨", "햄", "소시지", "스팸", "차돌", "불고기", "갈비", "오리",
      "beef", "pork", "chicken", "turkey", "bacon", "ham", "sausage", "lamb", "meat", "steak", "duck",
      "牛肉", "猪", "鸡", "肉", "排骨", "培根", "香肠", "火腿", "羊", "鸭",
    ],
  },
  {
    kind: "noodle",
    words: ["면", "국수", "라면", "당면", "우동", "파스타", "스파게티", "noodle", "pasta", "spaghetti", "macaroni", "面", "粉丝", "米粉", "通心粉"],
  },
  {
    kind: "grain",
    words: [
      "밥", "쌀", "현미", "귀리", "오트", "떡", "빵", "밀가루", "부침가루", "전분", "보리", "식빵", "토르티야",
      "rice", "oat", "bread", "flour", "barley", "quinoa", "tortilla", "cornmeal", "cereal", "starch",
      "米", "饭", "面粉", "淀粉", "燕麦", "面包", "馒头", "年糕",
    ],
  },
  {
    kind: "dairy",
    words: ["우유", "치즈", "요거트", "요구르트", "버터", "크림", "milk", "cheese", "yogurt", "yoghurt", "butter", "cream", "牛奶", "奶酪", "芝士", "酸奶", "黄油", "奶油"],
  },
  {
    kind: "fruit",
    words: [
      "사과", "바나나", "딸기", "블루베리", "배", "귤", "오렌지", "레몬", "키위", "포도", "복숭아", "망고", "파인애플", "토마토",
      "apple", "banana", "berry", "berries", "orange", "lemon", "lime", "kiwi", "grape", "peach", "mango", "pineapple", "tomato", "raisin", "melon",
      "苹果", "香蕉", "草莓", "橙", "柠檬", "葡萄", "桃", "芒果", "菠萝", "番茄", "西红柿",
    ],
  },
  {
    kind: "leafy",
    words: [
      "배추", "상추", "시금치", "깻잎", "양배추", "케일", "청경채", "미나리", "부추", "쑥갓", "김치", "콩나물", "숙주", "브로콜리", "김", "미역",
      "lettuce", "spinach", "cabbage", "kale", "chard", "greens", "bok choy", "arugula", "broccoli", "seaweed", "sprout", "kimchi", "collard",
      "白菜", "生菜", "菠菜", "卷心菜", "包菜", "青菜", "油菜", "韭菜", "西兰花", "芹菜", "豆芽", "紫菜", "海带",
    ],
  },
  {
    kind: "root",
    words: [
      "감자", "고구마", "당근", "무", "연근", "우엉", "양파", "마늘", "생강", "단호박", "호박",
      "potato", "carrot", "radish", "turnip", "beet", "yam", "onion", "garlic", "ginger", "pumpkin", "squash",
      "土豆", "马铃薯", "红薯", "地瓜", "胡萝卜", "萝卜", "莲藕", "洋葱", "蒜", "姜", "南瓜", "山药",
    ],
  },
  {
    kind: "liquid",
    words: [
      "물", "육수", "간장", "식초", "기름", "참기름", "들기름", "올리브유", "맛술", "청주", "소스", "드레싱", "멸치액젓", "액젓", "국물", "와인", "꿀", "물엿", "올리고당",
      "water", "stock", "broth", "soy sauce", "vinegar", "oil", "sauce", "dressing", "wine", "honey", "syrup", "juice",
      "水", "高汤", "酱油", "生抽", "老抽", "醋", "油", "料酒", "蚝油", "汁", "蜂蜜",
    ],
  },
  {
    kind: "spice",
    words: [
      "소금", "후추", "설탕", "고춧가루", "고추장", "된장", "깨", "참깨", "카레", "쌈장", "다진", "파슬리",
      "salt", "pepper", "sugar", "paprika", "cumin", "cinnamon", "oregano", "basil", "thyme", "spice", "seasoning", "curry", "sesame", "chili powder",
      "盐", "胡椒", "糖", "辣椒粉", "孜然", "花椒", "八角", "芝麻", "咖喱", "鸡精", "味精", "豆瓣酱", "酱",
    ],
  },
  {
    kind: "veg",
    words: [
      "파", "대파", "쪽파", "고추", "피망", "파프리카", "오이", "가지", "애호박", "옥수수", "콩", "완두", "아스파라거스", "샐러리", "셀러리",
      "scallion", "green onion", "leek", "chili", "bell pepper", "cucumber", "eggplant", "zucchini", "corn", "bean", "pea", "asparagus", "celery", "okra",
      "葱", "辣椒", "青椒", "黄瓜", "茄子", "西葫芦", "玉米", "豆", "芦笋",
    ],
  },
];

const KIND_LOOK: Record<IngredientKind, { shape: PieceShape; colors: readonly string[] }> = {
  meat: { shape: "box", colors: ["#c2554a", "#b3473f", "#d16b5c"] },
  fish: { shape: "capsule", colors: ["#f19a7c", "#e8836a", "#f4b29a"] },
  // Warm shell tones so eggs stay readable on the light day table.
  egg: { shape: "sphere", colors: ["#e8bc5c", "#d9a63e", "#c9922e"] },
  leafy: { shape: "leaf", colors: ["#4f9d4a", "#5fae55", "#3f8a3f"] },
  root: { shape: "cone", colors: ["#e8893a", "#d9a75a", "#c98f5a", "#f1e0b8"] },
  veg: { shape: "cylinder", colors: ["#6cb34f", "#d94b3d", "#e8c547", "#7fb069"] },
  mushroom: { shape: "sphere", colors: ["#b08a64", "#9c7a58"] },
  // Slightly toasted ivory so tofu does not vanish against the board.
  tofu: { shape: "box", colors: ["#e6d7b0", "#dcc89a"] },
  // Rice/grains: deeper straw so they separate from the day table.
  grain: { shape: "sphere", colors: ["#d4b04a", "#c49a38", "#b88828"] },
  noodle: { shape: "torus", colors: ["#f0d9a0", "#e9cf8f"] },
  dairy: { shape: "cylinder", colors: ["#fbf6ea", "#f4d77a"] },
  fruit: { shape: "sphere", colors: ["#e2463d", "#f3c13a", "#f08a3c", "#7a4fb8"] },
  liquid: { shape: "drop", colors: ["#6b3f22", "#d8b048", "#9fc6e0", "#b98a4a"] },
  spice: { shape: "cone", colors: ["#c43c2c", "#8a6a4a", "#efe9dc", "#3a3a3a"] },
  other: { shape: "sphere", colors: ["#a3b18a", "#c9ada7", "#9a8c98"] },
};

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function lower(text: string): string {
  return text.toLowerCase();
}

/** Ingredient kind from the name in any of the three languages; "other" when unknown. */
const OVERRIDES: readonly [string, IngredientKind][] = [
  ["eggplant", "veg"],
  ["bell pepper", "veg"],
  ["green pepper", "veg"],
  ["배추", "leafy"],
  ["고추장", "spice"],
  ["고춧가루", "spice"],
  ["굴소스", "liquid"],
  ["peanut butter", "spice"],
];

export function classifyIngredient(name: string): IngredientKind {
  const n = lower(name);
  for (const [word, kind] of OVERRIDES) if (n.includes(word)) return kind;
  for (const rule of KIND_RULES) {
    if (rule.words.some((w) => n.includes(lower(w)))) return rule.kind;
  }
  return "other";
}

type UnitRule = { re: RegExp; grams: number };

// Grams per unit. Rough, only used to compare sizes inside one recipe.
const UNIT_RULES: readonly UnitRule[] = [
  { re: /(kg|킬로|公斤|千克)/i, grams: 1000 },
  { re: /(mg)/i, grams: 0.001 },
  { re: /(ml|㎖|밀리|毫升)/i, grams: 1 },
  { re: /(리터|升|\bl\b|liter|litre)/i, grams: 1000 },
  { re: /(g\b|그램|克|㎎|gram)/i, grams: 1 },
  { re: /(큰술|큰 술|tbsp|tablespoon|汤匙|大勺|勺)/i, grams: 15 },
  { re: /(작은술|작은 술|tsp|teaspoon|小勺|茶匙)/i, grams: 5 },
  { re: /(컵|cup|杯|碗)/i, grams: 200 },
  { re: /(공기)/i, grams: 210 },
  { re: /(oz|ounce|盎司)/i, grams: 28 },
  { re: /(lb|pound|磅)/i, grams: 454 },
  { re: /(줌|handful|把)/i, grams: 30 },
  { re: /(꼬집|pinch|少许|少量|약간|조금|适量|to taste)/i, grams: 2 },
  { re: /(쪽|clove|瓣)/i, grams: 5 },
  { re: /(장|slice|片)/i, grams: 20 },
  { re: /(모|块|block)/i, grams: 300 },
  { re: /(개|알|个|颗|只|根|piece|whole|ea\b|large|medium|small)/i, grams: 0 },
];

const PIECE_GRAMS: Partial<Record<IngredientKind, number>> = {
  egg: 50,
  fruit: 150,
  root: 120,
  veg: 80,
  mushroom: 20,
  leafy: 60,
  meat: 150,
  fish: 120,
  tofu: 300,
};

function parseNumber(amount: string): number | null {
  const frac = amount.match(/(\d+)\s*\/\s*(\d+)/);
  if (frac) {
    const whole = amount.match(/(\d+)\s+(\d+)\s*\/\s*(\d+)/);
    if (whole) return Number(whole[1]) + Number(whole[2]) / Number(whole[3]);
    return Number(frac[1]) / Number(frac[2]);
  }
  if (/[½]/.test(amount)) return 0.5 + (Number(amount.match(/\d+/)?.[0] ?? 0) || 0);
  if (/[¼]/.test(amount)) return 0.25;
  if (/반/.test(amount) && !/\d/.test(amount)) return 0.5;
  if (/半/.test(amount) && !/\d/.test(amount)) return 0.5;
  const m = amount.match(/\d+(?:\.\d+)?/);
  if (m) return Number(m[0]);
  const cn: Record<string, number> = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  for (const [k, v] of Object.entries(cn)) if (amount.includes(k)) return v;
  const ko: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4 };
  for (const [k, v] of Object.entries(ko)) if (amount.startsWith(k)) return v;
  return null;
}

/** Rough grams from an amount string like "200g", "2개", "1 cup", "1勺", "약간". */
export function estimateGrams(amount: string, kind: IngredientKind): number {
  const a = amount.trim();
  const fallback = kind === "spice" ? 3 : kind === "liquid" ? 15 : PIECE_GRAMS[kind] ?? 60;
  if (!a) return fallback;
  const n = parseNumber(a);
  for (const rule of UNIT_RULES) {
    if (rule.re.test(a)) {
      const unit = rule.grams === 0 ? PIECE_GRAMS[kind] ?? 60 : rule.grams;
      const grams = (n ?? 1) * unit;
      return Math.max(1, Math.min(2000, grams));
    }
  }
  if (n !== null) return Math.max(1, Math.min(2000, n * (PIECE_GRAMS[kind] ?? 60)));
  return fallback;
}

export function pieceScale(grams: number, maxGrams: number): number {
  if (!(maxGrams > 0)) return 1;
  // Cube root keeps volume-like proportions without huge spreads.
  const r = Math.cbrt(Math.max(grams, 1) / maxGrams);
  return Math.round(Math.max(0.45, Math.min(1.6, 0.45 + r * 1.15)) * 100) / 100;
}

export function ingredientPieces(
  ingredients: readonly { name: string; amount: string }[],
  limit = 10
): IngredientPiece[] {
  const rows = ingredients.filter((i) => i && i.name && i.name.trim()).slice(0, limit);
  const base = rows.map((row) => {
    const kind = classifyIngredient(row.name);
    const grams = estimateGrams(row.amount ?? "", kind);
    return { row, kind, grams };
  });
  const maxGrams = Math.max(1, ...base.map((b) => b.grams));
  return base.map(({ row, kind, grams }) => {
    const look = KIND_LOOK[kind];
    // Only long roots (carrot, radish) are cones; potatoes, onions and garlic read better as round shapes.
    const longRoot = /당근|carrot|胡萝卜|萝卜|radish|무$|^무|우엉|burdock/i.test(row.name);
    const shape: PieceShape = kind === "root" && !longRoot ? "sphere" : look.shape;
    const color = look.colors[hash(row.name) % look.colors.length];
    const count = kind === "leafy" || kind === "grain" || kind === "spice" ? 4 : grams >= maxGrams * 0.6 ? 3 : 2;
    return {
      name: row.name.trim(),
      amount: (row.amount ?? "").trim(),
      kind,
      shape,
      color,
      grams,
      scale: pieceScale(grams, maxGrams),
      count: Math.max(1, Math.min(5, count)),
    };
  });
}

type ActionRule = { action: CookAction; words: readonly string[] };

// Checked in order. Later steps with several verbs pick the most visual one first.
const ACTION_RULES: readonly ActionRule[] = [
  { action: "plate", words: ["담아", "담는", "담고", "마무리", "올려 완성", "곁들", "완성", "돌돌 만", "말아", "plate", "serve", "garnish", "transfer to a plate", "装盘", "盛出", "盛入", "出锅", "装碗", "捞出", "关火", "淋在", "撒上", "装入", "top with", "sprinkle", "arrange", "spread", "drizzle"] },
  { action: "bake", words: ["오븐", "굽는다", "에어프라이", "bake", "oven", "roast", "air fry", "air-fry", "烤箱", "烘烤", "烤"] },
  { action: "steam", words: ["찐다", "쪄", "찜기", "찜통", "steam", "蒸"] },
  { action: "grill", words: ["석쇠", "그릴", "grill", "broil", "barbecue", "烧烤", "煎烤"] },
  { action: "fry", words: ["볶", "튀기", "부치", "지지", "굽", "구워", "팬", "stir-fry", "stir fry", "sauté", "saute", "fry", "pan", "sear", "brown", "skillet", "wok", "炒", "煎", "炸", "爆", "锅中", "热锅", "下锅", "入锅"] },
  { action: "simmer", words: ["졸이", "졸여", "조린", "조려", "조리다", "자작", "약불", "뭉근", "simmer", "reduce", "stew", "braise", "炖", "焖", "煨", "小火", "收汁"] },
  { action: "boil", words: ["끓", "삶", "데치", "데쳐", "데친", "boil", "blanch", "poach", "cook the pasta", "cook the noodles", "煮", "焯", "烧开", "沸"] },
  { action: "blend", words: ["갈아", "믹서", "블렌더", "blend", "puree", "purée", "smoothie", "榨", "打成", "搅拌机"] },
  { action: "marinate", words: ["재워", "재운", "밑간", "절여", "절인다", "marinate", "season and rest", "腌"] },
  { action: "mix", words: ["섞", "버무", "무치", "무친", "비벼", "비빈", "풀어", "풀고", "풀기", "푼다", "풀어서", "젓", "양념장을 만", "양념을 만", "을 만든다", "를 만든다", "mix", "toss", "whisk", "stir", "combine", "beat", "fold", "拌", "搅", "调匀", "混合", "打散", "打匀"] },
  { action: "cut", words: ["썰", "썬다", "썬 ", "자르", "잘라", "자른", "다지", "다진", "다진다", "깎", "채 썰", "채썰", "깍둑", "손질", "chop", "slice", "dice", "cut", "mince", "julienne", "shred", "peel", "切", "剁", "丝", "丁", "片", "削", "去皮", "撕", "划成", "改刀"] },
  { action: "wash", words: ["씻", "헹구", "불리", "불려", "불린", "핏물", "물에 담", "wash", "rinse", "soak", "drain", "洗", "冲", "泡", "沥"] },
  { action: "rest", words: ["식혀", "식힌", "냉장", "두었다", "chill", "cool", "rest", "refrigerate", "let stand", "冷却", "放凉", "冷藏", "静置"] },
];

// Generic verbs, checked only when nothing more specific matched.
const LOW_RULES: readonly ActionRule[] = [
  { action: "simmer", words: ["냄비", "국물", "육수", "cook for", "cook until", "heat", "warm", "加热", "汤"] },
  { action: "fry", words: ["익으면", "익힌", "익혀", "cook", "油"] },
  { action: "mix", words: ["넣", "붓", "뿌려", "뿌린", "간하", "간을", "간한", "간한다", "add", "pour", "season", "加入", "放入", "倒入", "加", "盐", "酱", "调味"] },
];

export function classifyStep(text: string): CookAction {
  const t = lower(text);
  // Prefer the verb that appears earliest in the step so "썰어 볶는다" / "썰어 절여"
  // plays the first action the cook actually starts with.
  let best: { action: CookAction; at: number } | null = null;
  for (const rule of ACTION_RULES) {
    for (const w of rule.words) {
      const at = t.indexOf(lower(w));
      if (at >= 0 && (!best || at < best.at)) best = { action: rule.action, at };
    }
  }
  if (best) return best.action;
  for (const rule of LOW_RULES) {
    if (rule.words.some((w) => t.includes(lower(w)))) return rule.action;
  }
  return "prep";
}

export function planSteps(steps: readonly string[], pieces: readonly IngredientPiece[]): StepPlan[] {
  return steps.map((text, index) => {
    const t = lower(text);
    const mentioned: number[] = [];
    pieces.forEach((p, i) => {
      const n = lower(p.name);
      const short = n.replace(/\s+/g, "");
      if (n && (t.includes(n) || (short.length >= 2 && t.replace(/\s+/g, "").includes(short)))) mentioned.push(i);
    });
    const fallback = pieces.slice(0, 3).map((_, i) => (i + index) % Math.max(1, pieces.length));
    return {
      index,
      text,
      action: classifyStep(text),
      pieces: mentioned.length > 0 ? mentioned.slice(0, 5) : Array.from(new Set(fallback)),
    };
  });
}

export function actionEmoji(action: CookAction): string {
  const map: Record<CookAction, string> = {
    wash: "💧",
    cut: "🔪",
    mix: "🥣",
    marinate: "🧂",
    boil: "♨️",
    simmer: "🍲",
    fry: "🍳",
    grill: "🔥",
    bake: "♨️",
    steam: "☁️",
    blend: "🌀",
    plate: "🍽️",
    rest: "⏳",
    prep: "🧑‍🍳",
  };
  return map[action];
}
