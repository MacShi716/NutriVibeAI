import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { momentAt, parsePrefs, visibleMoment } from "./home-moment";

// 2026-12-07 is a Monday, 12-09 a Wednesday, 12-13 a Sunday (local time).
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);

describe("home moment", () => {
  it("shows the shopping list all day on Wednesday and Sunday", () => {
    assert.equal(momentAt(at(9, 8)), "shopping");
    assert.equal(momentAt(at(13, 18)), "shopping");
    assert.equal(momentAt(at(9, 23)), "shopping");
  });
  it("suggests breakfast in the morning", () => {
    assert.equal(momentAt(at(7, 5)), "breakfast");
    assert.equal(momentAt(at(7, 10, 29)), "breakfast");
    assert.equal(momentAt(at(7, 10, 30)), null);
    assert.equal(momentAt(at(7, 4, 59)), null);
  });
  it("reminds to eat vegetables first before lunch and dinner", () => {
    assert.equal(momentAt(at(8, 11)), "vegFirst");
    assert.equal(momentAt(at(8, 12, 59)), "vegFirst");
    assert.equal(momentAt(at(8, 17, 30)), "vegFirst");
    assert.equal(momentAt(at(8, 19, 30)), null);
    assert.equal(momentAt(at(8, 15)), null);
  });
  it("respects off and hidden-today", () => {
    assert.equal(visibleMoment(at(7, 8), { off: true, hiddenOn: null }), null);
    assert.equal(visibleMoment(at(7, 8), { off: false, hiddenOn: "2026-12-07" }), null);
    assert.equal(visibleMoment(at(8, 8), { off: false, hiddenOn: "2026-12-07" }), "breakfast");
  });
  it("parses bad storage safely", () => {
    assert.deepEqual(parsePrefs("{oops"), { off: false, hiddenOn: null });
    assert.deepEqual(parsePrefs(null), { off: false, hiddenOn: null });
    assert.deepEqual(parsePrefs('{"off":true}'), { off: true, hiddenOn: null });
  });
});
