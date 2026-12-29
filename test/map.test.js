import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../js/config.js";
import { SITES, arc, travelDays, townSites, townSize } from "../js/map.js";
import { newMatch, mapView, seededRandom } from "../js/match.js";

const pairs = SITES.flatMap((_, a) => SITES.slice(a + 1).map((_, i) => [a, a + 1 + i]));

test("96 sites, all on the sphere and none on top of another", () => {
  assert.equal(SITES.length, 96);
  for (const p of SITES) assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-9);
  assert.ok(Math.min(...pairs.map(([a, b]) => arc(a, b))) > 10);
});

test("travel is 1 to 3 days each way, a day per 60 degrees, the same both ways", () => {
  for (const [a, b] of pairs) {
    const days = travelDays(a, b);
    assert.ok(days >= 1 && days <= 3);
    assert.equal(days, travelDays(b, a));
    assert.ok(arc(a, b) <= days * 60 && arc(a, b) > (days - 1) * 60);
  }
  assert.equal(travelDays(5, 5), 0);
  // no pair sits so close to a boundary that another browser's rounding could move it
  for (const [a, b] of pairs) for (const edge of [45, 60, 120]) assert.ok(Math.abs(arc(a, b) - edge) > 1e-6);
});

test("towns start at least 45 degrees apart, at sites fixed by the seed", () => {
  for (let seed = 1; seed <= 500; seed++) {
    const sites = townSites(seededRandom(seed), 8);
    assert.equal(new Set(sites).size, 8);
    for (const a of sites) for (const b of sites) if (a !== b) assert.ok(arc(a, b) >= CONFIG.map.townSpacing);
  }
  assert.deepEqual(newMatch(9).towns.map(t => t.state.site), newMatch(9).towns.map(t => t.state.site));
});

test("the map shows where towns are, their points and a rough size, and nothing else", () => {
  const view = mapView(newMatch(1));
  assert.equal(view.length, 8);
  assert.deepEqual(Object.keys(view[0]), ["seat", "alias", "site", "score", "size"]);
  assert.ok(view.every(t => t.size === "small" && t.score === 0));
  assert.deepEqual([16, 17, 27, 28].map(townSize), ["small", "medium", "medium", "large"]);
});
