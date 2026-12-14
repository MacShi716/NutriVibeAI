import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { exportBackup, importBackup, parseBackup, toSyncCode, mergeDailyHistory } from "./backup";

class MemStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return Array.from(this.m.keys())[i] ?? null; }
  getItem(k: string) { return this.m.has(k) ? (this.m.get(k) as string) : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}
const ls = new MemStorage();
(globalThis as unknown as { window: { localStorage: MemStorage } }).window = { localStorage: ls };


const H = "nutrivibe:dailyHistory";
const day = (calories: number, meals = 1) => ({ calories, protein: 10, carbs: 20, fat: 5, meals });

describe("backup keeps the weekly history", () => {
  beforeEach(() => ls.clear());

  it("export → clear → import restores dailyHistory (JSON and sync code)", () => {
    const hist = { "2026-12-12": day(1500, 2), "2026-12-14": day(550) };
    ls.setItem(H, JSON.stringify(hist));
    ls.setItem("nutrivibe:pantry", "[]");
    const backup = exportBackup();
    assert.ok(H in backup.data);
    for (const text of [JSON.stringify(backup), toSyncCode(backup)]) {
      ls.clear();
      importBackup(parseBackup(text), "replace");
      assert.deepEqual(JSON.parse(ls.getItem(H) ?? "{}"), hist);
    }
  });

  it("an old backup without dailyHistory still imports and keeps this device's history", () => {
    ls.setItem(H, JSON.stringify({ "2026-12-14": day(550) }));
    ls.setItem("nutrivibe:pantry", JSON.stringify([{ name: "牛肉", amount: "500g", purchasedOn: null, expiresOn: null }]));
    const old = parseBackup(JSON.stringify({ app: "nutrivibe", version: 1, exportedAt: "2026-11-01T00:00:00.000Z", data: { "nutrivibe:pantry": "[]" } }));
    assert.equal(importBackup(old, "replace"), 1);
    assert.equal(ls.getItem("nutrivibe:pantry"), "[]");
    assert.deepEqual(JSON.parse(ls.getItem(H) ?? "{}"), { "2026-12-14": day(550) });
    ls.clear();
    importBackup(old, "replace");
    assert.equal(ls.getItem(H), null);
    importBackup(old, "merge");
    assert.equal(ls.getItem(H), null);
  });

  it("merge unions days, prefers the record with more meals, ignores junk and keeps 14 days", () => {
    const local = JSON.stringify({ "2026-12-10": day(800, 1), "2026-12-13": day(1200, 2), "2026-11-20": day(100) });
    const incoming = JSON.stringify({ "2026-12-10": day(1600, 2), "2026-12-14": day(550), bad: day(1), "2026-12-11": { calories: "x" } });
    const out = JSON.parse(mergeDailyHistory(local, incoming));
    assert.deepEqual(Object.keys(out).sort(), ["2026-12-10", "2026-12-13", "2026-12-14"]);
    assert.equal(out["2026-12-10"].calories, 1600);
    assert.deepEqual(JSON.parse(mergeDailyHistory(null, "not json")), {});
  });

  it("merge import keeps both devices' days", () => {
    ls.setItem(H, JSON.stringify({ "2026-12-13": day(1200) }));
    importBackup({ app: "nutrivibe", version: 1, exportedAt: "x", data: { [H]: JSON.stringify({ "2026-12-14": day(550) }) } }, "merge");
    assert.deepEqual(Object.keys(JSON.parse(ls.getItem(H) ?? "{}")).sort(), ["2026-12-13", "2026-12-14"]);
  });
});

describe("kitchen mode does not depend on the 3D view", () => {
  const detail = readFileSync(new URL("../app/recipes/view/RecipeDetail.tsx", import.meta.url), "utf8");
  it("the steps section has its own kitchen entry", () => {
    assert.match(detail, /data-testid="steps-kitchen"/);
    assert.match(detail, /onClick=\{\(\) => setKitchen\(true\)\}/);
  });
  it("Recipe3D is wrapped so a 3D crash cannot take the page down", () => {
    assert.match(detail, /<SafeBoundary>\s*<Recipe3D/);
  });
});
