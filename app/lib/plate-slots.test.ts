import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { keepPlaced, plateSlots, togglePlaced } from "./three/plate-slots";

describe("hero plate", () => {
  it("places and removes on tap (toggle), never on its own", () => {
    let placed: string[] = [];
    placed = togglePlaced(placed, "달걀");
    placed = togglePlaced(placed, "두부");
    placed = togglePlaced(placed, "양파");
    assert.deepEqual(placed, ["달걀", "두부", "양파"]);
    placed = togglePlaced(placed, "두부");
    assert.deepEqual(placed, ["달걀", "양파"]);
  });
  it("keeps placed items across list updates and drops removed ingredients", () => {
    assert.deepEqual(keepPlaced(["달걀", "두부", "양파"], ["양파", "달걀", "밥"]), ["달걀", "양파"]);
    assert.deepEqual(keepPlaced(["달걀", "달걀"], ["달걀"]), ["달걀"]);
  });
  it("lays out items on the plate without overlap, for 1 to 10 items", () => {
    for (let n = 1; n <= 10; n += 1) {
      const s = plateSlots(n);
      assert.equal(s.length, n);
      for (const p of s) assert.ok(Math.hypot(p.x, p.z) + p.scale * 0.36 <= 1.15, `inside plate n=${n}`);
      for (let i = 0; i < n; i += 1)
        for (let j = i + 1; j < n; j += 1) {
          const d = Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z);
          assert.ok(d >= (s[i].scale + s[j].scale) * 0.36, `gap n=${n} ${i}-${j} d=${d.toFixed(2)}`);
        }
    }
  });
});
