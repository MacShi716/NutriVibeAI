import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ko } from "../i18n/messages/ko";
import { zh } from "../i18n/messages/zh";
import { en } from "../i18n/messages/en";
import { BUCKWHEAT_SYNONYMS, mentionsBuckwheat } from "./buckwheat";
import { diningCodeSearchUrl, diningKeyword, firstDiningKeyword } from "./diningcode";
import { restrictedHits } from "./gemini";
import * as game from "./gamification";

const HAN = /[\u3400-\u9fff]/;

// ---- a tiny browser stand-in for the localStorage-based playground
const store = new Map<string, string>();
const events: unknown[] = [];
(globalThis as unknown as { window: unknown }).window = {
  localStorage: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
  dispatchEvent: (e: unknown) => {
    events.push(e);
    return true;
  },
};

const KEY = "nutrivibe:game";
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

describe("playground: spinner achievement (bug fix)", () => {
  beforeEach(() => store.clear());

  it("the first spin unlocks the spinner achievement and completes the spin mission when it is today's", () => {
    const r = game.trackEvent({ type: "roll" });
    const s = game.getGameState();
    assert.equal(s.rolls, 1);
    assert.equal(s.today.rolls, 1);
    assert.ok(s.achievements.includes("roll_1"), "roll_1 unlocked on the first spin");
    assert.ok(r.newAchievements.some((a) => a.id === "roll_1"));
    if (game.todaysMissions().some((m) => m.id === "m_roll")) assert.ok(s.missions.done.includes("m_roll"));
  });

  it("an old save without today.rolls no longer turns the counter into NaN", () => {
    store.set(
      KEY,
      JSON.stringify({
        xp: 40,
        totalRecipes: 2,
        achievements: ["first_recipe"],
        missions: { date: today(), done: [] },
        today: { date: today(), recipes: 2, multiRecipes: 0, fastRecipes: 0, favorites: 0, checks: 0, profile: false },
      })
    );
    game.trackEvent({ type: "roll" });
    game.trackEvent({ type: "roll" });
    game.trackEvent({ type: "roll" });
    const s = game.getGameState();
    assert.equal(s.today.rolls, 3);
    assert.equal(s.rolls, 3);
    assert.ok(Number.isFinite(s.xp));
    assert.ok(s.achievements.includes("roll_1") && s.achievements.includes("roll_3"));
    assert.ok(s.achievements.includes("first_recipe"), "existing achievements are kept");
  });

  it("normalizeStats repairs junk values", () => {
    const s = game.normalizeStats({ xp: Number.NaN, rolls: "x" as unknown as number, achievements: [1, "a"] as unknown as string[] });
    assert.equal(s.xp, 0);
    assert.equal(s.rolls, 0);
    assert.deepEqual(s.achievements, ["a"]);
    assert.equal(s.today.cooks, 0);
    assert.deepEqual(s.today.cookedIds, []);
  });
});

describe("playground: points come from real actions", () => {
  beforeEach(() => store.clear());

  it("cook-done earns points once per dish per day and unlocks cook_1", () => {
    const first = game.trackEvent({ type: "cook", recipeId: "r1" });
    assert.ok(first.xpGained >= game.XP_RULES.cook);
    const s1 = game.getGameState();
    assert.equal(s1.totalCooks, 1);
    assert.ok(s1.achievements.includes("cook_1"));
    const again = game.trackEvent({ type: "cook", recipeId: "r1" });
    const s2 = game.getGameState();
    assert.equal(s2.totalCooks, 2);
    assert.equal(again.xpGained - again.completedMissions.reduce((n, m) => n + m.xp, 0) - again.newAchievements.length * 20, 0, "same dish again: no base points");
    const other = game.trackEvent({ type: "cook", recipeId: "r2" });
    assert.ok(other.xpGained >= game.XP_RULES.cook);
  });

  it("weekly plan earns points for the first plan of the day and unlocks plan_1", () => {
    const a = game.trackEvent({ type: "weeklyPlan" });
    assert.ok(a.xpGained >= game.XP_RULES.weeklyPlan);
    assert.ok(game.getGameState().achievements.includes("plan_1"));
    const b = game.trackEvent({ type: "weeklyPlan" });
    assert.equal(b.xpGained - b.completedMissions.reduce((n, m) => n + m.xp, 0) - b.newAchievements.length * 20, 0);
    assert.equal(game.getGameState().weeklyPlans, 2);
  });

  it("moving bought items into the pantry earns 2 per item, capped at 10", () => {
    const xp0 = game.getGameState().xp;
    const r = game.trackEvent({ type: "pantryMove", count: 3 });
    const base = r.xpGained - r.completedMissions.reduce((n, m) => n + m.xp, 0) - r.newAchievements.length * 20;
    assert.equal(base, 6);
    const r2 = game.trackEvent({ type: "pantryMove", count: 20 });
    const base2 = r2.xpGained - r2.completedMissions.reduce((n, m) => n + m.xp, 0) - r2.newAchievements.length * 20;
    assert.equal(base2, 10);
    const s = game.getGameState();
    assert.equal(s.pantryMoved, 23);
    assert.ok(s.achievements.includes("pantry_move_10"));
    assert.ok(s.xp > xp0);
    assert.equal(game.trackEvent({ type: "pantryMove", count: 0 }).xpGained, 0);
  });

  it("every achievement and mission has copy in all three languages, Korean without Chinese characters", () => {
    for (const a of game.ACHIEVEMENTS) {
      for (const t of [ko, zh, en]) assert.ok(Object.prototype.hasOwnProperty.call(t.achievements, a.id), a.id);
      const k = (ko.achievements as Record<string, { title: string; desc: string }>)[a.id];
      assert.ok(!HAN.test(k.title + k.desc), a.id);
    }
    for (const id of ["m_cook", "m_plan", "m_pantry", "m_roll"]) {
      for (const t of [ko, zh, en]) assert.ok(Object.prototype.hasOwnProperty.call(t.missions, id), id);
    }
  });
});

describe("DiningCode keyword from the current dish", () => {
  it("uses the Korean title, or the main ingredients in Korean", () => {
    assert.equal(diningKeyword({ title: "소고기 토마토 볶음 (2인분)", ingredients: [] }), "소고기 토마토 볶음");
    assert.equal(diningKeyword({ title: "番茄炒牛肉", ingredients: [{ name: "牛肉" }, { name: "盐" }, { name: "番茄" }] }), "소고기 토마토");
    assert.equal(diningKeyword({ title: "Beef bulgogi", ingredients: [{ name: "beef" }, { name: "onion" }] }), "소고기 양파");
    assert.ok(diningCodeSearchUrl("소고기 토마토").includes(encodeURIComponent("소고기 토마토")));
  });

  it("never suggests buckwheat dishes", () => {
    for (const title of ["물냉면", "메밀국수", "막국수", "판모밀", "冷面", "荞麦面", "Soba salad", "Buckwheat noodles"]) {
      assert.equal(diningKeyword({ title, ingredients: [] }), "", title);
    }
    assert.equal(diningKeyword({ title: "凉拌面", ingredients: [{ name: "荞麦面" }] }), "");
    assert.equal(firstDiningKeyword([{ title: "비빔냉면" }, { title: "김치찌개" }]), "김치찌개");
    assert.equal(firstDiningKeyword([]), "");
  });

  it("shares one buckwheat list with the restriction filter", () => {
    for (const w of ["냉면", "메밀국수", "막국수", "소바", "荞麦", "冷面", "soba", "buckwheat"]) {
      assert.ok(BUCKWHEAT_SYNONYMS.includes(w), w);
      assert.ok(mentionsBuckwheat(w), w);
    }
    assert.ok(restrictedHits({ title: "막국수", ingredients: [{ name: "면", amount: "1" }] }, "메밀").length > 0);
    assert.equal(restrictedHits({ title: "김치찌개", ingredients: [{ name: "김치", amount: "1" }] }, "메밀").length, 0);
  });
});

describe("new UI strings (C)", () => {
  it("are in zh/ko/en and Korean has no Chinese characters", () => {
    const pick = (t: typeof ko) => [
      t.photo.checkHint, t.photo.include, t.photo.selected, t.photo.noneChecked,
      t.backup.syncTitle, t.backup.advanced, t.backup.advancedHint,
      t.dining.dishLabel, t.dining.buckwheatWarn, t.kitchen.start, t.kitchen.startHint,
      t.game.earnTitle, t.game.earnRules, t.three.title,
    ];
    for (const t of [ko, zh, en]) for (const v of pick(t)) assert.ok(v && v.length > 0);
    for (const v of pick(ko)) assert.ok(!HAN.test(v), v);
    assert.ok(/니다|세요/.test(ko.photo.checkHint) && /니다|세요/.test(ko.dining.buckwheatWarn));
  });
});
