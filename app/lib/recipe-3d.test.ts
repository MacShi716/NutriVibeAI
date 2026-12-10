import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TEMPLATES } from "./mock";
import { EN_RECIPES, ZH_RECIPES } from "./recipe-library";
import {
  classifyIngredient,
  classifyStep,
  COOK_ACTIONS,
  estimateGrams,
  ingredientPieces,
  planSteps,
} from "./recipe-3d";

type Lib = { name: string; recipes: { title: string; ingredients: { name: string; amount: string }[]; steps: string[] }[] };

const LIBS: Lib[] = [
  { name: "ko", recipes: TEMPLATES.map((t) => ({ title: t.title, ingredients: t.build(2), steps: t.steps })) },
  { name: "zh", recipes: ZH_RECIPES },
  { name: "en", recipes: EN_RECIPES },
];

describe("recipe 3D model", () => {
  it("reads ingredient kinds in ko, zh and en", () => {
    assert.equal(classifyIngredient("달걀"), "egg");
    assert.equal(classifyIngredient("鸡蛋"), "egg");
    assert.equal(classifyIngredient("eggplant"), "veg");
    assert.equal(classifyIngredient("배추"), "leafy");
    assert.equal(classifyIngredient("土豆"), "root");
    assert.equal(classifyIngredient("chicken breast"), "meat");
    assert.equal(classifyIngredient("두부"), "tofu");
    assert.equal(classifyIngredient("간장"), "liquid");
    assert.equal(classifyIngredient("소금"), "spice");
  });

  it("estimates rough grams from common units", () => {
    assert.equal(estimateGrams("200g", "meat"), 200);
    assert.equal(estimateGrams("2개", "egg"), 100);
    assert.equal(estimateGrams("1 tbsp", "liquid"), 15);
    assert.equal(estimateGrams("1/2 cup", "grain"), 100);
    assert.ok(estimateGrams("약간", "spice") <= 3);
    assert.ok(estimateGrams("", "veg") > 0);
  });

  it("reads cooking actions from step text in three languages", () => {
    assert.equal(classifyStep("양파를 채 썬다."), "cut");
    assert.equal(classifyStep("팬에 기름을 두르고 볶는다."), "fry");
    assert.equal(classifyStep("냄비에 물을 붓고 끓인다."), "boil");
    assert.equal(classifyStep("土豆切丝。"), "cut");
    assert.equal(classifyStep("锅中倒油，下鸡蛋翻炒。"), "fry");
    assert.equal(classifyStep("Bake at 200°C for 20 minutes."), "bake");
    assert.equal(classifyStep("Simmer until thick."), "simmer");
    assert.equal(classifyStep("Plate and serve warm."), "plate");
    assert.equal(classifyStep("Steam for 10 minutes."), "steam");
    assert.equal(classifyStep("달걀을 풀고 소금으로 간을 한다."), "mix");
    assert.equal(classifyStep("소금을 살짝 뿌린다."), "mix");
    assert.equal(classifyStep("풀기 시작하면 양파를 넣고 섞는다."), "mix");
    assert.equal(classifyStep("두부를 사각으로 썰어 절여줍니다."), "cut");
    assert.equal(classifyStep("두부를 소금에 절여줍니다."), "marinate");
  });

  for (const lib of LIBS) {
    it(`covers every ${lib.name} library recipe`, () => {
      assert.ok(lib.recipes.length > 0);
      let steps = 0;
      let visual = 0;
      for (const recipe of lib.recipes) {
        const pieces = ingredientPieces(recipe.ingredients);
        assert.ok(pieces.length > 0, `${recipe.title} has pieces`);
        for (const p of pieces) {
          assert.ok(p.scale >= 0.45 && p.scale <= 1.6, `${recipe.title} ${p.name} scale ${p.scale}`);
          assert.ok(p.count >= 1 && p.count <= 5);
        }
        const plans = planSteps(recipe.steps, pieces);
        assert.equal(plans.length, recipe.steps.length);
        for (const plan of plans) {
          assert.ok(COOK_ACTIONS.includes(plan.action));
          assert.ok(plan.pieces.every((i) => i >= 0 && i < pieces.length));
          steps += 1;
          if (plan.action !== "prep") visual += 1;
        }
      }
      // Most steps should map to a specific animation rather than the generic fallback.
      assert.ok(visual / steps >= 0.7, `${lib.name}: ${visual}/${steps} steps mapped`);
    });
  }

  it("keeps larger amounts visibly larger", () => {
    const [big, small] = ingredientPieces([
      { name: "소고기", amount: "300g" },
      { name: "소금", amount: "약간" },
    ]);
    assert.ok(big.scale > small.scale);
  });
});
