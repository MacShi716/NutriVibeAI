import assert from "node:assert/strict";
import { afterEach, before, describe, it } from "node:test";

process.env.NEXT_PUBLIC_RELAY_URL = "https://relay.test/api";
process.env.NEXT_PUBLIC_STATIC_HOST = "true";

type Api = typeof import("./client-api");
let api: Api;
const realFetch = globalThis.fetch;

before(async () => {
  api = await import("./client-api");
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const COND = {
  ingredients: "牛肉, 青菜, 米饭, 面条",
  servings: 2,
  cookMinutes: 20,
  preferences: "",
  restrictions: "",
  locale: "zh",
};

function meal(title: string, name: string, step: string, slot?: string) {
  return {
    ...(slot ? { slot } : {}),
    title,
    description: "x",
    ingredients: [{ name, amount: "200g" }],
    steps: [step],
    cookMinutes: 15,
    servings: 2,
    nutrition: { calories: 400, protein: 30, carbs: 20, fat: 15 },
  };
}

function mockRelay(reply: (body: Record<string, unknown>) => unknown | null, seen: Record<string, unknown>[] = []) {
  globalThis.fetch = (async (_url: unknown, init?: { body?: string; signal?: AbortSignal }) => {
    const body = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
    seen.push({ ...body, __hasSignal: Boolean(init?.signal) });
    const out = reply(body);
    if (out === null) throw new Error("network down");
    return new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return seen;
}

/** Visible recipe text only (the nutrition note is an internal reference string). */
function visibleText(value: unknown): string {
  const strip = (r: Record<string, unknown>) => ({ title: r.title, description: r.description, ingredients: r.ingredients, steps: r.steps });
  return JSON.stringify(Array.isArray(value) ? value.map((r) => strip(r as Record<string, unknown>)) : strip(value as Record<string, unknown>));
}

const weekText = (day: string, title: string, name: string, step: string) =>
  JSON.stringify({ days: [{ date: day, meals: [meal(title, name, step, "lunch")] }] });

describe("weekly plan request", () => {
  it("sends the locale and a timeout signal, and keeps a same-language AI plan", async () => {
    const seen = mockRelay(() => ({ text: weekText("2026-12-14", "牛肉炒青菜", "牛肉", "炒熟。"), provider: "zhipu" }));
    const out = await api.requestWeeklyPlan({ startDate: "2026-12-14", conditions: COND, pinned: [] });
    assert.equal(out.ok, true);
    assert.equal(seen[0].task, "meal_plan");
    assert.equal((seen[0].conditions as { locale: string }).locale, "zh");
    assert.equal(seen[0].__hasSignal, true);
    if (out.ok) {
      assert.equal(out.plan.provider, "zhipu");
      const titles = out.plan.days.flatMap((d) => d.meals.map((m) => m.recipe?.title));
      assert.ok(titles.includes("牛肉炒青菜"));
    }
  });

  it("drops a Korean answer on a Chinese screen and fills the week from the Chinese library", async () => {
    mockRelay(() => ({ text: weekText("2026-12-14", "소고기볶음", "소고기", "볶습니다."), provider: "zhipu" }));
    const out = await api.requestWeeklyPlan({ startDate: "2026-12-14", conditions: COND, pinned: [] });
    assert.equal(out.ok, true);
    if (out.ok) {
      assert.equal(out.plan.usedMock, true);
      const recipes = out.plan.days.flatMap((d) => d.meals.flatMap((m) => (m.recipe ? [m.recipe] : [])));
      assert.ok(recipes.length > 0);
      assert.equal(/[\uac00-\ud7a3]/.test(visibleText(recipes)), false);
    }
  });

  it("falls back to the library when the relay is unreachable", async () => {
    mockRelay(() => null);
    const out = await api.requestWeeklyPlan({ startDate: "2026-12-14", conditions: COND, pinned: [] });
    assert.equal(out.ok, true);
    if (out.ok) assert.equal(out.plan.usedMock, true);
  });
});

describe("swap request", () => {
  it("sends the locale and keeps a same-language AI dish", async () => {
    const seen = mockRelay(() => ({ recipe: meal("牛肉青菜汤", "牛肉", "煮汤。"), provider: "zhipu" }));
    const out = await api.requestMealSwap({ conditions: COND, slot: "lunch", avoidTitles: ["牛肉炒青菜"] });
    assert.equal(seen[0].task, "swap");
    assert.equal((seen[0].conditions as { locale: string }).locale, "zh");
    assert.deepEqual(seen[0].avoidTitles, ["牛肉炒青菜"]);
    assert.equal(seen[0].__hasSignal, true);
    assert.equal(out.ok, true);
    if (out.ok) assert.equal(out.recipe.title, "牛肉青菜汤");
  });

  it("drops a Korean dish on a Chinese screen and uses a Chinese library dish", async () => {
    mockRelay(() => ({ recipe: meal("소고기국", "소고기", "끓입니다."), provider: "zhipu" }));
    const out = await api.requestMealSwap({ conditions: COND, slot: "lunch", avoidTitles: [] });
    assert.equal(out.ok, true);
    if (out.ok) assert.equal(/[\uac00-\ud7a3]/.test(visibleText(out.recipe)), false);
  });

  it("uses the library when the relay is unreachable", async () => {
    mockRelay(() => null);
    const out = await api.requestMealSwap({ conditions: COND, slot: "lunch", avoidTitles: [] });
    assert.equal(out.ok, true);
  });

  it("exports sane timeouts", () => {
    assert.ok(api.PLAN_REQUEST_TIMEOUT_MS >= 60_000 && api.PLAN_REQUEST_TIMEOUT_MS <= 120_000);
    assert.ok(api.SWAP_REQUEST_TIMEOUT_MS >= 30_000 && api.SWAP_REQUEST_TIMEOUT_MS <= 90_000);
  });
});
